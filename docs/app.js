const form = document.querySelector('#form');
const input = document.querySelector('#inputs');
const list = document.querySelector('#file-list');
const drop = document.querySelector('#dropzone');
const result = document.querySelector('#result');
const button = document.querySelector('#submit');
const statusText = document.querySelector('#status-text');
const statusBox = document.querySelector('.status');
const progress = document.querySelector('#progress');
const progressLabel = document.querySelector('#progress-label');
const progressValue = document.querySelector('#progress-value');
const progressBar = document.querySelector('#progress-bar');
const chargeTargetToggle = document.querySelector('#enable-charge-target');
const chargeTargetSettings = document.querySelector('#charge-target-settings');
const chargeTargetInput = document.querySelector('#charge-target-input');
const chargeTargetError = document.querySelector('#charge-target-error');
const chargeMinimumInput = document.querySelector('#charge-minimum-input');
const chargeMinimumError = document.querySelector('#charge-minimum-error');
const chargeMinimumHoleInput = document.querySelector('#charge-minimum-hole-id');
const chargeMinimumHoleError = document.querySelector('#charge-minimum-hole-error');
const chargeMinimumSuggestion = document.querySelector('#charge-minimum-suggestion');
const timezoneOffset = document.querySelector('#timezone-offset');
const planIdentityInput = document.querySelector('#plan-identity');
const manualFireDateInput = document.querySelector('#manual-fire-date');
const manualFireDateError = document.querySelector('#manual-fire-date-error');
const manualFireTimeInput = document.querySelector('#manual-fire-time');
const manualFireTimeError = document.querySelector('#manual-fire-time-error');
const forceButton = document.querySelector('#force-submit');
const signatureToggle = document.querySelector('#enable-signature-hole');
const signatureSettings = document.querySelector('#signature-hole-settings');
const signatureInput = document.querySelector('#signature-hole-id');
const signatureError = document.querySelector('#signature-hole-error');
const signatureOptionsList = document.querySelector('#signature-hole-options');
const signatureTimeField = document.querySelector('#signature-hole-time-field');
const signatureTimeInput = document.querySelector('#signature-hole-time');
const signatureTimeHint = document.querySelector('#signature-hole-time-hint');
const signatureTimeError = document.querySelector('#signature-hole-time-error');
let attachedFiles = [];
let chargeSuggestionToken = 0;
let chargeSuggestionValues = null;
let chargeMinimumWasEdited = false;
let chargeMinimumHoleWasEdited = false;
let applyingChargeSuggestion = false;

const REQUIRED_PROJECT = ['Number', 'UTM_X', 'UTM_Y', 'Length_m', 'Stemming_m', 'Diameter_mm', 'Subdrilling_m', 'Angle_deg', 'Azimuth_deg', 'Total_Charge_kg'];
const REQUIRED_FINAL = ['Number', 'X', 'Y', 'Z', 'X_Toe', 'Y_Toe', 'Z_Toe', 'Length', 'Stemming', 'Diameter', 'Subdrilling', 'Angle', 'Azimuth', 'DetonatingTime', 'InputedCharge'];
const KNOWN_COLUMNS = [...new Set([...REQUIRED_PROJECT, ...REQUIRED_FINAL])];
// Plano de Perfuração (planilha): fonte da cota (Z Collar) por Number (elevation.js).
const REQUIRED_DESIGN = ['ID', 'X Collar', 'Y Collar', 'Z Collar'];
const OUTPUT_COLUMNS = ['Data', 'Horario', 'Plano', 'Tipo', 'id', 'y', 'x', 'Z (crest)', 'Z (toe)', 'profundidade prevista', 'profundidade realizada', 'azimute', 'inclinacao', 'cargas previstas', 'cargas realizadas', 'tampao previsto', 'tampao realizado', 'subfuracao', 'diametro', 'tempo detonacao (ms)'];
const ALIASES = {
  'UTM X': 'UTM_X', 'UTM Y': 'UTM_Y', 'Length (m)': 'Length_m', 'Stemming (m)': 'Stemming_m',
  'Diameter (mm)': 'Diameter_mm', 'Subdrilling (m)': 'Subdrilling_m', 'Angle (º)': 'Angle_deg',
  'Angle (°)': 'Angle_deg', 'Azimuth (º)': 'Azimuth_deg', 'Azimuth (°)': 'Azimuth_deg',
  'Total_Charge (Kg)': 'Total_Charge_kg'
};
const BUSINESS = {
  type: 'producao', includeEliminated: true, fillMissingTime: true, stemmingVariation: true, stemmingMaxDelta: 0.12,
  redistributeZeroCharges: true, chargeTarget: 17136.048, zeroChargeMinimum: 0.01,
  ...(window.PFR_BROWSER_CONFIG?.business || {})
};
// Identificação do plano e nomes de arquivo: valores vêm de config.js, sem padrões escondidos.
const PLAN_LABEL_CONFIG = window.PFR_BROWSER_CONFIG?.business || {};

document.querySelector('#year').textContent = new Date().getFullYear();
if (typeof XLSX === 'undefined') {
  statusText.textContent = 'Biblioteca Excel indisponível · recarregue a página';
  statusBox.classList.add('offline');
} else {
  statusText.textContent = 'Online';
}

function renderFiles(files) {
  list.replaceChildren();
  if (!files.length) { list.append(document.createTextNode('Nenhum arquivo selecionado')); return; }
  files.forEach((file, index) => {
    const item = document.createElement('span');
    item.className = 'file';
    const name = document.createElement('span');
    name.textContent = file.name;
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'file-remove';
    remove.setAttribute('aria-label', `Remover ${file.name}`);
    remove.textContent = '×';
    remove.addEventListener('click', event => {
      event.preventDefault();
      event.stopPropagation();
      attachedFiles = attachedFiles.filter((_, fileIndex) => fileIndex !== index);
      syncInputFiles();
    });
    item.append(name, remove);
    list.append(item);
  });
}

function fileKey(file) { return `${file.name.toLocaleLowerCase()}|${file.size}|${file.lastModified}`; }

function syncInputFiles() {
  const transfer = new DataTransfer();
  attachedFiles.forEach(file => transfer.items.add(file));
  input.files = transfer.files;
  renderFiles(attachedFiles);
  syncActionControls();
  void refreshChargeMinimumSuggestion();
}

function syncActionControls() {
  if (forceButton) forceButton.disabled = !attachedFiles.length;
}

function appendFiles(files) {
  const existing = new Set(attachedFiles.map(fileKey));
  for (const file of files) {
    if (!existing.has(fileKey(file))) {
      attachedFiles.push(file);
      existing.add(fileKey(file));
    }
  }
  syncInputFiles();
}

// Arquivos .brex não são anexos do plano: vão para a importação de horário do BREX.
function routeBrexFiles(files) {
  const brex = files.filter(file => window.OpenBlastBrexImport.isBrexFile(file));
  if (brex.length) window.OpenBlastBrexImport.importFiles(brex);
  return files.filter(file => !brex.includes(file));
}

input.addEventListener('change', () => {
  appendFiles(routeBrexFiles([...input.files]));
  input.value = '';
});
['dragenter', 'dragover'].forEach(event => drop.addEventListener(event, e => { e.preventDefault(); drop.classList.add('drag'); }));
['dragleave', 'drop'].forEach(event => drop.addEventListener(event, e => { e.preventDefault(); drop.classList.remove('drag'); }));
drop.addEventListener('drop', e => appendFiles(routeBrexFiles([...e.dataTransfer.files])));
syncActionControls();

function makeClientLog(error, options = {}) {
  const files = attachedFiles.map(file => file.name).join('\n') || '-';
  const offset = timezoneOffset?.value || 'none';
  const identity = options.planIdentity?.raw || '-';
  const fireDate = options.manualFireDate || '-';
  const fireTime = options.manualFireTime || '-';
  const history = options.histoMissing ? 'não anexado' : 'anexado ou não identificado';
  const signature = options.signatureHole || '-';
  const signatureTime = options.signatureTime || '-';
  return `OPENBLAST - LOG DE ERRO\nData: ${new Date().toISOString()}\nModo: processamento online\nConversão de horário: ${offset}\nIdentificação informada: ${identity}\nData local informada: ${fireDate}\nHorário local informado: ${fireTime}\nHistorial da BMO: ${history}\nFuro de assinatura informado: ${signature}\nTempo manual do furo de assinatura informado: ${signatureTime}\nExecução forçada: ${options.force ? 'sim' : 'não'}\nArquivos selecionados:\n${files}\n\nErro:\n${error?.stack || error?.message || error}\n`;
}

function setProgress(value, label) {
  const percent = Math.max(0, Math.min(100, Math.round(value)));
  progress.hidden = false;
  progressLabel.textContent = label;
  progressValue.textContent = `${percent}%`;
  progressBar.style.width = `${percent}%`;
}

const DOWNLOAD_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 20h14"/></svg>';

// Conteúdo fixo de botão de download: ícone SVG estático + rótulo em texto puro.
function setDownloadContent(link, label) {
  const text = document.createElement('span');
  text.textContent = label;
  link.innerHTML = DOWNLOAD_ICON_SVG;
  link.append(text);
}

function addLogDownload(container, text) {
  const link = document.createElement('a');
  link.className = 'download download--secondary log-download';
  link.href = URL.createObjectURL(new Blob([text], { type: 'text/plain;charset=utf-8' }));
  link.download = 'openblast-log-erro.txt';
  setDownloadContent(link, 'Baixar log local');
  container.append(link);
}

function parseNumber(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (value === null || value === undefined || String(value).trim() === '') return null;
  let text = String(value).trim().replace(/\s/g, '');
  if (text.includes(',') && text.includes('.')) text = text.replace(/\./g, '').replace(',', '.');
  else text = text.replace(',', '.');
  const number = Number(text);
  return Number.isFinite(number) ? number : null;
}

function formatKg(value) {
  return Number(value).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

function setChargeMinimumSuggestionMessage(message = '') {
  if (!chargeMinimumSuggestion) return;
  chargeMinimumSuggestion.textContent = message;
  chargeMinimumSuggestion.hidden = !message;
}

function clearAutomaticChargeSuggestion() {
  if (chargeSuggestionValues && !chargeMinimumWasEdited && chargeMinimumInput.value === chargeSuggestionValues.minimumText) {
    chargeMinimumInput.value = '';
  }
  if (chargeSuggestionValues && !chargeMinimumHoleWasEdited && chargeMinimumHoleInput.value === chargeSuggestionValues.holeText) {
    chargeMinimumHoleInput.value = '';
  }
  chargeSuggestionValues = null;
}

function applyChargeMinimumSuggestion(minimum, holeId, sourceName) {
  const minimumText = Number(minimum).toFixed(2);
  const holeText = String(holeId);
  const previous = chargeSuggestionValues;
  const canSetMinimum = !chargeMinimumWasEdited
    || !chargeMinimumInput.value
    || (previous && chargeMinimumInput.value === previous.minimumText);
  const canSetHole = !chargeMinimumHoleWasEdited
    || !chargeMinimumHoleInput.value
    || (previous && chargeMinimumHoleInput.value === previous.holeText);

  applyingChargeSuggestion = true;
  if (canSetMinimum) chargeMinimumInput.value = minimumText;
  if (canSetHole) chargeMinimumHoleInput.value = holeText;
  applyingChargeSuggestion = false;
  chargeSuggestionValues = { minimumText, holeText };

  const manualNote = canSetMinimum && canSetHole
    ? ' Os campos foram preenchidos automaticamente.'
    : ' Valores digitados manualmente foram preservados.';
  setChargeMinimumSuggestionMessage(
    `Sugestão automática do ${sourceName}: ${formatKg(minimum)} kg no furo ${holeText}.${manualNote}`
  );
}

async function refreshChargeMinimumSuggestion() {
  const token = ++chargeSuggestionToken;
  const tableFiles = attachedFiles.filter(file => /\.(csv|xlsx|xlsm)$/i.test(file.name));
  if (!tableFiles.length) {
    clearAutomaticChargeSuggestion();
    setChargeMinimumSuggestionMessage();
    setSignatureOptions([]);
    return;
  }

  let parsedTables;
  try {
    parsedTables = await Promise.all(tableFiles.map(async file => ({ file, rows: await readTable(file) })));
  } catch (_error) {
    if (token === chargeSuggestionToken) {
      setSignatureOptions([]);
      setChargeMinimumSuggestionMessage('A sugestão aparecerá quando o Config Final.csv estiver anexado e legível.');
    }
    return;
  }
  if (token !== chargeSuggestionToken) return;

  const namedFinal = parsedTables.find(item => /config\s*final/i.test(item.file.name) && hasColumns(item.rows, REQUIRED_FINAL));
  const finalEntry = namedFinal || parsedTables.find(item => hasColumns(item.rows, REQUIRED_FINAL));
  if (!finalEntry) {
    setSignatureOptions([]);
    setChargeMinimumSuggestionMessage('Anexe o Config Final.csv para preencher a sugestão de carga mínima.');
    return;
  }
  // Lista de IDs do furo de assinatura: os Number do Config Final (o campo aceita digitação).
  setSignatureOptions(finalEntry.rows);

  const candidates = finalEntry.rows
    .map(row => ({ id: parseNumber(row.Number), charge: parseNumber(row.InputedCharge) }))
    .filter(item => item.id !== null && item.charge !== null && item.charge > 0);
  if (!candidates.length) {
    setChargeMinimumSuggestionMessage('Não foi encontrada carga positiva no Config Final.csv para sugerir um mínimo.');
    return;
  }

  const minimum = Math.min(...candidates.map(item => item.charge));
  const minimumCandidate = candidates.find(item => item.charge === minimum);
  const minimumIdCount = finalEntry.rows.filter(row => key(row.Number) === key(minimumCandidate.id)).length;
  if (minimumIdCount !== 1) {
    setChargeMinimumSuggestionMessage(`A sugestão não foi aplicada porque o ID ${minimumCandidate.id} aparece mais de uma vez no Config Final.csv.`);
    return;
  }
  applyChargeMinimumSuggestion(minimum, minimumCandidate.id, finalEntry.file.name);
}

function setChargeTargetError(message = '') {
  chargeTargetError.textContent = message;
  chargeTargetError.hidden = !message;
  chargeTargetInput.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function setChargeMinimumError(message = '') {
  chargeMinimumError.textContent = message;
  chargeMinimumError.hidden = !message;
  chargeMinimumInput.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function setChargeMinimumHoleError(message = '') {
  chargeMinimumHoleError.textContent = message;
  chargeMinimumHoleError.hidden = !message;
  chargeMinimumHoleInput.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function syncChargeTargetControls() {
  const enabled = chargeTargetToggle.checked;
  chargeTargetSettings.hidden = !enabled;
  chargeTargetSettings.setAttribute('aria-hidden', String(!enabled));
  if (!enabled) {
    setChargeTargetError();
    setChargeMinimumError();
    setChargeMinimumHoleError();
  }
}

function readChargeTarget() {
  if (!chargeTargetToggle.checked) return { enabled: false, target: null, minimum: null, minimumHoleId: '' };
  const target = parseNumber(chargeTargetInput.value);
  const minimum = parseNumber(chargeMinimumInput.value);
  const minimumHoleId = chargeMinimumHoleInput.value.trim();
  let firstError = '';
  if (target === null || target <= 0) {
    setChargeTargetError('Informe um total de carga realizada maior que zero.');
    firstError ||= 'Informe um total de carga realizada maior que zero.';
  } else {
    setChargeTargetError();
  }
  if (minimum === null || minimum <= 0) {
    setChargeMinimumError('Informe uma carga mínima por furo maior que zero.');
    firstError ||= 'Informe uma carga mínima por furo maior que zero.';
  } else {
    setChargeMinimumError();
  }
  if (!minimumHoleId) {
    setChargeMinimumHoleError('Informe o ID do furo que receberá a menor carga.');
    firstError ||= 'Informe o ID do furo que receberá a menor carga.';
  } else {
    setChargeMinimumHoleError();
  }
  if (firstError) {
    throw new Error(firstError);
  }
  return { enabled: true, target, minimum, minimumHoleId };
}

// Furo de assinatura (signature-hole.js): o ID é validado aqui; existência e tempo são validados em buildRows.
function setSignatureError(message = '') {
  if (!signatureError || !signatureInput) return;
  signatureError.textContent = message;
  signatureError.hidden = !message;
  signatureInput.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function setSignatureTimeError(message = '') {
  if (!signatureTimeError || !signatureTimeInput) return;
  signatureTimeError.textContent = message;
  signatureTimeError.hidden = !message;
  signatureTimeInput.setAttribute('aria-invalid', message ? 'true' : 'false');
}

// Campo do tempo manual: aparece só quando a entrada do furo de assinatura não tem tempo válido (ver generateLocally).
// Sem signatureTime (ou sem necessidade), o campo fica oculto e vazio.
function setSignatureTimeField(signatureTime = null) {
  if (!signatureTimeField) return;
  const visible = Boolean(signatureTime?.needsManual);
  signatureTimeField.hidden = !visible;
  setSignatureTimeError();
  if (!visible) {
    signatureTimeInput.value = '';
    signatureTimeHint.textContent = '';
    return;
  }
  signatureTimeHint.textContent = signatureTime.status === 'manual'
    ? `Tempo manual em uso: ${signatureTime.value} ms. A entrada do furo ${signatureTime.holeId} não tem tempo válido.`
    : `O furo de assinatura ${signatureTime.holeId} não tem tempo de detonação válido na entrada (vazio, negativo ou repetido de um furo anterior). ` +
      `Informe o tempo em milissegundos para usá-lo. Se deixar vazio, a célula do tempo sai como "${BUSINESS.signatureHoleTimeMissingLabel}".`;
}

function syncSignatureControls() {
  const enabled = signatureToggle.checked;
  signatureSettings.hidden = !enabled;
  signatureSettings.setAttribute('aria-hidden', String(!enabled));
  if (!enabled) {
    setSignatureError();
    setSignatureTimeField(null);
  }
}

function setSignatureOptions(rows) {
  if (!signatureOptionsList) return;
  signatureOptionsList.replaceChildren();
  const ids = [...new Set(rows.map(row => parseNumber(row.Number)).filter(number => number !== null))].sort((a, b) => a - b);
  ids.forEach(id => {
    const option = document.createElement('option');
    option.value = String(id);
    signatureOptionsList.append(option);
  });
}

function readSignatureHole() {
  if (!signatureToggle.checked) {
    setSignatureError();
    return { enabled: false, holeId: null, manualTime: null };
  }
  let holeId;
  try {
    holeId = window.OpenBlastSignatureHole.parseHoleId(signatureInput.value);
    setSignatureError();
  } catch (error) {
    setSignatureError(error.message);
    throw error;
  }
  return { enabled: true, holeId, manualTime: readSignatureManualTime() };
}

// Tempo manual só é lido com o campo visível (a entrada do furo não tem tempo válido). Vazio = null (não informado).
function readSignatureManualTime() {
  if (!signatureTimeField || signatureTimeField.hidden) return null;
  try {
    const manualTime = window.OpenBlastSignatureHole.parseManualTime(signatureTimeInput.value);
    setSignatureTimeError();
    return manualTime;
  } catch (error) {
    setSignatureTimeError(error.message);
    throw error;
  }
}

function signatureLogValue() {
  return signatureToggle?.checked ? (signatureInput?.value.trim() || '(vazio)') : '-';
}

function signatureTimeLogValue() {
  return signatureTimeField && !signatureTimeField.hidden ? (signatureTimeInput.value.trim() || '(vazio)') : '-';
}

// Erros do tempo manual (campo próprio do furo de assinatura; ver signature-hole.js).
const TIME_ERROR_CODES = ['SIGNATURE_HOLE_TIME_INPUT', 'SIGNATURE_HOLE_TIME_REPEATED'];

// Rótulo do tempo do furo de assinatura no resultado: entrada, manual ou "Não informado".
function describeSignatureTime(signatureTime) {
  if (signatureTime.status === 'manual') return `Informado pelo usuário (${signatureTime.value} ms)`;
  if (signatureTime.status === 'not-informed') return BUSINESS.signatureHoleTimeMissingLabel;
  return 'Entrada (Config Final)';
}

function readTimezoneOffset() {
  const value = timezoneOffset?.value || 'none';
  return value === 'none' ? null : value;
}

function readPlanIdentity() {
  const raw = planIdentityInput?.value.trim() || '';
  return { raw, manualPlanId: window.OpenBlastPlanId.parseManualPlanId(raw) };
}

function setManualFireTimeError(message = '') {
  if (!manualFireTimeError || !manualFireTimeInput) return;
  manualFireTimeError.textContent = message;
  manualFireTimeError.hidden = !message;
  manualFireTimeInput.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function setManualFireDateError(message = '') {
  if (!manualFireDateError || !manualFireDateInput) return;
  manualFireDateError.textContent = message;
  manualFireDateError.hidden = !message;
  manualFireDateInput.setAttribute('aria-invalid', message ? 'true' : 'false');
}

function readManualFireDate() {
  const raw = manualFireDateInput?.value.trim() || '';
  if (raw && !window.OpenBlastPlanId.normalizeFireDate(raw)) {
    setManualFireDateError('Selecione uma data válida para o desmonte.');
    const error = new Error('A data informada é inválida. Selecione uma data válida para o desmonte.');
    error.code = 'INVALID_FIRE_DATE';
    throw error;
  }
  setManualFireDateError();
  return raw;
}

function readManualFireTime() {
  const raw = manualFireTimeInput?.value.trim() || '';
  if (!raw) {
    setManualFireTimeError();
    return '';
  }
  const normalized = window.OpenBlastPlanId.normalizeFireTime(raw);
  if (!normalized) {
    setManualFireTimeError('Use um horário válido no formato HH:MM ou HH:MM:SS.');
    const error = new Error('O horário informado é inválido. Use o formato HH:MM ou HH:MM:SS.');
    error.code = 'INVALID_FIRE_TIME';
    throw error;
  }
  setManualFireTimeError();
  return normalized;
}

chargeTargetToggle.addEventListener('change', syncChargeTargetControls);
chargeTargetInput.addEventListener('input', () => setChargeTargetError());
chargeMinimumInput.addEventListener('input', () => {
  if (!applyingChargeSuggestion) chargeMinimumWasEdited = true;
  setChargeMinimumError();
});
chargeMinimumHoleInput.addEventListener('input', () => {
  if (!applyingChargeSuggestion) chargeMinimumHoleWasEdited = true;
  setChargeMinimumHoleError();
});
syncChargeTargetControls();
signatureToggle.addEventListener('change', syncSignatureControls);
// Trocar o ID invalida o tempo manual (ele era do furo anterior); o campo volta a aparecer só na próxima geração.
signatureInput.addEventListener('input', () => {
  setSignatureError();
  setSignatureTimeField(null);
});
signatureTimeInput.addEventListener('input', () => setSignatureTimeError());
// Valor inicial vindo de config.js (espelho de business.signature_hole_id); vazio = sem furo de assinatura.
if (BUSINESS.signatureHoleId) {
  signatureToggle.checked = true;
  signatureInput.value = String(BUSINESS.signatureHoleId);
}
syncSignatureControls();

function key(value) {
  const number = parseNumber(value);
  return number === null ? String(value ?? '').trim() : String(number);
}

// Colunas obrigatórias são reconhecidas sem diferenciar caixa, acentos ou espaços (table-headers.js).
// `renamed` lista os cabeçalhos ajustados, que viram aviso no resultado.
async function readTableDetailed(file) {
  const ext = file.name.toLowerCase().split('.').pop();
  if (!['csv', 'xlsx', 'xlsm'].includes(ext)) throw new Error(`Formato de tabela não permitido: ${file.name}`);
  const bytes = await file.arrayBuffer();
  const workbook = ext === 'csv'
    ? XLSX.read(new TextDecoder('utf-8').decode(bytes), { type: 'string', raw: true })
    : XLSX.read(bytes, { type: 'array', cellDates: false });
  const sheet = workbook.Sheets[workbook.SheetNames[0]];
  return window.OpenBlastTableHeaders.canonicalizeTable(XLSX.utils.sheet_to_json(sheet, { defval: '' }), {
    knownColumns: KNOWN_COLUMNS,
    aliases: ALIASES
  });
}

async function readTable(file) {
  return (await readTableDetailed(file)).rows;
}

// Plano de Perfuração (planilha): lê a aba cujo nome contém `elevationDesignSheetPattern`
// (sem acentos nem caixa), ou a primeira aba. Não entra no cálculo de furos, só na cota.
async function readDesignTableDetailed(file) {
  const workbook = XLSX.read(await file.arrayBuffer(), { type: 'array', cellDates: false });
  const { canonicalKey } = window.OpenBlastTableHeaders;
  const pattern = canonicalKey(BUSINESS.elevationDesignSheetPattern || '');
  const sheetName = workbook.SheetNames.find(name => pattern && canonicalKey(name).includes(pattern)) || workbook.SheetNames[0];
  const sheet = workbook.Sheets[sheetName];
  // Só as colunas de cota são reconhecidas; as demais do plano (ex.: "Z Toe") não entram no cálculo.
  return window.OpenBlastTableHeaders.canonicalizeTable(XLSX.utils.sheet_to_json(sheet, { defval: '' }), {
    knownColumns: REQUIRED_DESIGN
  });
}

function hasColumns(rows, columns) {
  if (!rows.length) return false;
  const available = new Set(rows.flatMap(row => Object.keys(row)));
  return columns.every(column => available.has(column));
}

function requireColumns(rows, columns, label) {
  const available = new Set(rows.flatMap(row => Object.keys(row)));
  const missing = columns.filter(column => !available.has(column));
  if (!rows.length) throw new Error(`O arquivo ${label} está vazio.`);
  if (missing.length) throw new Error(`${label}: colunas obrigatórias ausentes: ${missing.join(', ')}.`);
}

function decodeText(bytes) {
  const utf8 = new TextDecoder('utf-8').decode(bytes);
  return utf8.includes('\uFFFD') ? new TextDecoder('windows-1252').decode(bytes) : utf8;
}

const { extractPlanIds, normalizePlanId, resolvePlanAndFire } = window.OpenBlastPlanId;

function sourcePlanHints(files, parsedTables) {
  const hints = [];
  files.forEach(file => hints.push(...extractPlanIds(file.name)));
  parsedTables.forEach(item => {
    item.rows.slice(0, 20).forEach(row => Object.values(row).forEach(value => hints.push(...extractPlanIds(value))));
  });
  return [...new Set(hints.map(normalizePlanId).filter(Boolean))];
}

async function findSources(files, { allowMissingHistory = false, brexHistory = false } = {}) {
  setProgress(12, 'Lendo as tabelas e identificando os arquivos...');
  const tables = files.filter(file => /\.(csv|xlsx|xlsm)$/i.test(file.name));
  const parsedTables = await Promise.all(tables.map(async file => {
    try {
      const table = await readTableDetailed(file);
      return { file, rows: table.rows, renamed: table.renamed };
    } catch (error) { return { file, rows: [], renamed: [], error }; }
  }));
  const namedProject = parsedTables.find(item => /projeto\s*completo/i.test(item.file.name) && hasColumns(item.rows, REQUIRED_PROJECT));
  const namedFinal = parsedTables.find(item => /config\s*final/i.test(item.file.name) && hasColumns(item.rows, REQUIRED_FINAL));
  const projectEntry = namedProject || parsedTables.find(item => hasColumns(item.rows, REQUIRED_PROJECT));
  const finalEntry = namedFinal || parsedTables.find(item => hasColumns(item.rows, REQUIRED_FINAL));
  if (projectEntry && finalEntry && projectEntry.file.name === finalEntry.file.name) {
    throw new Error('Os arquivos de projeto e realizado precisam ser tabelas diferentes.');
  }
  // Aviso só para as tabelas que alimentam o cálculo; planilhas de apoio não entram no processamento.
  const usedTables = new Set([projectEntry?.file, finalEntry?.file]);
  const warnings = parsedTables
    .filter(item => item.renamed?.length && usedTables.has(item.file))
    .map(item => `${item.file.name}: cabeçalhos reconhecidos automaticamente (${item.renamed.map(change => `"${change.from}" → "${change.to}"`).join(', ')}).`);
  // Plano de Perfuração (planilha): identificado pelas colunas ID, X Collar, Y Collar e Z Collar.
  // Não é anexo obrigatório: sem ele, a cota depende do Config Final (ver elevation.js).
  const designCandidates = files.filter(file => /\.(?:xlsx|xlsm)$/i.test(file.name) && file !== projectEntry?.file && file !== finalEntry?.file);
  const designParsed = await Promise.all(designCandidates.map(async file => {
    try { return { file, ...(await readDesignTableDetailed(file)) }; } catch (error) { return { file, rows: [], renamed: [], error }; }
  }));
  const designEntry = designParsed.find(item => hasColumns(item.rows, REQUIRED_DESIGN));
  designParsed
    .filter(item => item !== designEntry && /perfura/i.test(item.file.name))
    .forEach(item => warnings.push(`${item.file.name}: colunas ${REQUIRED_DESIGN.join(', ')} não encontradas; a cota (Z) não foi lida desta planilha.`));
  if (designEntry?.renamed?.length) {
    warnings.push(`${designEntry.file.name}: cabeçalhos reconhecidos automaticamente (${designEntry.renamed.map(change => `"${change.from}" → "${change.to}"`).join(', ')}).`);
  }
  const textFiles = files.filter(file => /\.(?:txt|log)$/i.test(file.name));
  setProgress(30, allowMissingHistory ? 'Lendo as entradas; o histórico pode ser omitido no modo forçado...' : 'Lendo o histórico de disparos...');
  const textCandidates = await Promise.all(textFiles.map(async file => ({ file, text: decodeText(new Uint8Array(await file.arrayBuffer())) })));
  const histoEntry = textCandidates.find(item => /^HISTO-.*\.(?:txt|log)$/i.test(item.file.name))
    || textCandidates.find(item => /histo|historial.*bmo/i.test(item.file.name))
    || textCandidates.find(item => /\[\s*Fire\s*\][ \t]*(?:(?:\d{4}\/\d{1,2}\/\d{1,2}-)?\d{1,2}:\d{2}:\d{2})/i.test(item.text));
  const histo = histoEntry?.file;
  const pdf = files.find(file => /\.pdf$/i.test(file.name));
  if (!projectEntry || !finalEntry) throw new Error('Não foi possível identificar as tabelas. Confira se uma contém as colunas do projeto e outra as colunas do realizado.');
  if (!histo && !allowMissingHistory && !brexHistory) throw new Error('Envie o Historial da BMO: o arquivo .brex (se houver mais de um disparo, clique no disparo correto na lista). Sem ele, use “Forçar execução” e informe a data e o horário do desmonte.');
  if (!pdf) throw new Error('Envie o PP.pdf.');
  const pdfHeader = decodeText(new Uint8Array(await pdf.slice(0, 5).arrayBuffer()));
  if (!pdfHeader.startsWith('%PDF-')) throw new Error(`O arquivo ${pdf.name} não parece ser um PDF válido.`);
  return { project: projectEntry.file, projectRows: projectEntry.rows, final: finalEntry.file, finalRows: finalEntry.rows, histo, histoText: histoEntry?.text || '', histoMissing: !histo, pdf, planHints: sourcePlanHints(files, parsedTables), warnings, designRows: designEntry?.rows || [] };
}

// Nomes usados para derivar o ID do plano, na ordem de preferência: PDF primeiro,
// depois os demais anexos que não são tabelas de projeto/realizado nem HISTO.
function planDocumentNames(files, sources) {
  const roles = new Set([sources.project, sources.final, sources.histo, sources.pdf].map(file => file?.name));
  const others = files
    .filter(file => !roles.has(file.name) && !/\.(?:txt|log|brex)$/i.test(file.name))
    .map(file => file.name);
  return [sources.pdf?.name, ...others].filter(Boolean);
}

function findUniqueHoleIndex(rows, holeId) {
  const normalizedId = key(holeId);
  const indexes = rows.map((row, index) => key(row.Number) === normalizedId ? index : -1).filter(index => index >= 0);
  if (!indexes.length) {
    throw new Error(`O ID do furo de menor carga "${holeId}" não foi encontrado no plano realizado.`);
  }
  if (indexes.length > 1) {
    throw new Error(`O ID do furo de menor carga "${holeId}" aparece mais de uma vez no plano realizado.`);
  }
  return indexes[0];
}

function buildRows(projectRows, finalRows, event, chargeOptions = {}, designRows = [], signatureOptions = {}) {
  const projects = new Map(projectRows.map(row => [key(row.Number), row]));
  const mergedCandidates = finalRows.map(row => ({ ...(projects.get(key(row.Number)) || {}), ...row }));
  const merged = (BUSINESS.includeEliminated
    ? mergedCandidates
    : mergedCandidates.filter(row => parseNumber(row.eliminated) === null || parseNumber(row.eliminated) === 0))
    .sort((left, right) => (parseNumber(left.Number) ?? 0) - (parseNumber(right.Number) ?? 0));
  const numbers = merged.map(row => parseNumber(row.Number));
  // Furo de assinatura (SPEC.md, "Furo de assinatura"): sem ajustes de valor em carga (redistribuição e carga-alvo)
  // e tampão (variação). Conversões, arredondamentos e cota seguem a regra normal. ID ausente/repetido e tempo que
  // não pode ser preservado sem imputação bloqueiam com mensagem explícita.
  const signatureIndex = signatureOptions.enabled
    ? window.OpenBlastSignatureHole.findHoleIndex(numbers, signatureOptions.holeId)
    : -1;
  const preserved = new Set(signatureIndex >= 0 ? [signatureIndex] : []);
  const fixedIndexes = [...preserved];
  const rawTimes = merged.map(row => parseNumber(row.DetonatingTime));
  // Tempo do furo de assinatura (SPEC.md, "Furo de assinatura"): entrada válida, tempo manual ou "Não informado".
  const signatureTime = signatureIndex >= 0
    ? window.OpenBlastSignatureHole.resolveTime(rawTimes, signatureIndex, numbers[signatureIndex], signatureOptions.manualTime ?? null)
    : null;
  if (signatureTime?.status === 'manual') rawTimes[signatureIndex] = signatureTime.value;
  const timeNotInformed = signatureTime?.status === 'not-informed';
  // Cota (Z): regra em elevation.js. Furo sem cota fica em branco e entra em aviso (sem erro silencioso).
  const elevation = window.OpenBlastElevation.resolveElevations(
    merged.map((row, index) => ({
      number: numbers[index], x: parseNumber(row.X), y: parseNumber(row.Y), z: parseNumber(row.Z),
      zToe: parseNumber(row.Z_Toe), length: parseNumber(row.Length), angle: parseNumber(row.Angle),
      preserved: preserved.has(index)
    })),
    designRows.map(row => ({
      number: parseNumber(row.ID), x: parseNumber(row['X Collar']), y: parseNumber(row['Y Collar']), z: parseNumber(row['Z Collar'])
    })),
    {
      minM: BUSINESS.elevationPlausibleMinM, maxM: BUSINESS.elevationPlausibleMaxM,
      matchToleranceM: BUSINESS.elevationDesignMatchToleranceM
    }
  );
  // Furo de assinatura sem tempo fica fora da sequência de imputação: não é âncora nem é imputado; a célula recebe o rótulo.
  const timingInput = timeNotInformed ? rawTimes.filter((_, index) => index !== signatureIndex) : rawTimes;
  const imputedTimes = window.OpenBlastTiming.fillMissingTimes(timingInput).values;
  const times = timeNotInformed
    ? [...imputedTimes.slice(0, signatureIndex), BUSINESS.signatureHoleTimeMissingLabel, ...imputedTimes.slice(signatureIndex)]
    : imputedTimes;
  // O tempo do furo (entrada ou manual) recebe só o arredondamento para inteiro (nunca imputação).
  if (signatureTime && !timeNotInformed && times[signatureIndex] !== signatureTime.value) {
    throw new Error('O tempo de detonação do furo de assinatura foi imputado; ele não pode ser alterado.');
  }
  const rawCharges = merged.map(row => parseNumber(row.InputedCharge));
  const chargeNotes = [];
  // Sem bloco de carga-alvo: redistribuição padrão (zerados espalhados e regra da janela de furos vizinhos). Com o bloco, a
  // distribuição parte da entrada original: os zerados já são furos de carga baixa e sobem para a escada acima do mínimo.
  const baseCharges = chargeOptions.enabled
    ? rawCharges
    : window.OpenBlastCharge.redistributeZeroCharges(rawCharges, {
      enabled: BUSINESS.redistributeZeroCharges,
      zeroChargeMinimum: BUSINESS.zeroChargeMinimum,
      windowSize: BUSINESS.chargeWindowSize,
      windowMinGapKg: BUSINESS.chargeWindowMinGapKg,
      fixedIndexes,
      notes: chargeNotes
    });
  const positiveIndexes = rawCharges.map((value, index) => value !== null && value > 0 ? index : -1).filter(index => index >= 0);
  let chargeOptionsWithExtremes = chargeOptions;
  let chargeMetadata = null;
  if (chargeOptions.enabled) {
    if (positiveIndexes.length < 2) {
      throw new Error('São necessários pelo menos dois furos com carga positiva na planilha para preservar a maior carga.');
    }
    const minimumIndex = findUniqueHoleIndex(merged, chargeOptions.minimumHoleId);
    if (minimumIndex === signatureIndex) {
      const conflict = new Error('O furo de assinatura não pode ser o furo de menor carga: a carga dele é preservada como veio da entrada.');
      conflict.code = 'SIGNATURE_HOLE_CONFLICT';
      throw conflict;
    }
    const maximumIndex = positiveIndexes.reduce((best, index) => rawCharges[index] > rawCharges[best] ? index : best, positiveIndexes[0]);
    const maximumValue = rawCharges[maximumIndex];
    const maximumIndexes = positiveIndexes.filter(index => rawCharges[index] === maximumValue);
    if (maximumIndexes.includes(minimumIndex)) {
      throw new Error('O ID do furo de menor carga não pode pertencer a um furo de maior carga original.');
    }
    chargeOptionsWithExtremes = {
      ...chargeOptions,
      minimumIndex,
      minimumValue: chargeOptions.minimum,
      maximumIndex,
      maximumValue,
      maximumIndexes,
      fixedIndexes,
      // Passo entre as cargas de carga baixa (espelho de business.charge_minimum_step_kg). Avisos da distribuição.
      stepKg: BUSINESS.chargeMinimumStepKg,
      // Regra da janela de furos vizinhos (espelho de business.charge_window_size e charge_window_min_gap_kg).
      windowSize: BUSINESS.chargeWindowSize,
      windowMinGapKg: BUSINESS.chargeWindowMinGapKg,
      notes: chargeNotes
    };
    chargeMetadata = { minimumHoleId: numbers[minimumIndex], maximumHoleId: numbers[maximumIndex], maximumValue };
  }
  const charges = chargeOptions.enabled
    ? window.OpenBlastCharge.distributeCharges(baseCharges, chargeOptions.target, chargeOptionsWithExtremes)
    : baseCharges;
  if (signatureIndex >= 0 && charges[signatureIndex] !== rawCharges[signatureIndex]) {
    throw new Error('A carga do furo de assinatura foi alterada; a entrada deve ser preservada.');
  }
  const chargeWarnings = chargeNotes;
  const chargeAtMinimumCount = chargeOptions.enabled
    ? charges.filter(value => Math.abs(value - chargeOptions.minimum) < 1e-9).length
    : null;
  const stemming = window.OpenBlastStemming.applyVariation(
    merged.map(row => parseNumber(row.Stemming)),
    numbers,
    event.planId,
    { enabled: BUSINESS.stemmingVariation, maxDelta: BUSINESS.stemmingMaxDelta, preservedIndexes: fixedIndexes }
  );
  return stemming.then(stemmingValues => {
    const data = merged.map((row, index) => {
      const diameterRaw = parseNumber(row.Diameter);
      // Conversão normal (metros para polegadas), inclusive no furo de assinatura.
      const diameter = diameterRaw !== null && diameterRaw < 1 ? (diameterRaw * 1000) / 25.4 : diameterRaw;
      return {
        Data: event.date, Horario: event.time, Plano: event.planId, Tipo: BUSINESS.type, id: numbers[index],
        y: parseNumber(row.Y), x: parseNumber(row.X),
        'Z (crest)': elevation.byNumber.get(numbers[index])?.zCrest ?? null,
        'Z (toe)': elevation.byNumber.get(numbers[index])?.zToe ?? null,
        'profundidade prevista': parseNumber(row.Length_m ?? row.p_length), 'profundidade realizada': parseNumber(row.Length),
        azimute: parseNumber(row.Azimuth), inclinacao: parseNumber(row.Angle), 'cargas previstas': parseNumber(row.Total_Charge_kg),
        'cargas realizadas': charges[index], 'tampao previsto': parseNumber(row.Stemming_m), 'tampao realizado': stemmingValues[index],
        subfuracao: parseNumber(row.Subdrilling) ?? parseNumber(row.Subdrilling_m), diametro: diameter, 'tempo detonacao (ms)': times[index]
      };
    });
    return {
      data,
      chargeMetadata,
      chargeWarnings,
      chargeAtMinimumCount,
      sourceFinalRows: finalRows.length,
      excludedRows: mergedCandidates.length - merged.length,
      elevationWarnings: elevation.warnings,
      signatureHoleId: signatureIndex >= 0 ? numbers[signatureIndex] : null,
      signatureTime: signatureTime ? { ...signatureTime, holeId: numbers[signatureIndex] } : null
    };
  });
}

function summarizeChargeDistribution(data, chargeOptions = {}, chargeMetadata = {}) {
  const values = data.map(row => row['cargas realizadas']);
  if (!values.length || values.some(value => !Number.isFinite(value))) {
    throw new Error('Não foi possível resumir as cargas realizadas após a distribuição.');
  }
  const minimumIndex = chargeOptions.enabled
    ? data.findIndex(row => key(row.id) === key(chargeOptions.minimumHoleId))
    : values.reduce((best, value, index) => value < values[best] ? index : best, 0);
  const maximumIndex = values.reduce((best, value, index) => value > values[best] ? index : best, 0);
  if (minimumIndex < 0) throw new Error('O ID do furo de menor carga não foi encontrado na saída.');
  return {
    total: values.reduce((sum, value) => sum + value, 0),
    minimum: values[minimumIndex],
    minimumHoleId: data[minimumIndex].id,
    maximum: chargeMetadata.maximumValue ?? values[maximumIndex],
    maximumHoleId: chargeMetadata.maximumHoleId ?? data[maximumIndex].id
  };
}

// signatureHoleId: ID do furo de assinatura (null sem furo). Com furo, a aba Resumo ganha uma coluna extra.
function buildWorkbook(data, event, signatureHoleId = null) {
  const sheet = XLSX.utils.json_to_sheet(data, { header: OUTPUT_COLUMNS });
  sheet['!cols'] = [14, 12, 12, 12, 10, 12, 12, 12, 12, 18, 18, 12, 12, 16, 16, 16, 16, 12, 12, 18].map(width => ({ wch: width }));
  const summaryData = window.OpenBlastSignatureHole.summaryRows(event, signatureHoleId, BUSINESS.summarySignatureColumnName);
  const summary = XLSX.utils.aoa_to_sheet(summaryData);
  const summaryWidths = [16, 14, 12, 18];
  summary['!cols'] = summaryData[0].map((_, index) => ({ wch: summaryWidths[index] }));
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, sheet, 'Dados dos Furos');
  XLSX.utils.book_append_sheet(workbook, summary, 'Resumo');
  return workbook;
}

async function generateLocally(files, chargeOptions = {}, timeOptions = {}, planOptions = {}, signatureOptions = {}) {
  if (typeof XLSX === 'undefined') throw new Error('A biblioteca local de Excel não carregou. Recarregue a página e tente novamente.');
  if (files.length > 20) throw new Error('Envie no máximo 20 arquivos por execução.');
  const totalBytes = files.reduce((total, file) => total + file.size, 0);
  if (totalBytes > 250 * 1024 * 1024) throw new Error('Os anexos excedem o limite total de 250 MB.');
  const names = files.map(file => file.name.trim().toLocaleLowerCase());
  if (new Set(names).size !== names.length) throw new Error('Há arquivos com nomes repetidos no envio. Renomeie-os antes de tentar novamente.');
  const force = Boolean(planOptions.force);
  const brexHistory = Boolean(window.OpenBlastBrexImport.hasSelection());
  const sources = await findSources(files, { allowMissingHistory: force, brexHistory });
  const fromBrex = sources.histoMissing && brexHistory;
  planOptions.histoMissing = sources.histoMissing;
  setProgress(48, 'Validando colunas e identificando o plano...');
  const { projectRows, finalRows, histoText, planHints } = sources;
  requireColumns(projectRows, REQUIRED_PROJECT, sources.project.name);
  requireColumns(finalRows, REQUIRED_FINAL, sources.final.name);
  const planIdentity = planOptions.planIdentity || {};
  const manualFireDate = planOptions.manualFireDate || '';
  const manualFireTime = planOptions.manualFireTime || '';
  if (sources.histoMissing && force && !manualFireDate) {
    const error = new Error('O Historial da BMO não foi anexado. Informe a data local do desmonte no site para forçar a execução.');
    error.code = 'MISSING_FIRE_DATE';
    error.histoMissing = true;
    throw error;
  }
  if (sources.histoMissing && force && !manualFireTime) {
    const error = new Error('O Historial da BMO não foi anexado. Informe o horário local do desmonte no site para forçar a execução.');
    error.code = 'MISSING_FIRE_TIME';
    error.histoMissing = true;
    throw error;
  }
  const resolvedEvent = resolvePlanAndFire(histoText, planHints, {
    force,
    manualPlanId: planIdentity.manualPlanId,
    manualFireDate,
    manualFireTime,
    allowMissingHistory: sources.histoMissing && force,
    brexHistory: fromBrex
  });
  // O horário digitado e o fallback 12:00:00 já representam o horário local
  // do desmonte. Apenas horários lidos do HISTO passam pela conversão de fuso.
  const eventTimezoneOffset = resolvedEvent.timeSource ? null : timeOptions.timezoneOffset;
  const event = window.OpenBlastTimezone.convertEvent({
    ...resolvedEvent,
    forced: force,
    planIdentity: planIdentity.raw || ''
  }, eventTimezoneOffset);
  if (manualFireDate) {
    event.date = window.OpenBlastPlanId.normalizeFireDate(manualFireDate);
    event.dateSource = fromBrex ? 'brex' : 'manual';
  }
  // Ordem: ID digitado -> ID dos anexos/HISTO -> nome do arquivo -> ID gerado (plan-label.js).
  const identity = window.OpenBlastPlanLabel.resolvePlanIdentity({
    typedRaw: planIdentity.raw || '',
    manualPlanId: planIdentity.manualPlanId || '',
    resolvedPlanId: resolvedEvent.planId || '',
    fileNames: planDocumentNames(files, sources),
    date: event.date,
    time: event.time,
    config: PLAN_LABEL_CONFIG
  });
  const resolvedNumericId = resolvedEvent.planId || '';
  event.planId = identity.planId;
  event.planIdSource = identity.source;
  if (identity.source === 'typed' && resolvedNumericId && resolvedNumericId !== identity.planId && !sources.histoMissing && !event.histoPlanId) {
    event.histoPlanId = resolvedNumericId;
  }
  const outputName = window.OpenBlastPlanLabel.outputFileName(event.planId, PLAN_LABEL_CONFIG);
  const warnings = [...(sources.warnings || []), ...identity.warnings, ...outputName.warnings];
  setProgress(62, 'Montando os dados dos furos...');
  const builtRows = await buildRows(projectRows, finalRows, event, chargeOptions, sources.designRows, signatureOptions);
  warnings.push(...builtRows.elevationWarnings, ...builtRows.chargeWarnings);
  if (builtRows.signatureTime?.status === 'not-informed') {
    warnings.push(
      `Furo de assinatura ${builtRows.signatureHoleId}: sem tempo de detonação válido na entrada; a célula do tempo saiu como ` +
      `"${BUSINESS.signatureHoleTimeMissingLabel}". Informe o tempo manualmente no campo do furo de assinatura e gere novamente, se quiser o tempo no Excel.`
    );
  }
  const data = builtRows.data;
  if (!data.length) throw new Error('A validação não encontrou furos válidos para exportar.');
  // O rótulo "Não informado" só é aceito na linha do furo de assinatura sem tempo; nos demais furos ele bloqueia.
  const notInformedLabel = BUSINESS.signatureHoleTimeMissingLabel;
  const notInformedRows = data.filter(row => row['tempo detonacao (ms)'] === notInformedLabel);
  if (notInformedRows.length > 1 || (notInformedRows.length === 1 && notInformedRows[0].id !== builtRows.signatureHoleId)) {
    throw new Error('Há furos sem uma temporização inteira e não negativa após a simulação.');
  }
  const timing = data.map(row => row['tempo detonacao (ms)']).filter(value => value !== notInformedLabel);
  if (timing.some(value => !Number.isInteger(value) || value < 0)) throw new Error('Há furos sem uma temporização inteira e não negativa após a simulação.');
  if (new Set(timing).size !== timing.length) throw new Error('Há furos com temporização repetida após a simulação.');
  const chargeSummary = chargeOptions.enabled ? summarizeChargeDistribution(data, chargeOptions, builtRows.chargeMetadata) : null;
  if (BUSINESS.includeEliminated && data.length !== finalRows.length) {
    throw new Error(`A quantidade de furos exportados (${data.length}) divergiu do Config Final (${finalRows.length}).`);
  }
  return {
    workbook: buildWorkbook(data, event, builtRows.signatureHoleId), event, rows: data.length,
    fileName: outputName.fileName, warnings, planIdSource: identity.source,
    totalCharge: data.reduce((sum, row) => sum + (row['cargas realizadas'] ?? 0), 0),
    sourceFinalRows: builtRows.sourceFinalRows,
    excludedRows: builtRows.excludedRows,
    chargeTargetApplied: Boolean(chargeOptions.enabled), chargeTarget: chargeOptions.target,
    chargeMinimum: chargeSummary?.minimum, chargeMinimumHoleId: chargeSummary?.minimumHoleId,
    chargeMaximum: chargeSummary?.maximum, chargeMaximumHoleId: chargeSummary?.maximumHoleId,
    chargeAtMinimumCount: builtRows.chargeAtMinimumCount,
    signatureHoleId: builtRows.signatureHoleId,
    signatureTime: builtRows.signatureTime
  };
}

async function runGeneration(force = false) {
  if (!attachedFiles.length) {
    result.className = 'result error';
    result.replaceChildren();
    const title = document.createElement('h3');
    title.textContent = 'Nenhum arquivo selecionado';
    const message = document.createElement('p');
    message.textContent = 'Anexe os arquivos do plano para continuar.';
    result.append(title, message);
    result.hidden = false;
    statusText.textContent = 'Aguardando arquivos';
    result.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    return;
  }
  const planIdentity = readPlanIdentity();
  const generationOptions = { force, planIdentity };
  button.disabled = true; if (forceButton) forceButton.disabled = true; result.hidden = true; statusBox.classList.add('busy'); statusText.textContent = 'Processando localmente...'; setProgress(4, 'Iniciando validação...');
  try {
    generationOptions.manualFireDate = readManualFireDate();
    generationOptions.manualFireTime = readManualFireTime();
    await refreshChargeMinimumSuggestion();
    const chargeOptions = readChargeTarget();
    const signatureHole = readSignatureHole();
    const generated = await generateLocally(attachedFiles, chargeOptions, { timezoneOffset: readTimezoneOffset() }, generationOptions, signatureHole);
    setSignatureTimeField(generated.signatureTime);
    setProgress(88, 'Gerando o arquivo Excel...');
    const filename = generated.fileName;
    const bytes = XLSX.write(generated.workbook, { bookType: 'xlsx', type: 'array' });
    const link = document.createElement('a');
    link.className = 'download'; link.href = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
    link.download = filename; setDownloadContent(link, 'Baixar plano realizado');
    result.className = 'result'; result.replaceChildren();
    const title = document.createElement('h3');
    title.textContent = generated.event.forced
      ? 'Plano gerado com execução forçada'
      : generated.chargeTargetApplied ? 'Plano gerado com carga-alvo aplicada' : 'Plano gerado com sucesso';
    result.append(title);
    if (generated.event.forced) {
      const forceNote = document.createElement('p');
      forceNote.textContent = generated.event.historySource === 'missing'
        ? `O Historial da BMO não foi anexado. A execução forçada usou a data ${generated.event.date} e o horário local ${generated.event.time} informados por você. As validações de estrutura, furos e temporização foram mantidas.`
        : generated.event.timeSource === 'force-default'
        ? 'O HISTO não apresentou um horário [Fire] legível. A execução forçada usou 12:00:00 como horário local sintético; as validações de estrutura, furos e temporização foram mantidas.'
        : generated.event.timeSource === 'manual'
        ? `O horário local ${generated.event.time} foi informado pelo usuário porque o horário do HISTO não foi usado. As demais validações foram mantidas.`
        : generated.event.histoPlanId
        ? `A execução foi forçada para o plano ${generated.event.planId}; o HISTO registrou o disparo como ${generated.event.histoPlanId}. As demais validações foram mantidas.`
        : 'A execução foi forçada com o identificador informado. As validações de estrutura, furos e temporização foram mantidas.';
      result.append(forceNote);
    }
    if (generated.signatureHoleId !== null && generated.signatureHoleId !== undefined) {
      const signatureNote = document.createElement('p');
      signatureNote.textContent = `Furo de assinatura ${generated.signatureHoleId}: carga e tampão realizado não receberam ajustes automáticos (redistribuição, carga-alvo e variação). Conversões, arredondamentos, tempo e cota seguem a regra normal dos demais furos.`;
      result.append(signatureNote);
    }
    if (generated.chargeTargetApplied) {
      const targetNote = document.createElement('p');
      targetNote.textContent = `Distribuição concluída em todo o plano: total de ${formatKg(generated.chargeTarget)} kg, mínimo de ${formatKg(generated.chargeMinimum)} kg no furo ${generated.chargeMinimumHoleId} e máximo de ${formatKg(generated.chargeMaximum)} kg preservado no furo ${generated.chargeMaximumHoleId}.`;
      result.append(targetNote);
    }
    if (generated.warnings.length) {
      const box = document.createElement('div');
      box.className = 'result-warnings';
      box.setAttribute('role', 'status');
      const heading = document.createElement('strong');
      heading.textContent = generated.warnings.length === 1 ? 'Aviso (não bloqueia o arquivo)' : `Avisos (${generated.warnings.length}; não bloqueiam o arquivo)`;
      const items = document.createElement('ul');
      generated.warnings.forEach(warning => { const item = document.createElement('li'); item.textContent = warning; items.append(item); });
      box.append(heading, items);
      result.append(box);
    }
    const metrics = document.createElement('div'); metrics.className = 'metrics';
    const planSourceLabels = { typed: 'Digitado', documents: 'Anexos ou HISTO', 'file-name': 'Nome do arquivo (automático)', generated: 'Gerado (automático)' };
    const metricsData = [['Plano', generated.event.planId], ['Origem do ID', planSourceLabels[generated.planIdSource] || generated.planIdSource], ['Arquivo', generated.fileName], ['Data do disparo', generated.event.date], ['Horário do disparo', generated.event.time], ['Furos no Config Final', generated.sourceFinalRows.toLocaleString('pt-BR')], ['Total de furos', generated.rows.toLocaleString('pt-BR')], ['Carga realizada', `${formatKg(generated.totalCharge)} kg`]];
    metricsData.push(['Fuso horário', generated.event.timezoneOffset || (generated.event.timeSource ? 'Horário local informado' : 'Original')]);
    metricsData.push(['Fonte da data', generated.event.dateSource === 'brex' ? 'BREX' : generated.event.dateSource === 'manual' ? 'Informada pelo usuário' : 'HISTO']);
    metricsData.push(['Historial da BMO', generated.event.historySource === 'brex' ? 'BREX' : generated.event.historySource === 'missing' ? 'Não anexado (forçada)' : 'Anexado']);
    metricsData.push(['Fonte do horário', generated.event.timeSource === 'force-default' ? 'Fallback forçado (12:00:00)' : generated.event.historySource === 'brex' ? 'BREX' : generated.event.timeSource === 'manual' ? 'Informado pelo usuário' : 'HISTO']);
    metricsData.push(['Execução', generated.event.forced ? 'Forçada' : 'Automática']);
    if (generated.signatureHoleId !== null && generated.signatureHoleId !== undefined) metricsData.push(['Furo de assinatura', generated.signatureHoleId]);
    if (generated.signatureTime) metricsData.push(['Tempo do furo de assinatura', describeSignatureTime(generated.signatureTime)]);
    if (generated.event.planIdentity) metricsData.push(['ID / nome informado', generated.event.planIdentity]);
    if (generated.event.histoPlanId) metricsData.push(['ID no HISTO', generated.event.histoPlanId]);
    if (generated.chargeTargetApplied) {
      metricsData.push(['Alvo aplicado', `${formatKg(generated.chargeTarget)} kg`]);
      metricsData.push(['Mínimo aplicado', `${formatKg(generated.chargeMinimum)} kg`]);
      metricsData.push(['ID do menor', generated.chargeMinimumHoleId]);
      metricsData.push(['Furos na carga mínima', String(generated.chargeAtMinimumCount)]);
      metricsData.push(['Máximo preservado', `${formatKg(generated.chargeMaximum)} kg`]);
      metricsData.push(['ID do maior', generated.chargeMaximumHoleId]);
    }
    metricsData.forEach(([label, value]) => { const metric = document.createElement('div'); metric.className = 'metric'; metric.innerHTML = `<small>${label}</small><strong>${value}</strong>`; metrics.append(metric); });
    result.append(metrics, link); statusText.textContent = 'Online'; setProgress(100, 'Concluído. O Excel está pronto para baixar.');
  } catch (error) {
    result.className = 'result error'; result.replaceChildren();
    const title = document.createElement('h3'); title.textContent = 'Não foi possível gerar o plano';
    const message = document.createElement('p'); message.textContent = error.message || String(error);
    result.append(title, message);
    if (TIME_ERROR_CODES.includes(error.code)) {
      setSignatureTimeError(error.message);
      signatureTimeInput?.focus();
    } else if (String(error.code || '').startsWith('SIGNATURE_HOLE')) {
      setSignatureError(error.message);
      signatureInput?.focus();
    }
    if (error.code === 'MISSING_FIRE_TIME') {
      const missingHistory = error.histoMissing || /Historial da BMO não foi anexado/i.test(error.message || '');
      setManualFireTimeError(missingHistory
        ? 'Sem o Historial da BMO, informe o horário local do desmonte para usar “Forçar execução”.'
        : 'O HISTO não trouxe um horário [Fire] legível. Informe o horário local do desmonte e tente novamente.');
      const hint = document.createElement('p');
      hint.className = 'force-hint';
      hint.textContent = missingHistory
        ? 'O botão “Forçar execução” aceita a ausência do histórico, mas precisa da data e do horário informados acima.'
        : 'Preencha o horário acima. Se usar “Forçar execução” sem preencher, o sistema usará 12:00:00 automaticamente.';
      result.append(hint);
      manualFireTimeInput?.focus();
    } else if (error.code === 'MISSING_FIRE_DATE') {
      setManualFireDateError('Informe a data local do desmonte. Sem HISTO, ela é obrigatória.');
      const hint = document.createElement('p');
      hint.className = 'force-hint';
      hint.textContent = 'A data gravada no Excel deve ser a data em que o desmonte aconteceu.';
      result.append(hint);
      manualFireDateInput?.focus();
    } else if (error.code === 'INVALID_FIRE_DATE') {
      setManualFireDateError(error.message);
      manualFireDateInput?.focus();
    } else if (!force && /não foi encontrado no HISTO|múltiplos blocos|IDs diferentes/i.test(error.message || '')) {
      const hint = document.createElement('p');
      hint.className = 'force-hint';
      hint.textContent = 'Se a divergência for apenas o mês do ID, informe o plano acima e use o botão “Forçar execução”.';
      result.append(hint);
    }
    addLogDownload(result, makeClientLog(error, { force, planIdentity, manualFireDate: manualFireDateInput?.value.trim() || '', manualFireTime: manualFireTimeInput?.value.trim() || '', histoMissing: error.histoMissing ?? generationOptions.histoMissing, signatureHole: signatureLogValue(), signatureTime: signatureTimeLogValue() })); statusText.textContent = 'Falha na validação local'; setProgress(100, 'A validação foi interrompida. Consulte o erro abaixo.');
  } finally { result.hidden = false; button.disabled = false; syncActionControls(); statusBox.classList.remove('busy'); result.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
}

form.addEventListener('submit', event => {
  event.preventDefault();
  runGeneration(false);
});

forceButton?.addEventListener('click', () => {
  if (!attachedFiles.length) return;
  const identity = planIdentityInput?.value.trim() || 'identificação automática pelos anexos';
  const rawDate = manualFireDateInput?.value.trim() || '';
  const rawTime = manualFireTimeInput?.value.trim() || '';
  const dateNote = rawDate
    ? `Será usada a data local informada: ${window.OpenBlastPlanId.normalizeFireDate(rawDate) || rawDate}.`
    : 'Sem o Historial da BMO, informe a data local do desmonte acima.';
  const timeNote = rawTime
    ? `Será usado o horário local informado: ${window.OpenBlastPlanId.normalizeFireTime(rawTime) || rawTime}.`
    : 'Sem o Historial da BMO, informe o horário local acima; com HISTO sem horário legível, será usado 12:00:00 local.';
  const confirmed = window.confirm(`Forçar execução usando ${identity}?\n\n${dateNote}\n${timeNote}\n\nAs validações de tabelas, PDF, furos e temporização continuam ativas.`);
  if (confirmed) runGeneration(true);
});
