/** Identità di un cookie: due cookie con lo stesso nome ma dominio o path diverso sono distinti. */
export function cookieId(cookie) {
  const partition = cookie.partitionKey;
  return JSON.stringify([
    cookie.name,
    cookie.domain,
    cookie.path,
    partition?.topLevelSite ?? '',
    Boolean(partition?.hasCrossSiteAncestor),
  ]);
}

const bareDomain = (domain) => domain.replace(/^\./, '');

const hostMatches = (host, domain) => host === domain || host.endsWith(`.${domain}`);

/** Vero se il cookie riguarda l'host della pagina, con qualsiasi path. */
export function appliesToHost(cookie, host) {
  const domain = bareDomain(cookie.domain);
  if (cookie.hostOnly ? host !== domain : !hostMatches(host, domain)) return false;

  const partition = cookie.partitionKey;
  if (!partition?.topLevelSite) return true;
  return !partition.hasCrossSiteAncestor && hostMatches(host, new URL(partition.topLevelSite).hostname);
}

/** Valida i dati del form e li porta nel formato di chrome.cookies.Cookie. */
export function normalizeDraft(draft, host) {
  let domain;
  try {
    domain = new URL(`http://${bareDomain(draft.domain.trim())}`).hostname;
  } catch {
    throw new Error('Il dominio non è valido.');
  }
  const cookie = { ...draft, domain: draft.hostOnly ? domain : `.${domain}` };

  if (!appliesToHost(cookie, host)) {
    throw new Error(
      draft.hostOnly
        ? `Un cookie "solo questo host" deve avere il dominio ${host}.`
        : `Il dominio deve essere ${host} o un suo dominio padre.`,
    );
  }
  if (!cookie.path.startsWith('/')) throw new Error('Il path deve iniziare con "/".');
  if (cookie.sameSite === 'no_restriction' && !cookie.secure) {
    throw new Error('SameSite=None richiede l\'attributo Secure.');
  }
  if (cookie.expirationDate !== undefined && !(cookie.expirationDate > Date.now() / 1000)) {
    throw new Error('La scadenza deve essere una data futura.');
  }
  return cookie;
}

export function toSetDetails(cookie, pageUrl, storeId) {
  // Un cookie Secure richiede un URL https. Negli altri casi si usa lo schema della pagina,
  // perché Chrome può legare il cookie allo schema e alla porta di origine.
  const protocol = cookie.secure ? 'https:' : pageUrl.protocol;
  const port = protocol === pageUrl.protocol && pageUrl.port ? `:${pageUrl.port}` : '';

  const details = {
    url: `${protocol}//${bareDomain(cookie.domain)}${port}/`,
    name: cookie.name,
    value: cookie.value,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    storeId,
  };
  // Senza "domain" Chrome crea un cookie host-only.
  if (!cookie.hostOnly) details.domain = cookie.domain;
  if (cookie.expirationDate !== undefined) details.expirationDate = cookie.expirationDate;
  if (cookie.partitionKey) details.partitionKey = cookie.partitionKey;
  return details;
}

export async function createCookieStore(tab) {
  const pageUrl = new URL(tab.url);
  const stores = await chrome.cookies.getAllCookieStores();
  const storeId = stores.find((store) => store.tabIds.includes(tab.id))?.id;

  async function list() {
    const all = await chrome.cookies.getAll({ storeId, partitionKey: {} });
    return all.filter((cookie) => appliesToHost(cookie, pageUrl.hostname));
  }

  async function remove(cookies) {
    // chrome.cookies.remove() elimina ogni cookie con lo stesso nome valido per l'URL, anche con
    // un altro dominio o path. Una scadenza nel passato elimina solo il cookie esatto.
    await Promise.all(
      cookies.map((cookie) =>
        chrome.cookies.set(toSetDetails({ ...cookie, value: '', expirationDate: 1 }, pageUrl, storeId)),
      ),
    );
    const targets = new Set(cookies.map(cookieId));
    const left = (await list()).filter((cookie) => targets.has(cookieId(cookie)));
    if (left.length) {
      throw new Error(`Chrome non ha eliminato: ${left.map((cookie) => cookie.name).join(', ')}.`);
    }
  }

  async function save(original, draft) {
    const cookie = normalizeDraft(draft, pageUrl.hostname);
    const id = cookieId(cookie);
    const moved = !original || cookieId(original) !== id;

    if (moved && (await list()).some((existing) => cookieId(existing) === id)) {
      throw new Error('Esiste già un cookie con lo stesso nome, dominio e path.');
    }
    await chrome.cookies.set(toSetDetails(cookie, pageUrl, storeId));
    // Il risultato di set() non basta: è null anche per un cookie scritto, se il path non copre l'URL.
    if (!(await list()).some((existing) => cookieId(existing) === id)) {
      throw new Error('Chrome ha rifiutato il cookie.');
    }
    // Il vecchio cookie si elimina solo dopo la scrittura del nuovo: un errore non perde dati.
    if (original && moved) await remove([original]);
  }

  /** Importa più cookie. Un errore su un cookie non ferma gli altri. */
  async function importItems(cookies, overwrite) {
    const result = { saved: 0, skipped: 0, failures: [] };
    const existing = new Set((await list()).map(cookieId));
    const written = new Map();

    for (const draft of cookies) {
      try {
        const cookie = normalizeDraft(draft, pageUrl.hostname);
        const id = cookieId(cookie);
        if (existing.has(id) && !overwrite) {
          result.skipped++;
          continue;
        }
        await chrome.cookies.set(toSetDetails(cookie, pageUrl, storeId));
        written.set(id, cookie.name);
      } catch (error) {
        result.failures.push({ name: draft.name, reason: error.message });
      }
    }

    const present = new Set((await list()).map(cookieId));
    for (const [id, name] of written) {
      if (present.has(id)) result.saved++;
      else result.failures.push({ name, reason: 'Chrome ha rifiutato il cookie.' });
    }
    return result;
  }

  return { list, save, remove, importItems, id: cookieId };
}
