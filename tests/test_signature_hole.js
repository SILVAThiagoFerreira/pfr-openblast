const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

// Furo de assinatura (SPEC.md, "Furo de assinatura"): nenhuma regra de ajuste de valor (carga, carga-alvo,
// variação de tampão, imputação de tempo, substituição ou cálculo de cota) altera o furo. Conversões,
// arredondamentos e formatação seguem a regra normal. O diâmetro em polegadas está em app.js (buildRows),
// que depende do DOM; ele é conferido no teste Python e na verificação do navegador.
function loadModule(file, extra = {}) {
  const context = { window: {}, ...extra };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), context, { filename: file });
  return context.window;
}

const signature = loadModule('public/signature-hole.js').OpenBlastSignatureHole;
const { distributeCharges, redistributeZeroCharges } = loadModule('public/charge.js').OpenBlastCharge;
const { applyVariation } = loadModule('public/stemming.js', { crypto: globalThis.crypto, TextEncoder }).OpenBlastStemming;
const elevation = loadModule('public/elevation.js').OpenBlastElevation;
const configWindow = loadModule('public/config.js').PFR_BROWSER_CONFIG;

// Objetos criados dentro do vm têm outro protótipo; JSON normaliza para comparar só o conteúdo.
const plain = value => JSON.parse(JSON.stringify(value));
const total = values => values.reduce((sum, value) => sum + value, 0);
const near = (actual, expected, tolerance = 1e-6) => assert.ok(
  Math.abs(actual - expected) <= tolerance,
  `esperado ${expected}, obtido ${actual}`
);
const throwsCode = (fn, code, pattern) => {
  let caught = null;
  try { fn(); } catch (error) { caught = error; }
  assert.ok(caught, `esperado erro ${code}`);
  assert.equal(caught.code, code);
  if (pattern) assert.match(caught.message, pattern);
};

// 1) ID do furo: somente dígitos; vazio, texto ou decimal são recusados com mensagem explícita.
assert.equal(signature.parseHoleId('245'), 245);
assert.equal(signature.parseHoleId(' 0245 '), 245);
throwsCode(() => signature.parseHoleId(''), 'SIGNATURE_HOLE_INVALID', /Informe o ID do furo de assinatura/);
throwsCode(() => signature.parseHoleId('abc'), 'SIGNATURE_HOLE_INVALID', /deve ser o número do furo/);
throwsCode(() => signature.parseHoleId('12.5'), 'SIGNATURE_HOLE_INVALID');
throwsCode(() => signature.parseHoleId('-1'), 'SIGNATURE_HOLE_INVALID');

// 2) ID ausente do plano ou repetido bloqueia (não é ignorado em silêncio).
assert.equal(signature.findHoleIndex([10, 20, 30], 20), 1);
throwsCode(() => signature.findHoleIndex([10, 20, 30], 99), 'SIGNATURE_HOLE_NOT_FOUND', /99 não foi encontrado no plano realizado/);
throwsCode(() => signature.findHoleIndex([10, 20, 20], 20), 'SIGNATURE_HOLE_DUPLICATED', /aparece mais de uma vez/);

// 3) Tempo do furo (não imputável). Com tempo usável na entrada, ele vale, arredondado como os demais.
// Vazio, negativo ou repetido de um furo anterior não bloqueia mais: sem tempo manual, o status é 'not-informed'
// (célula "Não informado"). Com tempo manual, ele vale, desde que não repita o de um furo anterior.
assert.deepEqual(plain(signature.resolveTime([1000, 1100, 1200], 1, 2)), { status: 'entrada', value: 1100, needsManual: false });
assert.deepEqual(plain(signature.resolveTime([1049.6, 1000], 0, 2)), { status: 'entrada', value: 1050, needsManual: false }, 'arredondamento para inteiro é formato normal');
assert.deepEqual(plain(signature.resolveTime([1000, 1000, 1200], 0, 2)), { status: 'entrada', value: 1000, needsManual: false }, 'duplicata posterior é imputada nos outros furos');
assert.deepEqual(plain(signature.resolveTime([1000, null, 1200], 1, 2)), { status: 'not-informed', value: null, needsManual: true });
assert.deepEqual(plain(signature.resolveTime([1000, -1, 1200], 1, 2)), { status: 'not-informed', value: null, needsManual: true });
assert.deepEqual(plain(signature.resolveTime([1000, 1000, 1200], 1, 2)), { status: 'not-informed', value: null, needsManual: true }, 'repetido de furo anterior');
assert.deepEqual(plain(signature.resolveTime([1000, null, 1200], 1, 2, 1500)), { status: 'manual', value: 1500, needsManual: true });
assert.deepEqual(plain(signature.resolveTime([1000, 1100, 1200], 1, 2, 1500)), { status: 'entrada', value: 1100, needsManual: false }, 'manual só vale sem tempo usável');
assert.deepEqual(plain(signature.resolveTime([1000, null, 1200], 1, 2, 1250.4)), { status: 'manual', value: 1250, needsManual: true }, 'manual é arredondado para inteiro');
assert.deepEqual(plain(signature.resolveTime([1000, null, 1200], 1, 2, 0)), { status: 'manual', value: 0, needsManual: true }, 'zero é tempo válido');
// Manual repetido de furo anterior (mesma regra da entrada): erro explícito, código próprio para o campo do tempo.
throwsCode(() => signature.resolveTime([1000, null, 1200], 1, 2, 1000), 'SIGNATURE_HOLE_TIME_REPEATED', /repete o tempo de um furo anterior/);
throwsCode(() => signature.resolveTime([1000, null, 1200], 1, 2, 999.6), 'SIGNATURE_HOLE_TIME_REPEATED');
// Manual: somente inteiro sem sinal; vazio = não informado (null); texto, decimal e negativo são recusados.
assert.equal(signature.parseManualTime(''), null);
assert.equal(signature.parseManualTime('   '), null);
assert.equal(signature.parseManualTime(' 1050 '), 1050);
assert.equal(signature.parseManualTime('0'), 0);
throwsCode(() => signature.parseManualTime('abc'), 'SIGNATURE_HOLE_TIME_INPUT', /número inteiro de milissegundos/);
throwsCode(() => signature.parseManualTime('12.5'), 'SIGNATURE_HOLE_TIME_INPUT');
throwsCode(() => signature.parseManualTime('-3'), 'SIGNATURE_HOLE_TIME_INPUT');
// Entrada usável: isUsableTime distingue vazio, negativo e repetido.
assert.equal(signature.isUsableTime([1000, 1100], 1), true);
assert.equal(signature.isUsableTime([1000, 1000], 1), false);
assert.equal(signature.isUsableTime([1000, null], 1), false);
assert.equal(signature.isUsableTime([1000, -5], 1), false);


// 3b) Aba Resumo: sem furo de assinatura, três colunas (Plano, Data, Hora); com furo, uma coluna extra com o ID
// numérico do furo. O ID 0 é válido (parseHoleId('0') devolve 0) e conta como furo.
const summaryEvent = { planId: 'PP290726', date: '29/07/2026', time: '12:00:00' };
// Arrays criados dentro do vm têm outro protótipo; JSON normaliza para comparar só o conteúdo.
const summaryOf = (...args) => JSON.parse(JSON.stringify(signature.summaryRows(...args)));
const plainSummary = [['Plano', 'Data', 'Hora'], ['PP290726', '29/07/2026', '12:00:00']];
assert.deepEqual(summaryOf(summaryEvent, null, 'Furo de assinatura'), plainSummary, 'sem furo: null');
assert.deepEqual(summaryOf(summaryEvent, undefined, 'Furo de assinatura'), plainSummary, 'sem furo: undefined');
assert.deepEqual(
  summaryOf(summaryEvent, 245, 'Furo de assinatura'),
  [['Plano', 'Data', 'Hora', 'Furo de assinatura'], ['PP290726', '29/07/2026', '12:00:00', 245]],
  'com furo: coluna extra com o ID'
);
assert.deepEqual(
  summaryOf(summaryEvent, 0, '  Furo  '),
  [['Plano', 'Data', 'Hora', 'Furo'], ['PP290726', '29/07/2026', '12:00:00', 0]],
  'ID 0 e cabeçalho com espaços nas pontas'
);
assert.equal(signature.summaryRows(summaryEvent, 245, 'Furo de assinatura')[1][3], 245, 'ID é número, não texto');
throwsCode(() => signature.summaryRows(summaryEvent, 245, '   '), 'SIGNATURE_HOLE_INVALID', /nome da coluna do furo de assinatura/);
throwsCode(() => signature.summaryRows(summaryEvent, 245, undefined), 'SIGNATURE_HOLE_INVALID');
throwsCode(() => signature.summaryRows(summaryEvent, '245', 'Furo de assinatura'), 'SIGNATURE_HOLE_INVALID', /número inteiro/);
throwsCode(() => signature.summaryRows(summaryEvent, -1, 'Furo de assinatura'), 'SIGNATURE_HOLE_INVALID');

// 4) Carga: o furo fica fora da redistribuição e da carga-alvo; o total conta a carga fixa.
const holeCharges = [5, 40, 10, 12, 60];
const WINDOW = { windowSize: 3, windowMinGapKg: 0.6 };
const baseOptions = { minimumIndex: 0, minimumValue: 5, maximumIndex: 4, maximumValue: 60, maximumIndexes: [4], stepKg: 0.6, ...WINDOW };
const withHole = distributeCharges(holeCharges, 150, { ...baseOptions, fixedIndexes: [1] });
assert.equal(withHole[1], 40, 'carga do furo de assinatura igual à entrada');
assert.equal(withHole[0], 5, 'furo de menor carga recebe o mínimo');
assert.equal(withHole[4], 60, 'maior carga preservada');
near(total(withHole), 150, 1e-9);
assert.notDeepEqual([withHole[2], withHole[3]], [10, 12], 'demais furos são ajustados');

// Sem furo de assinatura, a distribuição é idêntica à atual (fixedIndexes vazio).
assert.deepEqual(
  distributeCharges(holeCharges, 150, { ...baseOptions, fixedIndexes: [] }),
  distributeCharges(holeCharges, 150, baseOptions),
);
assert.deepEqual(distributeCharges([5, 10, 15, 60], 100, { stepKg: 0.6, ...WINDOW }), distributeCharges([5, 10, 15, 60], 100, { stepKg: 0.6, fixedIndexes: [], ...WINDOW }));

throwsCode(() => distributeCharges(holeCharges, 150, { ...baseOptions, fixedIndexes: [0] }), undefined, /furo de assinatura não pode ser o furo de menor carga/);
// Sem furo intermediário livre (o único é o de assinatura), o fechamento é recusado com mensagem explícita.
assert.throws(() => distributeCharges([5, 40, 60], 300, { stepKg: 0.6, ...WINDOW, minimumIndex: 0, maximumIndex: 2, fixedIndexes: [1] }), /Não há furos intermediários/);
assert.throws(() => distributeCharges([5, 40, 10, 60], 400, { stepKg: 0.6, ...WINDOW, minimumIndex: 0, maximumIndex: 3, fixedIndexes: [1] }), /alvo é impossível/);

// 5) Carga zerada: o furo de assinatura não recebe a carga mínima e não financia a redistribuição.
const zeroOptions = { enabled: true, zeroChargeMinimum: 0.5, ...WINDOW };
const zeroRedistributed = redistributeZeroCharges([5, 0, 20, 10, 60], { ...zeroOptions, fixedIndexes: [2] });
assert.equal(zeroRedistributed[2], 20, 'carga do furo de assinatura igual à entrada');
assert.equal(zeroRedistributed[1], 0.5, 'o outro furo zerado recebe a carga mínima');
near(total(zeroRedistributed), 95, 1e-9);
const zeroOnHole = redistributeZeroCharges([5, 0, 20, 0, 60], { ...zeroOptions, fixedIndexes: [3] });
assert.equal(zeroOnHole[3], 0, 'furo de assinatura com carga zero continua zero');
// O zerado livre está a até 3 posições do furo de assinatura (zero): a regra da janela exige 0,6 kg de diferença.
assert.equal(zeroOnHole[1], 0.6, 'o zerado vizinho do furo de assinatura zero sobe à diferença mínima da janela');
assert.ok(Math.abs(zeroOnHole[1] - zeroOnHole[3]) >= 0.6 - 1e-9);
near(total(zeroOnHole), 85, 1e-9);
assert.deepEqual(redistributeZeroCharges([5, 0, 20, 10, 60], { ...zeroOptions, enabled: false }), [5, 0, 20, 10, 60]);

// 6) Tampão: o furo de assinatura não recebe variação, mas segue a casa decimal normal (3,04 vira 3,0).
(async () => {
  const values = [3.0, 3.04, 3.0, 3.1];
  const numbers = [10, 11, 12, 13];
  const varied = await applyVariation(values, numbers, '1234567', { enabled: true, maxDelta: 0.12, preservedIndexes: [1] });
  assert.equal(varied[1], 3.0, 'sem variação e com uma casa decimal');
  for (const index of [0, 2, 3]) {
    assert.ok(varied[index] >= 2.88 && varied[index] <= 3.22, `tampão ${index} dentro da variação`);
    near(varied[index] * 10, Math.round(varied[index] * 10), 1e-9);
  }
  const again = await applyVariation(values, numbers, '1234567', { enabled: true, maxDelta: 0.12, preservedIndexes: [1] });
  assert.deepEqual(varied, again, 'variação determinística');
  assert.deepEqual(await applyVariation(values, numbers, '1234567', { enabled: false }), values);

  // 7) Cota: a cota do Config Final vale para o furo de assinatura (faixa e formato normais); sem substituição
  // pelo plano e sem cálculo de Z (toe) pela geometria.
  const business = configWindow.business;
  const config = {
    minM: business.elevationPlausibleMinM,
    maxM: business.elevationPlausibleMaxM,
    matchToleranceM: business.elevationDesignMatchToleranceM,
  };
  const design = [
    { number: 171, x: 748776.29, y: 8930000.78, z: 287.63 },
    { number: 172, x: 748774.81, y: 8929998.76, z: 287.5 },
  ];

  // Z do furo de assinatura fora da faixa: em branco, sem usar o plano.
  const outOfRange = elevation.resolveElevations(
    [{ number: 171, x: 748776.29, y: 8930000.78, z: 748775.62, zToe: 748767.506, length: 8.4, angle: 15, preserved: true }],
    design,
    config
  );
  assert.equal(outOfRange.byNumber.get(171).zCrest, null);
  assert.equal(outOfRange.byNumber.get(171).zToe, null);
  assert.equal(outOfRange.counts.design, 0, 'o plano não substitui a cota do furo de assinatura');
  assert.match(outOfRange.warnings.join('\n'), /Furo de assinatura 171: o Z do Config Final \(748775,62\) não é cota/);
  assert.match(outOfRange.warnings.join('\n'), /não há substituição pelo Plano de Perfuração/);

  // Z válido e Z_Toe inválido: o furo de assinatura não tem Z (toe) calculado; o furo comum calcula.
  const toe = elevation.resolveElevations(
    [
      { number: 171, x: 748776.29, y: 8930000.78, z: 287.5, zToe: 748767.506, length: 8.0, angle: 0, preserved: false },
      { number: 172, x: 748774.81, y: 8929998.76, z: 287.5, zToe: 748766.81, length: 8.0, angle: 0, preserved: true },
    ],
    [],
    config
  );
  near(toe.byNumber.get(171).zToe, 279.5, 1e-9);
  assert.equal(toe.byNumber.get(172).zToe, null);
  near(toe.byNumber.get(172).zCrest, 287.5);
  assert.match(toe.warnings.join('\n'), /Furo de assinatura 172: o Z_Toe do Config Final não é cota/);

  // Z em branco no furo de assinatura: aviso explícito.
  const blankHole = elevation.resolveElevations(
    [{ number: 5, x: 1, y: 2, z: null, zToe: null, length: 10, angle: 0, preserved: true }],
    [],
    config
  );
  assert.equal(blankHole.byNumber.get(5).zCrest, null);
  assert.equal(blankHole.byNumber.get(5).zToe, null);
  assert.match(blankHole.warnings.join('\n'), /Furo de assinatura 5: sem Z no Config Final/);

  console.log('signature hole tests passed');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
