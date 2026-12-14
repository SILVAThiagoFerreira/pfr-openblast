const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const publicRoot = path.resolve('public');
const docsRoot = path.resolve('docs');
const context = { window: {} };
vm.runInNewContext(fs.readFileSync(path.join(publicRoot, 'timezone.js'), 'utf8'), context, { filename: 'public/timezone.js' });
const timezone = context.window.OpenBlastTimezone;

assert.equal(timezone.parseOffset('-03:00'), -180);
assert.equal(timezone.formatOffset(-180), '-03:00');
assert.deepEqual(JSON.parse(JSON.stringify(timezone.convertEvent({ date: '16/07/2026', time: '02:30:00' }, '-03:00'))), {
  date: '15/07/2026',
  time: '23:30:00',
  timezoneOffset: '-03:00'
});
assert.deepEqual(JSON.parse(JSON.stringify(timezone.convertEvent({ date: '16/07/2026', time: '12:30:00', planId: '290726' }, 'none'))), {
  date: '16/07/2026',
  time: '12:30:00',
  planId: '290726',
  timezoneOffset: null
});
assert.deepEqual(JSON.parse(JSON.stringify(timezone.convertEvent({ date: '04/08/2026', time: '12:00:00', timeSource: 'force-default' }, '-03:00'))), {
  date: '04/08/2026',
  time: '12:00:00',
  timeSource: 'force-default',
  timezoneOffset: null
});

for (const root of [publicRoot, docsRoot]) {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  const app = fs.readFileSync(path.join(root, 'app.js'), 'utf8');
  assert.match(html, /accept="[^"]*\.log/);
  assert.match(html, /id="timezone-offset"/);
  assert.match(html, /value="-03:00"/);
  assert.match(html, /id="plan-identity"/);
  assert.match(html, /for="plan-identity"[^>]*>ID \/ nome do plano de fogo em trabalho/);
  assert.match(html, /id="manual-fire-date"[^>]*type="date"/);
  assert.match(html, /for="manual-fire-date"[^>]*>Data local do desmonte/);
  assert.match(html, /id="manual-fire-date-error"/);
  assert.match(html, /id="manual-fire-time"/);
  assert.match(html, /for="manual-fire-time"[^>]*>Horário local do desmonte/);
  assert.match(html, /id="manual-fire-time-error"/);
  assert.match(html, /obrigatório sem o Historial da BMO/);
  assert.match(html, /id="brex-import-button"[^>]*>Importar BREX \(BMO\)/);
  assert.match(html, /id="brex-file"[^>]*accept="\.brex"/);
  assert.match(html, /id="brex-panel"[^>]*hidden/);
  assert.match(html, /id="brex-offset-hours"[^>]*type="number"/);
  assert.match(html, /id="brex-list"/);
  assert.match(html, /src="\.\/brex\.js\?[^"]*"[\s\S]*src="\.\/brex-import\.js\?[^"]*"[\s\S]*src="\.\/app\.js\?/);
  assert.match(html, /href="\.\/brex-import\.css\?/);
  assert.doesNotMatch(html, /DRB/);
  assert.match(html, /id="force-submit"[^>]*>Forçar execução/);
  assert.match(html, /id="charge-target-input"/);
  assert.match(html, /id="charge-minimum-input"/);
  assert.match(html, /for="charge-minimum-input"[^>]*>Carga mínima por furo/);
  assert.match(html, /id="charge-minimum-hole-id"/);
  assert.match(html, /for="charge-minimum-hole-id"[^>]*>ID do furo de menor carga/);
  assert.match(html, /id="charge-minimum-suggestion"/);
  assert.match(html, /Máximo preservado/);
  assert.match(html, /force-execution\.css/);
  const expectedModels = [
    {
      href: './modelos/Plano%20de%20Fogo%20-%20PC.xls',
      download: 'Plano de Fogo - PC.xls',
      filename: 'Plano de Fogo - PC.xls',
    },
    {
      href: './modelos/Plano%20de%20Fogo%20Realizado%20-%20PP.xlsx',
      download: 'Plano de Fogo Realizado - PP.xlsx',
      filename: 'Plano de Fogo Realizado - PP.xlsx',
    },
    {
      href: './modelos/Plano%20Realizado%20-%20REG%20.xls',
      download: 'Plano Realizado - REG .xls',
      filename: 'Plano Realizado - REG .xls',
    },
  ];
  for (const model of expectedModels) {
    assert.ok(html.includes(`href="${model.href}" download="${model.download}"`), `${model.download} link must preserve the source filename`);
    assert.equal(fs.existsSync(path.join(root, 'modelos', model.filename)), true, `${model.filename} must exist`);
  }
  assert.deepEqual(
    fs.readdirSync(path.join(root, 'modelos')).sort(),
    expectedModels.map((model) => model.filename).sort(),
    'only the three authoritative model files should be published',
  );
  assert.match(app, /\.(?:txt|log)/);
  assert.match(app, /Historial da BMO/);
  assert.doesNotMatch(app, /DRB/);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'plan-id.js'), 'utf8'), /DRB/);
  assert.match(fs.readFileSync(path.join(root, 'brex-import.js'), 'utf8'), /OpenBlastBrex\.parseBrex/);
  assert.equal(fs.existsSync(path.join(root, 'force-execution.css')), true);
  assert.match(app, /parseManualPlanId/);
  assert.match(app, /manualFireDate/);
  assert.match(app, /manualFireTime/);
  assert.match(app, /12:00:00/);
  assert.match(app, /MISSING_FIRE_TIME/);
  assert.match(app, /allowMissingHistory/);
  assert.match(app, /historySource === 'missing'/);
  assert.match(app, /MISSING_FIRE_DATE/);
  // Aba Resumo: linhas montadas pela função pura (signature-hole.js) e chave do nome da coluna vinda de config.js.
  assert.match(app, /OpenBlastSignatureHole\.summaryRows\(event, signatureHoleId, BUSINESS\.summarySignatureColumnName\)/);
  assert.match(app, /function buildWorkbook\(data, event, signatureHoleId = null\)/);
  assert.match(app, /workbook: buildWorkbook\(data, event, builtRows\.signatureHoleId\)/);
  assert.match(fs.readFileSync(path.join(root, 'config.js'), 'utf8'), /summarySignatureColumnName: 'Furo de assinatura'/);
  assert.doesNotMatch(app, /dateSource === 'browser'/);
  assert.match(app, /runGeneration\(true\)/);
  assert.match(app, /Anexe os arquivos do plano para continuar/);
  assert.match(app, /maximumIndexes/);
  assert.match(app, /chargeMetadata/);
  assert.match(app, /não pode pertencer a um furo de maior carga original/);
  assert.match(app, /includeEliminated/);
  assert.match(app, /refreshChargeMinimumSuggestion/);
  assert.match(app, /Furos no Config Final/);
  // Identificação com nome textual, arquivos .brex na área de anexos e avisos não bloqueantes.
  assert.match(html, /placeholder="Ex\.: PP440726 ou REG CRISTA F3"/);
  assert.match(html, /id="inputs"[^>]*accept="[^"]*\.brex"/);
  assert.match(html, /src="\.\/plan-id\.js\?[^"]*"[\s\S]*src="\.\/plan-label\.js\?[^"]*"[\s\S]*src="\.\/table-headers\.js\?[^"]*"[\s\S]*src="\.\/app\.js\?/);
  assert.match(app, /routeBrexFiles/);
  // Cota (Z): o plano de perfuração é lido por colunas e a regra fica em elevation.js.
  assert.match(html, /src="\.\/elevation\.js\?[^"]*"[\s\S]*src="\.\/app\.js\?/);
  assert.match(app, /OpenBlastElevation\.resolveElevations/);
  assert.match(app, /readDesignTableDetailed/);
  assert.match(app, /REQUIRED_DESIGN = \['ID', 'X Collar', 'Y Collar', 'Z Collar'\]/);
  assert.match(app, /elevationWarnings/);
  assert.match(app, /OpenBlastBrexImport\.importFiles/);
  assert.match(app, /OpenBlastPlanLabel\.resolvePlanIdentity/);
  assert.match(app, /OpenBlastPlanLabel\.outputFileName/);
  assert.match(app, /OpenBlastTableHeaders\.canonicalizeTable/);
  assert.match(app, /planDocumentNames/);
  assert.match(app, /result-warnings/);
  assert.match(app, /PLAN_LABEL_CONFIG/);
  assert.match(fs.readFileSync(path.join(root, 'brex-import.js'), 'utf8'), /OpenBlastBrexImport = \{[\s\S]*importFiles/);
  assert.match(fs.readFileSync(path.join(root, 'styles.css'), 'utf8'), /\.result-warnings/);
  // Furo de assinatura: checkbox, ID com lista de furos do Config Final (aceita digitação) e erro explícito.
  assert.match(html, /<fieldset class="signature-hole">/);
  assert.match(html, /id="enable-signature-hole"[^>]*type="checkbox"/);
  assert.match(html, /Plano teve furo de assinatura\?/);
  assert.match(html, /id="signature-hole-id"[^>]*list="signature-hole-options"/);
  assert.match(html, /<datalist id="signature-hole-options">/);
  assert.match(html, /id="signature-hole-error"[^>]*role="alert"/);
  assert.match(html, /src="\.\/charge\.js\?[^"]*"[\s\S]*src="\.\/elevation\.js\?[^"]*"[\s\S]*src="\.\/signature-hole\.js\?[^"]*"[\s\S]*src="\.\/stemming\.js\?[^"]*"[\s\S]*src="\.\/app\.js\?/);
  assert.match(app, /readSignatureHole\(\)/);
  assert.match(app, /OpenBlastSignatureHole\.findHoleIndex/);
  assert.match(app, /OpenBlastSignatureHole\.resolveTime/);
  assert.match(app, /OpenBlastSignatureHole\.parseManualTime/);
  assert.match(app, /BUSINESS\.signatureHoleTimeMissingLabel/);
  assert.match(app, /TIME_ERROR_CODES = \['SIGNATURE_HOLE_TIME_INPUT', 'SIGNATURE_HOLE_TIME_REPEATED'\]/);
  // Campo do tempo manual: oculto por padrão, rótulo e erro próprios (aparece só quando a entrada do furo não tem tempo).
  assert.match(html, /id="signature-hole-time-field"[^>]*hidden/);
  assert.match(html, /<label for="signature-hole-time">Tempo de detonação do furo de assinatura \(ms\)<\/label>/);
  assert.match(html, /id="signature-hole-time-error"[^>]*role="alert"/);
  assert.match(html, /id="signature-hole-time"[^>]*inputmode="numeric"/);
  assert.match(app, /OpenBlastStemming\.applyVariation/);
  assert.match(app, /OpenBlastCharge\.redistributeZeroCharges/);
  assert.match(app, /SIGNATURE_HOLE/);
  assert.match(app, /Furo de assinatura \$\{generated\.signatureHoleId\}/);
  assert.match(app, /signatureHoleId: builtRows\.signatureHoleId/);
  assert.match(fs.readFileSync(path.join(root, 'elevation.js'), 'utf8'), /hole\.preserved/);
  assert.match(fs.readFileSync(path.join(root, 'charge.js'), 'utf8'), /fixedIndexes/);
  assert.match(app, /stepKg: BUSINESS\.chargeMinimumStepKg/);
  assert.match(app, /windowMinGapKg: BUSINESS\.chargeWindowMinGapKg/);
  assert.match(app, /const baseCharges = chargeOptions\.enabled/);
  assert.match(app, /notes: chargeNotes/);
  assert.match(app, /Furos na carga mínima/);
  assert.match(fs.readFileSync(path.join(root, 'force-execution.css'), 'utf8'), /\.signature-hole__toggle/);
}

for (const file of ['index.html', 'app.js', 'config.js', 'elevation.js', 'plan-id.js', 'plan-label.js', 'table-headers.js', 'timezone.js', 'timing.js', 'force-execution.css', 'styles.css', 'charge.js', 'brex.js', 'brex-import.js', 'brex-import.css', 'signature-hole.js', 'stemming.js']) {
  assert.equal(fs.readFileSync(path.join(publicRoot, file), 'utf8'), fs.readFileSync(path.join(docsRoot, file), 'utf8'), `${file} must stay in sync`);
}

console.log('frontend tests passed');
