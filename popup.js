import { AREAS, parseBackup, serializeBackup } from './lib/backup.js';
import { createCookieStore } from './lib/cookies.js';
import { createWebStorage } from './lib/web-storage.js';

const $ = (id) => document.getElementById(id);
const AREA_LABELS = { cookies: 'cookie', localStorage: 'local storage', sessionStorage: 'session storage' };
const PREVIEW_LENGTH = 300;
const MAX_SHOWN_FAILURES = 5;

const query = new URLSearchParams(location.search);
const requestedTabId = Number(query.get('tabId')) || null;

const state = {
  tab: null,
  area: 'cookies',
  stores: {},
  items: {},
  errors: {},
  original: null, // voce in modifica; null per una voce nuova
};

/* ---------- Dati ---------- */

async function getTargetTab() {
  if (requestedTabId) return chrome.tabs.get(requestedTabId);
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function connect() {
  state.tab = await getTargetTab();
  // Senza permesso sull'host Chrome non fornisce tab.url (es. pagine chrome://).
  if (!/^https?:/.test(state.tab?.url ?? '')) {
    throw new Error('Questa pagina non è supportata. Apri un sito http o https.');
  }
  state.stores = {
    cookies: await createCookieStore(state.tab),
    localStorage: createWebStorage(state.tab, 'localStorage'),
    sessionStorage: createWebStorage(state.tab, 'sessionStorage'),
  };
}

async function loadItems() {
  await Promise.all(
    AREAS.map(async (area) => {
      try {
        const items = await state.stores[area].list();
        state.items[area] = items.sort((a, b) => a.name.localeCompare(b.name));
        state.errors[area] = null;
      } catch (error) {
        state.items[area] = [];
        state.errors[area] = error.message;
      }
    }),
  );
}

function setConnected(connected) {
  for (const id of ['export', 'import', 'detach']) $(id).disabled = !connected;
}

async function refresh() {
  try {
    await connect();
    await loadItems();
    $('site').textContent = new URL(state.tab.url).origin;
    setConnected(true);
    showList();
  } catch (error) {
    setConnected(false);
    $('site').textContent = 'CRUD Cookie & Storage';
    $('list-view').hidden = true;
    $('editor').hidden = true;
    showMessage(error.message, true);
  }
}

/* ---------- Elenco ---------- */

function visibleItems() {
  const text = $('filter').value.toLowerCase();
  return state.items[state.area].filter(
    ({ name, value }) => name.toLowerCase().includes(text) || value.toLowerCase().includes(text),
  );
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const formatDate = (seconds) => new Date(seconds * 1000).toLocaleString('it-IT');

function describeCookie(cookie) {
  return [
    `${cookie.domain}${cookie.path}`,
    cookie.expirationDate === undefined ? 'Sessione' : `Scade ${formatDate(cookie.expirationDate)}`,
    cookie.secure && 'Secure',
    cookie.httpOnly && 'HttpOnly',
    cookie.partitionKey && 'Partitioned',
  ].filter(Boolean).join(' · ');
}

const displayName = (item) => item.name || '(nome vuoto)';

const countLabel = (count) => (count === 1 ? '1 voce' : `${count} voci`);

function renderItem(item) {
  const row = element('span', 'row');
  row.append(element('span', '', displayName(item)), element('span', '', item.value.slice(0, PREVIEW_LENGTH)));

  const open = element('button', 'open');
  open.type = 'button';
  open.append(row);
  if (state.area === 'cookies') open.append(element('span', 'meta', describeCookie(item)));
  open.addEventListener('click', () => showEditor(item));

  const remove = element('button', 'danger', 'Elimina');
  remove.type = 'button';
  remove.setAttribute('aria-label', `Elimina ${displayName(item)}`);
  remove.addEventListener('click', () => removeItems([item], `Eliminare "${displayName(item)}"?`));

  const line = element('li');
  line.append(open, remove);
  return line;
}

function renderList() {
  for (const button of document.querySelectorAll('nav button')) {
    const { area } = button.dataset;
    button.setAttribute('aria-pressed', String(area === state.area));
    button.querySelector('span').textContent = state.errors[area] ? '!' : state.items[area].length;
  }

  const items = visibleItems();
  const filtered = $('filter').value !== '';
  const error = state.errors[state.area];
  $('items').replaceChildren(...items.map(renderItem));
  $('create').disabled = Boolean(error);
  $('remove-all').disabled = items.length === 0;
  $('remove-all').textContent = filtered ? `Elimina filtrati (${items.length})` : 'Elimina tutti';
  $('empty').hidden = items.length > 0;
  $('empty').textContent = error
    ? `Lettura non riuscita: ${error}`
    : filtered ? 'Nessuna voce corrisponde al filtro.' : 'Nessuna voce. Premi "Nuovo" per crearne una.';
}

function showList() {
  $('editor').hidden = true;
  $('list-view').hidden = false;
  hideMessage();
  renderList();
}

/* ---------- Editor ---------- */

// I controlli HTML possono normalizzare il testo (es. CRLF in LF, o i millisecondi di una data).
// Se l'utente non tocca un campo, si salva il dato originale e non quello normalizzato.
const pristine = new Map();

function setField(id, shown, original = shown) {
  $(id).value = shown;
  pristine.set(id, { shown: $(id).value, original });
}

function getField(id, parse = (text) => text) {
  const { shown, original } = pristine.get(id);
  return $(id).value === shown ? original : parse($(id).value);
}

function toLocalInput(seconds) {
  const date = new Date(seconds * 1000);
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
}

const inOneYear = () => Math.floor(Date.now() / 1000) + 365 * 24 * 3600;

function showEditor(item) {
  state.original = item;
  const isCookie = state.area === 'cookies';

  $('editor-title').textContent = `${item ? 'Modifica' : 'Nuovo'} – ${isCookie ? 'Cookie' : state.area}`;
  setField('name', item?.name ?? '');
  setField('value', item?.value ?? '');
  $('cookie-fields').hidden = !isCookie;
  $('remove').hidden = !item;

  if (isCookie) {
    const url = new URL(state.tab.url);
    const cookie = item ?? {
      domain: url.hostname,
      path: '/',
      hostOnly: true,
      secure: url.protocol === 'https:',
      httpOnly: false,
      sameSite: 'lax',
    };
    const expires = cookie.expirationDate ?? inOneYear();
    setField('domain', cookie.domain);
    setField('path', cookie.path);
    setField('expires', toLocalInput(expires), expires);
    $('session').checked = cookie.expirationDate === undefined;
    $('expires').disabled = $('session').checked;
    $('host-only').checked = cookie.hostOnly;
    $('secure').checked = cookie.secure;
    $('http-only').checked = cookie.httpOnly;
    $('same-site').value = cookie.sameSite;
  }

  hideMessage();
  $('list-view').hidden = true;
  $('editor').hidden = false;
  $(item ? 'value' : 'name').focus();
}

function readEditor() {
  const draft = { name: getField('name'), value: getField('value') };
  if (!draft.name && state.original?.name !== '') throw new Error('Il nome è obbligatorio.');
  if (state.area !== 'cookies') return draft;

  Object.assign(draft, {
    domain: getField('domain'),
    path: getField('path'),
    hostOnly: $('host-only').checked,
    secure: $('secure').checked,
    httpOnly: $('http-only').checked,
    sameSite: $('same-site').value,
    partitionKey: state.original?.partitionKey,
  });
  if (!$('session').checked) {
    draft.expirationDate = getField('expires', (text) => new Date(text).getTime() / 1000);
  }
  return draft;
}

/* ---------- Azioni ---------- */

function showMessage(text, isError = false) {
  $('message').textContent = text;
  $('message').classList.toggle('error', isError);
  $('message').hidden = false;
}

function hideMessage() {
  $('message').hidden = true;
}

function confirmRemoval(text) {
  const dialog = $('confirm');
  $('confirm-text').textContent = text;
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener('close', () => resolve(dialog.returnValue === 'ok'), { once: true });
  });
}

async function removeItems(items, question) {
  if (!(await confirmRemoval(question))) return;
  let failure = null;
  try {
    await state.stores[state.area].remove(items);
  } catch (error) {
    failure = error;
  }
  // L'elenco si ricarica anche dopo un errore: una parte delle voci può essere già eliminata.
  await loadItems();
  showList();
  if (failure) showMessage(failure.message, true);
  else showMessage(items.length === 1 ? `"${displayName(items[0])}" eliminato.` : `Eliminazione completata: ${countLabel(items.length)}.`);
}

async function submitEditor(event) {
  event.preventDefault();
  const submit = event.submitter ?? $('editor').querySelector('[type="submit"]');
  submit.disabled = true;
  try {
    const draft = readEditor();
    await state.stores[state.area].save(state.original, draft);
    await loadItems();
    showList();
    showMessage(`"${displayName(draft)}" salvato.`);
  } catch (error) {
    showMessage(error.message, true);
  } finally {
    submit.disabled = false;
  }
}

/* ---------- Esportazione e importazione ---------- */

async function exportBackup() {
  await loadItems();
  showList();
  const failed = AREAS.filter((area) => state.errors[area]);
  if (failed.length) {
    // Un file parziale sembrerebbe completo: meglio nessun file.
    showMessage(`Esportazione annullata. Lettura non riuscita: ${state.errors[failed[0]]}`, true);
    return;
  }
  const { origin, hostname } = new URL(state.tab.url);
  const blob = new Blob([serializeBackup(origin, state.items)], { type: 'application/json' });
  const link = element('a');
  link.href = URL.createObjectURL(blob);
  link.download = `storage_${hostname}_${new Date().toISOString().slice(0, 10)}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
  showMessage('File esportato. Contiene i valori in chiaro, inclusi i cookie di sessione: non condividerlo.');
}

let pendingImport = null;

function showImportSummary(text, isError = false) {
  $('import-summary').textContent = text;
  $('import-summary').classList.toggle('error', isError);
}

function openImportDialog() {
  pendingImport = null;
  $('import-form').reset();
  $('import-submit').disabled = true;
  showImportSummary('Scegli un file esportato da questa estensione.');
  $('import-dialog').showModal();
}

async function readImportFile() {
  pendingImport = null;
  $('import-submit').disabled = true;
  const [file] = $('import-file').files;
  if (!file) {
    showImportSummary('Scegli un file esportato da questa estensione.');
    return;
  }
  try {
    const backup = parseBackup(await file.text());
    await loadItems();
    const total = AREAS.reduce((sum, area) => sum + backup.items[area].length, 0);
    const existing = AREAS.reduce((sum, area) => {
      const { id } = state.stores[area];
      const present = new Set(state.items[area].map(id));
      return sum + backup.items[area].filter((item) => present.has(id(item))).length;
    }, 0);
    const { origin } = new URL(state.tab.url);
    const lines = [
      AREAS.map((area) => `${backup.items[area].length} ${AREA_LABELS[area]}`).join(', ') + '.',
      `Già presenti: ${existing}.`,
    ];
    if (backup.origin !== origin) {
      lines.push(`Attenzione: il file proviene da ${backup.origin}. Il sito attuale è ${origin}.`);
    }
    showImportSummary(lines.join('\n'));
    pendingImport = backup;
    $('import-submit').disabled = total === 0;
  } catch (error) {
    showImportSummary(error.message, true);
  }
}

async function importBackup() {
  const backup = pendingImport;
  const overwrite = $('import-overwrite').checked;
  const total = { saved: 0, skipped: 0, failures: [] };
  for (const area of AREAS) {
    const items = backup.items[area];
    if (!items.length) continue;
    try {
      const { saved, skipped, failures } = await state.stores[area].importItems(items, overwrite);
      total.saved += saved;
      total.skipped += skipped;
      total.failures.push(...failures.map(({ name, reason }) => `${AREA_LABELS[area]} "${name}": ${reason}`));
    } catch (error) {
      total.failures.push(`${AREA_LABELS[area]}: ${error.message}`);
    }
  }
  await loadItems();
  showList();

  const lines = [`Importate: ${total.saved}. Ignorate perché già presenti: ${total.skipped}. Errori: ${total.failures.length}.`];
  lines.push(...total.failures.slice(0, MAX_SHOWN_FAILURES));
  if (total.failures.length > MAX_SHOWN_FAILURES) {
    lines.push(`Altri errori: ${total.failures.length - MAX_SHOWN_FAILURES}.`);
  }
  showMessage(lines.join('\n'), total.failures.length > 0);
}

/* ---------- Eventi ---------- */

for (const button of document.querySelectorAll('nav button')) {
  button.addEventListener('click', () => {
    state.area = button.dataset.area;
    showList();
  });
}
$('filter').addEventListener('input', renderList);
$('refresh').addEventListener('click', refresh);
$('create').addEventListener('click', () => showEditor(null));
$('remove-all').addEventListener('click', () => {
  const items = visibleItems();
  removeItems(items, `Eliminare ${countLabel(items.length)} da ${state.area}? L'operazione non è reversibile.`);
});
$('editor').addEventListener('submit', submitEditor);
$('cancel').addEventListener('click', showList);
$('remove').addEventListener('click', () =>
  removeItems([state.original], `Eliminare "${displayName(state.original)}"?`),
);
$('session').addEventListener('change', () => {
  $('expires').disabled = $('session').checked;
});
async function openInTab(suffix = '') {
  const { id, index } = state.tab;
  await chrome.tabs.create({ url: `popup.html?tabId=${id}${suffix}`, index: index + 1 });
  window.close();
}

$('detach').addEventListener('click', () => openInTab());
$('export').addEventListener('click', exportBackup);
$('import').addEventListener('click', () => {
  // Il selettore di file toglie il focus al popup e Chrome può chiuderlo: l'importazione usa la scheda.
  if (requestedTabId) openImportDialog();
  else openInTab('&import=1');
});
$('import-file').addEventListener('change', readImportFile);
$('import-cancel').addEventListener('click', () => $('import-dialog').close());
$('import-form').addEventListener('submit', importBackup);

if (requestedTabId) {
  document.body.classList.add('detached');
  $('detach').hidden = true;
}
await refresh();
if (query.has('import') && !$('import').disabled) openImportDialog();
