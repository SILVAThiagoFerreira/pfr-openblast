# PFR

Sistema para gerar o plano de fogo realizado em Excel a partir de arquivos operacionais da frente PP.

## Fluxo
1. Descobre os arquivos de entrada.
2. Valida estrutura e colunas.
3. Cria backup dos insumos.
4. Resolve ID do plano e data/hora do disparo.
5. Consolida os dados e aplica as regras de negócio, mantendo como fonte de cardinalidade todos os furos presentes no `Config Final` mesmo quando o `Projeto Completo` marca um ID como `eliminated` (regra `business.include_eliminated`); também faz o preenchimento determinístico de `tempo detonacao (ms)` vazio, negativo, inválido ou repetido pela posição do furo na sequência `Number`, garantindo tempos inteiros e únicos (exceto o furo de assinatura sem tempo válido, ver "Furo de assinatura"). O fluxo faz o fechamento opcional da carga total aplicada ao alvo configurado preservando os extremos da coluna e, no site, permite fixar a carga mínima e o ID do furo que a receberá, mantendo a maior carga original da planilha; em modo de teste, aplica variação controlada de `tampao realizado` com exportação de `tampao previsto` / `tampao realizado` em uma casa decimal.
6. Exporta o Excel final com rastreabilidade.

## Entradas
- `input/*PROJETO COMPLETO*.csv|xlsx` — Projeto Completo.csv (QAQC do O-PitSurface)
- `input/*CONFIG FINAL*.csv|xlsx` — Config Final.csv, exportado após Atualização dos Furos
- `input/PP.pdf` — Plano de Perfuração.pdf
- `input/PP*.xlsx` (ou `*PERFURA*.xlsx`) — Plano de Perfuração.xlsx; fornece a cota `Z Collar` quando o Config Final não traz cota válida (ver "Cota (Z)")
- `input/HISTO-*.txt|*_histo.log` — histórico em texto da BMO (formato antigo); no site, o `.brex` o substitui
- `*.brex` — relatório BREX do BMO; no site é o Historial da BMO: fornece a data e o horário do desmonte e permite a execução normal sem `HISTO` (ver "Importação do BREX (BMO)")

## Saídas
- `output/Plano_Fogo_Realizado_<PLANO>.xlsx`
- `backup/<timestamp>/...`
- `logs/geracao_<data>.log`

## Execução local
```bash
python main.py --config config.yaml
# interface web local
python main.py --web --host 127.0.0.1 --port 5000
```

## Operação online

O projeto pode ser usado de duas formas:

- `public/` é a aplicação publicada no GitHub Pages: `https://silvathiagoferreira.github.io/pfr-openblast/`.
- A publicação oficial usa GitHub Actions: o workflow de Pages sobe o diretório `public/` como artefato e faz o deploy para a URL acima.
- A página usa processamento local no navegador por padrão. CSV/XLSX, HISTO e as regras determinísticas são executados no próprio computador e o Excel é gerado para download. Não há inteligência artificial, chave de API ou serviço pago.
- A biblioteca de Excel usada no navegador é distribuída localmente em `public/vendor/`, sem dependência de CDN durante a operação.
- `src/pfr/web.py` continua disponível para instalações que desejem hospedar o backend Flask separadamente. Esse backend não é necessário para a página pública.

O arquivo `public/config.js` mantém `window.PFR_API_BASE` vazio para impedir que a página publicada dependa de um endpoint externo. Os anexos não são enviados para servidor no modo público.

### Proteções da interface online

- Limite de 250 MB por requisição e até 20 arquivos por execução.
- Arquivos com nomes repetidos são recusados para evitar sobrescrita silenciosa.
- As tabelas são identificadas pelas colunas obrigatórias, portanto o usuário pode renomear os arquivos sem quebrar a operação.
- O HISTO é identificado pelo nome ou pela presença de eventos `[Fire]`; o PDF é validado pelo cabeçalho `%PDF-` antes do processamento.
- Execuções temporárias com mais de 24 horas são removidas automaticamente.
- Falhas de identificação do evento (sem `[Fire]` legível ou sem bloco do plano no HISTO) interrompem a validação automática. A identificação do plano não bloqueia: sem ID digitado ou nos anexos, o site usa o nome do PDF/planilha ou gera um ID `PFR_<data>_<horário>`, sempre com aviso no resultado. O sistema não usa a data/hora atual como substituição automática.
- Avisos não bloqueantes aparecem em um bloco próprio do resultado: ID derivado do nome do arquivo, ID gerado, e cabeçalhos de tabela reconhecidos automaticamente (ex.: `number` → `Number`). A origem do ID aparece nos detalhes do resultado.
- O histórico antigo `.txt`, o padrão `*_histo.log` e o log DBD `BMO-*_history_DBD.log` são aceitos. O parser reconhece `[BlastingPlan]` e `[BlastPlan]`, além de eventos com data completa ou somente `HH:MM:SS`, herdando a última data completa do histórico.
- Se o horário do `[Fire]` não puder ser identificado, a tela solicita o horário local do desmonte. O campo `Data local do desmonte` permite corrigir a data; sem HISTO, o botão **Forçar execução** exige que o usuário informe data e horário, sem consultar o relógio do computador. Com HISTO, a data do `[Fire]` é usada quando o campo fica vazio; uma data informada manualmente prevalece. Se houver HISTO, mas nenhum horário `[Fire]` legível, a execução forçada sem horário preenchido mantém o fallback explícito `12:00:00` local. Valores manuais e esse fallback não recebem conversão de fuso.
- A opção de fuso do site converte somente o horário lido do HISTO antes de gerar o Excel; `UTC-03:00` é o padrão para o horário local de Brasília.
- O botão **Importar BREX (BMO)**, ao lado de "Horário local do desmonte", lê um relatório `.brex` do BMO no navegador, lista os disparos com o ajuste de horário aplicado e preenche a data e o horário com o disparo escolhido (ver seção abaixo).
- `business.plan_id_source: fallback` sempre respeita `business.fallback_plan_id`, evitando que IDs encontrados no PDF substituam o plano operacional configurado.
- Quando uma frente usa `plan_id_source: fallback` mas o HISTO não grava o ID no bloco `[BlastingPlan]`, `business.allow_unmatched_plan_fire_fallback: true` permite usar o último `[Fire]` existente; esse comportamento é explícito e reprodutível a partir do próprio HISTO.
- Em caso de falha, a interface gera um log local da validação no navegador para download em `.txt`; se a geração for acionada sem anexos, informa o próximo passo no próprio resultado, sem iniciar processamento vazio.
- O campo opcional `ID / nome do plano de fogo em trabalho` aceita número (`PP440726`, `Plano 440726`) ou nome (`REG CRISTA F3`). O texto digitado é gravado no Excel como foi digitado; o nome do arquivo é sanitizado (sem acentos e sem caracteres inválidos), por exemplo `Plano_Fogo_Realizado_REG_CRISTA_F3.xlsx`. Os campos `Data local do desmonte` e `Horário local do desmonte` permitem informar ou corrigir o evento. Quando a divergência for somente entre meses do ID ou o HISTO não for anexado, o botão `Forçar execução` pede confirmação e mantém as validações operacionais; as fontes do evento ficam visíveis no resultado da página.
- Ao habilitar o total de carga realizada, o usuário também informa a carga mínima por furo e o `ID do furo de menor carga`. Esse furo recebe exatamente o mínimo informado; os demais furos intermediários são ajustados de forma determinística em todo o plano, sem ultrapassar o mínimo ou a maior carga. A maior carga e todos os furos empatados no maior valor são lidos do `InputedCharge` da planilha e preservados sem edição; o ID mínimo é rejeitado se estiver nesse grupo máximo.
- Nenhum furo fica a menos de `business.charge_window_min_gap_kg` (0,6 kg) de um furo a até `business.charge_window_size` (3) posições antes ou depois dele, na ordem do número (regra da janela, espelhada em `public/config.js`). Os furos de carga baixa (zerados ou abaixo do mínimo) ficam entre o mínimo e a próxima carga real do plano, em passo escolhido pelo sistema até o teto `business.charge_minimum_step_kg` (padrão `5` kg, espelhado como `chargeMinimumStepKg`). Os demais furos absorvem a diferença, o total fecha exatamente e o resultado mostra "Furos na carga mínima" e avisos quando o passo é reduzido, os furos baixos sobem, a diferença da janela desce ou há pares de furos fixos mantidos. Só casos sem solução são recusados, com mensagem. Regra completa: `SPEC.md`, seção "Janela de furos vizinhos".
- Assim que o `Config Final` é anexado e lido, a interface sugere automaticamente a menor carga positiva e o primeiro ID correspondente nos campos de carga mínima e ID mínimo. Se o usuário já tiver editado um dos campos, esse valor é preservado.
- A aba `Resumo` do Excel contém `Plano`, `Data` e `Hora`, em três colunas com uma linha de valores. Quando o plano tem furo de assinatura, contém também a coluna `Furo de assinatura` com o id do furo (inteiro, igual à coluna `id` de `Dados dos Furos`). A cardinalidade dos furos continua validada durante o processamento e suas contagens ficam no log local.

### Organização da interface online

O fluxo público é organizado em uma única área operacional: o tutorial dos cinco tipos de entrada, as opções de saída e os modelos de apoio ficam recolhíveis para manter a tela compacta. A identificação e o horário permanecem visíveis, enquanto fuso e distribuição de carga ficam em opções avançadas. Os anexos continuam incrementais e o log considera a lista completa de arquivos já adicionados.

Os textos de apoio foram reduzidos ao necessário: o tutorial mostra só os nomes dos cinco arquivos, e os rótulos, avisos e mensagens de validação permanecem. Os botões de download (plano realizado, log local e modelos de apoio) usam o estilo dos botões de ação, com ícone e sem setas. Os relatórios gerados (Excel, aba Resumo e log) não foram alterados.

A seção **Modelos de apoio** publica os três arquivos oficiais com os nomes originais preservados no download: `Plano de Fogo - PC.xls` (Pré-Corte - SEM FUROS), `Plano de Fogo Realizado - PP.xlsx` (Produção) e `Plano Realizado - REG .xls` (Regularização).

## Importação do BREX (BMO)
Na tela de identificação e horário, o botão **Importar BREX (BMO)** abre a escolha de um ou mais arquivos `.brex` exportados pelo BMO. A leitura é feita no próprio navegador; o arquivo não é enviado a servidor.

- O relógio do BMO grava em UTC. O campo **Ajuste do horário do BMO (horas)** converte os horários listados; o padrão é `-3` (Brasília). O valor é aplicado ao vivo a todos os disparos.
- A lista mostra data, horário ajustado e identificadores (plano, nome do BMO, evento, série do BMO e nome do arquivo). Disparos que combinam com o ID informado aparecem primeiro e destacados.
- Ao clicar em um disparo, os campos **Data local do desmonte** e **Horário local do desmonte** recebem a data e o horário ajustados. Ambos podem ser corrigidos manualmente; alterações manuais são preservadas ao mudar o ajuste. O ID não muda.
- Sem ID de plano no evento, o rótulo do disparo escolhido é o ID digitado no campo de identificação.
- Em caso de arquivo inválido, a importação é recusada com a mensagem do erro; nenhum horário é inventado.
- Um arquivo `.brex` arrastado ou escolhido no campo principal de anexos não é tratado como anexo do plano: é encaminhado a esta importação.

Configuração da identificação (`config.yaml`, espelhada em `public/config.js`): `business.plan_label_fallback_prefix` (`PFR`, prefixo do ID gerado), `business.plan_label_max_length` (60, tamanho máximo do nome sanitizado), `business.plan_label_generic_names` (nomes de arquivo que não viram ID), `business.output_name_template` (`Plano_Fogo_Realizado_PP{plan_id}.xlsx`, ID numérico) e `business.output_name_text_template` (`Plano_Fogo_Realizado_{plan_label}.xlsx`, ID textual). Valores ausentes ou inválidos em `config.js` interrompem a geração com mensagem clara. Regras: `SPEC.md`, seção "ID textual e ordem de resolução (site)".

Configuração (`config.yaml`, espelhada em `public/config.js`):
- `business.brex_offset_hours`: ajuste padrão em horas (`-3`).
- `business.brex_offset_min_hours` e `business.brex_offset_max_hours`: limites aceitos (`-12` e `14`).

Formato do arquivo e regras de leitura: `DATA_SCHEMA.md`, seção "Entrada BREX (BMO)".

## Furo de assinatura
Quando o plano teve um furo de assinatura, marque **Plano teve furo de assinatura?** em **Opções de saída** e informe o ID do furo (como aparece no Config Final; a lista traz os furos depois de anexar o Config Final). Para esse furo, a carga e o tampão não recebem ajustes automáticos de valor: ficam fora da redistribuição de carga zerada, do alvo de carga e da variação do tampão. Ele continua passando pelas conversões e formatações normais (diâmetro em polegadas, arredondamentos, tempo e cota), como os demais furos. Os demais furos seguem as regras normais, e o total de carga (quando habilitado) fecha contando a carga desse furo. ID inexistente ou repetido bloqueia a geração com mensagem explícita. Regras: `SPEC.md`, seção "Furo de assinatura".

Tempo de detonação do furo de assinatura: sem tempo válido na entrada (vazio, negativo ou repetido de um furo anterior), a geração não é bloqueada. No site, aparece o campo **Tempo de detonação do furo de assinatura (ms)**, somente nesse caso, aceitando inteiro maior ou igual a 0. Se preenchido e válido, o valor é usado como tempo do furo; se vazio, a célula recebe `Não informado`. O campo some ao desmarcar o checkbox ou trocar o ID. Valor inválido ou repetido de um furo anterior bloqueia, com mensagem no próprio campo. O furo sem tempo fica fora da sequência de imputação dos demais, e a execução registra o estado do tempo, com aviso não bloqueante quando for `Não informado`.

Configuração (CLI e backend Flask): `business.signature_hole_id` em `config.yaml` (vazio = sem furo de assinatura). Espelhada em `public/config.js` (`signatureHoleId`). Tempo e rótulo: `business.signature_hole_time_ms` em `config.yaml` (vazio = não informado, padrão), usado somente quando a entrada do furo não tem tempo válido; `business.signature_hole_time_missing_label` (padrão `Não informado`), espelhado em `public/config.js` como `signatureHoleTimeMissingLabel`.

Na aba `Resumo`, o furo aparece como quarta coluna, com o nome definido em `business.summary_signature_column_name` (padrão `Furo de assinatura`; espelhado em `public/config.js` como `summarySignatureColumnName`). Sem furo de assinatura, a aba mantém somente `Plano`, `Data` e `Hora`.

## Cota (Z)
O `Z (crest)` e o `Z (toe)` do Excel são cotas (elevação). Quando o `Z` do Config Final não está na faixa de cota configurada (`business.elevation_plausible_min_m`/`max_m`), a cota vem do `Z Collar` do Plano de Perfuração do mesmo `Number`, com X/Y conferidos dentro de `business.elevation_design_match_tolerance_m`. O `Z (toe)` vem do Config Final ou é calculado como `Z (crest) - profundidade realizada * cos(inclinação)`. Furos sem cota ficam em branco e aparecem em aviso com o motivo. Quando nenhum furo tem cota, o aviso "Nenhum furo com cota; Z em branco" é exibido e o Excel é gerado mesmo assim: a ausência de cota nunca bloqueia a geração. Regras em SPEC.md ("Cota (Z) do realizado") e formato em DATA_SCHEMA.md ("Plano de Perfuração (cota)").

Configuração (`config.yaml`, espelhada em `public/config.js`): `business.elevation_plausible_min_m`, `business.elevation_plausible_max_m`, `business.elevation_design_match_tolerance_m`, `business.elevation_design_sheet_pattern`, `inputs.pp.design_patterns` e `validation.required_design_columns`.

## Regra de plano e horario
Para evitar capturar ID de detonador como se fosse plano, configure `business.fallback_plan_id` com o plano operacional quando necessario. O ID e interpretado como `PLANO;MÊS;ANO`: o sistema associa o bloco do HISTO pelo mesmo plano e ano, ignorando o mês, porque o plano pode ser emitido em um mês e detonado em outro. A data/hora do disparo e extraida pelo primeiro `[Fire]` posterior ao bloco `[BlastingPlan]` correspondente. Zeros à esquerda e separadores não alteram a identidade; o ID do evento no HISTO é usado na saída. Se houver mais de um bloco compatível, o mês coincidente é usado como desempate; persistindo múltiplos candidatos, a execução é interrompida com erro de ambiguidade.

Exemplo validado:
- Plano: `320526`
- Marcador no historico: `PP320526`
- Disparo: `[Fire]2026/05/13-12:01:43`

## Regra de carga total
Quando `business.enforce_charge_total_target` estiver habilitado, o total de `cargas realizadas` e fechado em `business.charge_total_target_kg` sem alterar o furo de menor carga nem o de maior carga.

No site, o bloco opcional **Forçar um total de carga realizada** permite informar o alvo diretamente em kg para a execução atual, além da carga mínima por furo e do ID que deverá receber essa menor carga. A diferença é distribuída de forma determinística por todos os furos intermediários, mantendo o furo identificado exatamente no mínimo informado, preservando exatamente a maior carga original da planilha (inclusive empates) e fechando o total com precisão. O resultado da página mostra o total, o mínimo, seu ID, o máximo e o ID do máximo original. Sem habilitar o bloco, o site preserva a distribuição padrão; se a combinação for inviável, a validação é interrompida com o motivo.
Na distribuição padrão (site e CLI, sem o bloco de carga-alvo), a regra da janela vale: os zerados começam em escada cíclica a partir de `business.charge_zero_fill_min_kg` (0,01 kg, espelhado como `zeroChargeMinimum`) e são espalhados abaixo da menor carga positiva. O total de saída é igual ao da entrada. A menor carga positiva, a maior carga (com empates) e o furo de assinatura mantêm o valor. Com o bloco de carga-alvo, a redistribuição padrão não roda: o bloco parte da `InputedCharge`.

No novo HISTO, os marcadores `BP:440826` e `BP: PP440826` são reconhecidos. Se o usuário informar, por exemplo, `PP440726` no campo de identificação e o HISTO registrar `440826`, a execução forçada grava `440726` como plano do Excel e mantém `440826` como referência do HISTO, sem alterar as validações restantes.

## Estrutura
- `input/` — coloque os arquivos de entrada aqui
- `output/` — Excel gerado aqui
- `backup/` — backup automático dos insumos
- `src/` contém a lógica modular.
- `tests/` contém testes de fumaça e validação básica.

## Anexos no modo online
Os arquivos podem ser adicionados em várias seleções ou arrastados em momentos diferentes. A lista mantém os anexos já carregados, permite remover cada item individualmente e só então iniciar a validação. A identificação do plano usa também os IDs encontrados nas tabelas e no nome dos arquivos, comparando plano e ano com o HISTO após normalizar zeros à esquerda e separadores comuns, sem bloquear por mês diferente.

Ao escolher ou arrastar um BREX junto aos demais arquivos, o navegador o lê automaticamente. Se houver um único disparo, a data e o horário locais preenchem os campos vazios; valores já informados são preservados. Com mais de um disparo, o usuário escolhe o evento na lista. A escolha manual permanece disponível e pode substituir os valores.
