# PIPELINE

1. Carregar configuração.
2. Resolver caminhos absolutos.
3. Descobrir arquivos de entrada em `input/` usando padrões flexíveis (`PP*.pdf`, `PP*.xlsx`, `*PROJETO COMPLETO*`, `*CONFIG FINAL*`, `HISTO-*.txt`, `*_histo.log`).
4. Validar presença e colunas mínimas; no modo online automático, exigir o HISTO, e no modo online forçado permitir sua ausência somente com data e horário locais informados pelo usuário.
5. Gerar backup dos insumos.
6. Resolver ID do plano em múltiplas fontes: (a) regex configurado no conteúdo do PDF, (b) regex configurado no conteúdo do HISTO, (c) padrão PP nos nomes dos arquivos de entrada, (d) `business.fallback_plan_id`. A primeira fonte que produzir um ID válido é utilizada. Interpretar o ID como `PLANO;MÊS;ANO`: comparar o mesmo plano e ano, ignorando o mês para permitir que a emissão e a detonação ocorram em meses diferentes. Pequenas variações nos nomes (zeros à esquerda, sufixos, separadores) são normalizadas automaticamente.
7. Extrair data e hora do disparo pelo primeiro `[Fire]` posterior ao bloco compatível: `[BlastingPlan]` no formato antigo ou `[StartProcedure]` com `BP: PP<plano>` no novo `.log`, considerando zeros à esquerda, separadores e mês de emissão diferente do mês de detonação.
8. Aplicar o offset de fuso configurado (por exemplo, `-03:00`) ao instante do HISTO antes de montar a saída e exibir a conversão nos detalhes do resultado.
   - Se o HISTO estiver ausente no modo forçado, exigir a data e o horário locais informados no site; nenhum deles recebe conversão adicional de fuso nem é obtido do relógio do computador.
   - Se o usuário preencher a data com HISTO anexado, usar essa data local no lugar da data do evento; caso contrário, manter a data extraída do `[Fire]`.
9. Se houver mais de um bloco compatível, priorizar mês coincidente; se a ambiguidade permanecer, interromper e listar os candidatos, sem escolher um bloco arbitrariamente.
10. Ler o projeto e o realizado. O `Config Final` é a fonte autoritativa da cardinalidade da saída.
11. Mesclar os dados pelo `Number`, mantendo todo `Number` presente no `Config Final`; `business.include_eliminated` permite uma exclusão operacional explícita e a quantidade de exclusões é registrada.
    - Quando a inclusão estiver habilitada, interromper a execução se a quantidade final divergir da quantidade de linhas do `Config Final`.
    - Resolver a cota (`src/pfr/elevation.py`, espelho em `public/elevation.js`): `Z (crest)` vem do `Z` do `Config Final` se estiver na faixa de cota configurada; senão, do `Z Collar` do Plano de Perfuração do mesmo `Number` quando X/Y conferem dentro da tolerância; senão fica vazio com aviso. `Z (toe)` vem do `Z_Toe` do `Config Final` somente quando o `Z (crest)` também veio dele; senão é `Z (crest) - profundidade realizada * cos(inclinação)`. Sem cota válida em nenhum furo, não interromper: Z (crest) e Z (toe) ficam em branco com aviso "Nenhum furo com cota; Z em branco". Regras em SPEC.md, "Cota (Z) do realizado".
12. Normalizar `DetonatingTime`: valores vazios, não numéricos, negativos (inclusive `-1`) e repetições posteriores são posições sem tempo. Ordenar os furos por `Number`, analisar as âncoras anterior/posterior e preencher cada bloco com tempos inteiros determinísticos, sempre únicos; se o intervalo não comportar todos os valores, extrapolar deterministicamente para manter a unicidade.
13. Redistribuir cargas zeradas quando configurado, preservando o total de entrada e os extremos da coluna. No site e na CLI, a redistribuição padrão também aplica a regra da janela de furos vizinhos (ver SPEC.md, "Janela de furos vizinhos"); com o bloco de carga-alvo ela não roda e o bloco parte da `InputedCharge`.
14. Fechar o total de `cargas realizadas` ao alvo configurado quando `business.enforce_charge_total_target` estiver habilitado, preservando o menor e o maior valor da coluna.
   - No site, o usuário pode fornecer um alvo em kg para a execução atual, uma carga mínima positiva por furo e o ID único do furo que receberá esse mínimo. O alvo informado tem precedência sobre a configuração; o furo mínimo e todos os furos empatados na maior carga original permanecem fixos, os demais furos intermediários são ajustados de forma determinística em todo o plano e o fechamento é exato. ID inexistente/duplicado, ID mínimo pertencente ao grupo máximo, mínimo acima do máximo ou alvo inviável interrompem a execução com erro explícito.
15. Aplicar simulação determinística de variação em `tampao realizado` quando configurada e exportar `tampao previsto` / `tampao realizado` com uma casa decimal.
16. Montar a tabela final de saída.
17. Montar o resumo com somente as colunas `Plano`, `Data` e `Hora` e uma linha de valores.
18. Exportar o Excel.
19. Registrar log da execução.

20. Validar a saída final e interromper a exportação se houver tempo vazio, negativo ou repetido.

21. No modo online, aceitar a identificação manual opcional do plano e mostrar o valor e as fontes do evento no resultado da página.
22. Disponibilizar `Forçar execução` como ação explícita e confirmada para divergências de ID ou ausência do HISTO; no segundo caso, exigir data e horário locais informados pelo usuário. Em ambos os casos, manter todas as validações estruturais.
    - Sem ID numérico no HISTO ou nos anexos, o plano-id.js devolve o ID vazio e a identificação passa ao item 25 (sem bloquear). Sem nenhum `[Fire]` ou `[BlastingPlan]` com ID no HISTO, a seleção do disparo continua bloqueada.
23. Ao anexar tabelas no modo online, ler o `Config Final` e preencher uma sugestão de carga mínima positiva e o primeiro ID correspondente; preservar campos que o usuário já editou manualmente.
24. Importação do BREX (BMO), somente no site e opcional: ler o `.brex` no navegador (`public/brex.js`), validar a raiz `DB_BLASTREPORT_EXCHANGE` e o horário de cada bloco `DATA`, listar os disparos com o ajuste de `business.brex_offset_hours` aplicado ao vivo, ranquear por ID/nome digitado, depois pela data informada e depois pela cronologia, e preencher a data e o horário de desmonte em HH:MM:SS com o disparo escolhido, permitindo correção manual e preservando as edições ao mudar o ajuste. Não altera diretamente o Excel; não participa do processamento pela linha de comando. Arquivos `.brex` escolhidos ou arrastados para o campo principal de anexos são encaminhados a esta etapa (`routeBrexFiles` em `public/app.js`) e não entram na lista de anexos.
25. Identificação do plano no site (`public/plan-label.js`), após o fuso e a data manual, antes de montar as linhas: (a) ID digitado (número ou texto, ex.: `REG CRISTA F3`) é gravado como digitado; (b) sem ID digitado, o ID numérico resolvido pelos anexos/HISTO é usado; (c) sem ID, o nome do PDF ou da planilha de plano (sem termos genéricos de `business.plan_label_generic_names`) é derivado, com aviso; (d) sem nada disso, gera `<business.plan_label_fallback_prefix>_<AAAAMMDD>_<HHMMSS>` a partir da data e do horário do disparo, com aviso. O nome do arquivo é `Plano_Fogo_Realizado_PP<plano>.xlsx` para ID numérico e `Plano_Fogo_Realizado_<nome sanitizado>.xlsx` para os demais (`business.output_name_text_template`). Os avisos são exibidos no resultado e não bloqueiam a geração.
26. Reconhecimento de cabeçalhos no site (`public/table-headers.js`), ao ler cada tabela: colunas obrigatórias são reconhecidas sem diferenciar caixa, acentos, espaços ou separadores, somente quando a variação casa com exatamente uma coluna conhecida e a coluna exata ainda não existe. Cada ajuste (exceto aliases explícitos) vira aviso, apenas para as tabelas de projeto e realizado que alimentam o cálculo.

### Furo de assinatura (passos)
Regras em SPEC.md, seção "Furo de assinatura". Quando não há furo de assinatura, nenhum destes passos altera o resultado.

- Após a mesclagem (passo 11), validar o furo de assinatura (`validation.validate_signature_hole`, CLI; no site, `signature-hole.js` valida o ID digitado e `buildRows` valida a existência e o tempo). ID inválido, ausente, repetido ou sem tempo válido na entrada interrompe a execução com mensagem explícita.
- Cota (passo 11, elemento de cota): o furo usa a cota do Config Final quando ela é cota; não é substituído pelo Plano de Perfuração e não tem Z (toe) calculado pela geometria. Fora da faixa, fica em branco com aviso.
- Carga (passos 13 e 14): o furo fica fora da redistribuição de zeros e do fechamento do total (ou do alvo informado no site). Os demais furos absorvem a diferença, e o total conta a carga do furo.
- Carga mínima no site (passo 14): a escada dos furos de carga baixa (passo automático, até `business.charge_minimum_step_kg`, abaixo da próxima carga real) e a distribuição dos demais furos seguem SPEC.md. Em ambos, a regra da janela de furos vizinhos (`business.charge_window_size`, `business.charge_window_min_gap_kg`) é aplicada no fim. Testes: `tests/test_charge.js`, `tests/test_charge_parity.py`.
- Redistribuição padrão no site e na CLI (passo 13): zerados em escada cíclica a partir de `business.charge_zero_fill_min_kg`, regra da janela (`business.charge_window_size`, `business.charge_window_min_gap_kg`), total exato, furo de assinatura preservado. Testes: `tests/test_charge.js`, `tests/test_charge_parity.py`.
- Tempo (passo 12): recebe o arredondamento para inteiro e não é imputado; por isso precisa de tempo válido na entrada.
- Tampão (passo 15): sem variação simulada; a casa decimal segue a regra normal (passo 16).
- Diâmetro (passo 16): conversão normal de metros para polegadas, como nos demais furos.
- Saída (passos 18 e 19): a linha do furo aparece na aba `Dados dos Furos` com os valores acima; a CLI registra o furo no log; no site, o furo aparece nos detalhes do resultado.
- Resumo (passo 19): quando há furo de assinatura, a aba `Resumo` recebe a quarta coluna `Furo de assinatura` (nome em `business.summary_signature_column_name`) com o `id` do furo, como inteiro. Sem furo de assinatura, permanecem `Plano`, `Data` e `Hora`.

### Modo online incremental
As seleções sucessivas são acumuladas em memória, com deduplicação por nome, tamanho e data de modificação. A remoção atualiza imediatamente o conjunto submetido. Antes de escolher o evento do HISTO, o pipeline coleta IDs candidatos dos nomes e das primeiras linhas das tabelas e cruza-os com o bloco de plano usando a composição `PLANO;MÊS;ANO`: zeros à esquerda e separadores são normalizados, o ano é preservado e o mês não impede a associação.

Ao escolher ou arrastar um BREX junto aos demais arquivos, o navegador o lê automaticamente. Se houver um único disparo, a data e o horário locais preenchem os campos vazios; valores já informados são preservados. Com mais de um disparo, o usuário escolhe o evento na lista. A escolha manual permanece disponível e pode substituir os valores.
