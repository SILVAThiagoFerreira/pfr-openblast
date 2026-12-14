(function attachSignatureHole(root) {
  'use strict';
  // Furo de assinatura: validação do ID e resolução do tempo de detonação do furo (entrada, manual ou "Não informado").
  // Módulo puro (sem DOM).
  // Regras em SPEC.md, seção "Furo de assinatura"; espelho em src/pfr/validation.py (validate_signature_hole).

  function coded(code, message) {
    const error = new Error(message);
    error.code = code;
    return error;
  }

  // ID digitado ou configurado: somente dígitos, como o Number do Config Final. Retorna o número.
  function parseHoleId(raw) {
    const text = String(raw ?? '').trim();
    if (!text) {
      throw coded('SIGNATURE_HOLE_INVALID', 'Informe o ID do furo de assinatura ou desmarque "Plano teve furo de assinatura?".');
    }
    if (!/^\d+$/.test(text)) {
      throw coded('SIGNATURE_HOLE_INVALID', `O ID do furo de assinatura deve ser o número do furo, como aparece no Config Final (ex.: 245). Valor informado: "${text}".`);
    }
    return Number(text);
  }

  // Posição do furo em `numbers` (Number já convertido). Ausente ou repetido bloqueia com mensagem explícita.
  function findHoleIndex(numbers, holeId) {
    const indexes = [];
    numbers.forEach((number, index) => {
      if (number === holeId) indexes.push(index);
    });
    if (!indexes.length) {
      throw coded(
        'SIGNATURE_HOLE_NOT_FOUND',
        `O furo de assinatura ${holeId} não foi encontrado no plano realizado (Config Final). ` +
        'Confira o ID; um furo marcado como eliminated só entra no plano quando business.include_eliminated está ativo.'
      );
    }
    if (indexes.length > 1) {
      throw coded('SIGNATURE_HOLE_DUPLICATED', `O ID do furo de assinatura ${holeId} aparece mais de uma vez no Config Final.`);
    }
    return indexes[0];
  }

  // Tempo já válido na entrada do furo: não vazio, não negativo e sem repetir o tempo de um furo anterior (a sequência
  // mantém a primeira ocorrência). `rawTimes` tem números ou null. Repetir de um furo anterior não é válido.
  function sameTimeBefore(rawTimes, index, value) {
    return rawTimes.slice(0, index).some(earlier => (
      earlier !== null && earlier !== undefined && earlier >= 0 && Math.round(earlier) === value
    ));
  }

  function isUsableTime(rawTimes, index) {
    const raw = rawTimes[index];
    if (raw === null || raw === undefined || raw < 0) return false;
    return !sameTimeBefore(rawTimes, index, Math.round(raw));
  }

  // Tempo manual (ms) digitado no site quando a entrada não tem tempo válido. Somente inteiro sem sinal; vazio = null.
  function parseManualTime(raw) {
    const text = String(raw ?? '').trim();
    if (!text) return null;
    if (!/^\d+$/.test(text)) {
      throw coded('SIGNATURE_HOLE_TIME_INPUT', `O tempo do furo de assinatura deve ser um número inteiro de milissegundos, sem sinal (ex.: 1050). Valor informado: "${text}".`);
    }
    return Number(text);
  }

  // Tempo do furo de assinatura (não pode ser imputado). Ordem: (1) tempo usável na entrada vale, arredondado para
  // inteiro como os demais furos; (2) sem ele, o tempo manual vale, desde que não repita o de um furo anterior;
  // (3) sem os dois, status 'not-informed': o furo fica fora da sequência de imputação e a célula recebe o rótulo
  // "Não informado". `needsManual` indica quando o site deve mostrar o campo de tempo manual.
  function resolveTime(rawTimes, index, holeId, manualTime = null) {
    if (isUsableTime(rawTimes, index)) {
      return { status: 'entrada', value: Math.round(rawTimes[index]), needsManual: false };
    }
    if (manualTime === null || manualTime === undefined) {
      return { status: 'not-informed', value: null, needsManual: true };
    }
    const value = Math.round(manualTime);
    if (sameTimeBefore(rawTimes, index, value)) {
      throw coded(
        'SIGNATURE_HOLE_TIME_REPEATED',
        `O tempo manual ${value} ms do furo de assinatura ${holeId} repete o tempo de um furo anterior. Informe outro tempo.`
      );
    }
    return { status: 'manual', value, needsManual: true };
  }

  // Linhas da aba Resumo (array de arrays). Sem furo de assinatura: Plano, Data, Hora. Com furo: uma coluna extra
  // com o ID do furo (Number) no cabeçalho `columnName`. `event` traz planId, date e time já resolvidos.
  function summaryRows(event, holeId, columnName) {
    const base = [event.planId, event.date, event.time];
    if (holeId === null || holeId === undefined) {
      return [['Plano', 'Data', 'Hora'], base];
    }
    if (!Number.isInteger(holeId) || holeId < 0) {
      throw coded('SIGNATURE_HOLE_INVALID', `O ID do furo de assinatura para a aba Resumo deve ser um número inteiro. Valor recebido: "${holeId}".`);
    }
    const header = String(columnName ?? '').trim();
    if (!header) {
      throw coded('SIGNATURE_HOLE_INVALID', 'O nome da coluna do furo de assinatura da aba Resumo está vazio na configuração do site (summarySignatureColumnName).');
    }
    return [['Plano', 'Data', 'Hora', header], [...base, holeId]];
  }

  root.OpenBlastSignatureHole = { parseHoleId, findHoleIndex, isUsableTime, parseManualTime, resolveTime, summaryRows };
})(typeof window !== 'undefined' ? window : globalThis);
