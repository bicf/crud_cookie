const FORMAT = 'crud-cookie-storage';
const VERSION = 1;
const SAME_SITE = ['unspecified', 'lax', 'strict', 'no_restriction'];

export const AREAS = ['cookies', 'localStorage', 'sessionStorage'];

const isObject = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);

function requireType(item, field, type) {
  if (typeof item[field] !== type) throw new Error(`"${field}" non è di tipo ${type}`);
}

/** Valida una voce di storage e ne copia solo i campi noti. */
function readEntry(item) {
  if (!isObject(item)) throw new Error('la voce non è un oggetto');
  requireType(item, 'name', 'string');
  requireType(item, 'value', 'string');
  return { name: item.name, value: item.value };
}

/** Valida un cookie e ne copia solo i campi noti (esclude per esempio storeId, che è locale). */
function readCookie(item) {
  const cookie = readEntry(item);
  for (const field of ['domain', 'path']) requireType(item, field, 'string');
  for (const field of ['hostOnly', 'secure', 'httpOnly']) requireType(item, field, 'boolean');
  if (!SAME_SITE.includes(item.sameSite)) throw new Error('"sameSite" non è valido');

  const { domain, path, hostOnly, secure, httpOnly, sameSite } = item;
  Object.assign(cookie, { domain, path, hostOnly, secure, httpOnly, sameSite });

  if (item.expirationDate !== undefined) {
    requireType(item, 'expirationDate', 'number');
    cookie.expirationDate = item.expirationDate;
  }
  if (item.partitionKey !== undefined) {
    if (!isObject(item.partitionKey)) throw new Error('"partitionKey" non è un oggetto');
    requireType(item.partitionKey, 'topLevelSite', 'string');
    cookie.partitionKey = { topLevelSite: item.partitionKey.topLevelSite };
    if (item.partitionKey.hasCrossSiteAncestor !== undefined) {
      requireType(item.partitionKey, 'hasCrossSiteAncestor', 'boolean');
      cookie.partitionKey.hasCrossSiteAncestor = item.partitionKey.hasCrossSiteAncestor;
    }
  }
  return cookie;
}

const readItem = (area, item) => (area === 'cookies' ? readCookie(item) : readEntry(item));

export function serializeBackup(origin, items) {
  const backup = { format: FORMAT, version: VERSION, origin, exportedAt: new Date().toISOString() };
  for (const area of AREAS) backup[area] = items[area].map((item) => readItem(area, item));
  return JSON.stringify(backup, null, 2);
}

/** Legge un file esportato. Un file non valido è rifiutato per intero, prima di ogni scrittura. */
export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Il file non è un JSON valido.');
  }
  if (data?.format !== FORMAT) throw new Error('Il file non è un\'esportazione di questa estensione.');
  if (data.version !== VERSION) throw new Error(`Versione del file non supportata: ${data.version}.`);

  const items = {};
  for (const area of AREAS) {
    const list = data[area] ?? [];
    if (!Array.isArray(list)) throw new Error(`"${area}" non è un elenco.`);
    items[area] = list.map((item, index) => {
      try {
        return readItem(area, item);
      } catch (error) {
        throw new Error(`Voce ${index + 1} di ${area} non valida: ${error.message}.`);
      }
    });
  }
  return { origin: String(data.origin ?? 'origine sconosciuta'), items };
}
