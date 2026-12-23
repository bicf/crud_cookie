/**
 * Eseguita nella pagina: deve essere autonoma, senza riferimenti esterni.
 * Restituisce gli errori come dati, perché executeScript non propaga le eccezioni.
 */
function runInPage(area, origin, operation, payload) {
  try {
    if (location.origin !== origin) {
      return { error: 'La scheda ha cambiato sito. Aggiorna l\'elenco.' };
    }
    const storage = window[area];

    if (operation === 'list') {
      const items = [];
      for (let i = 0; i < storage.length; i++) {
        const name = storage.key(i);
        items.push({ name, value: storage.getItem(name) });
      }
      return { items };
    }
    if (operation === 'save') {
      const { oldName, name, value } = payload;
      if (name !== oldName && storage.getItem(name) !== null) {
        return { error: 'Esiste già una voce con questa chiave.' };
      }
      storage.setItem(name, value);
      if (oldName !== null && oldName !== name) storage.removeItem(oldName);
      return {};
    }
    if (operation === 'remove') {
      for (const name of payload) storage.removeItem(name);
      return {};
    }
    return { error: `Operazione sconosciuta: ${operation}` };
  } catch (error) {
    return {
      error: error.name === 'QuotaExceededError' ? 'Spazio esaurito per questo storage.' : error.message,
    };
  }
}

/** @param {'localStorage' | 'sessionStorage'} area */
export function createWebStorage(tab, area) {
  const { origin } = new URL(tab.url);

  async function run(operation, payload = null) {
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: runInPage,
      args: [area, origin, operation, payload],
    });
    if (!injection?.result) throw new Error('La pagina non ha risposto.');
    if (injection.result.error) throw new Error(injection.result.error);
    return injection.result;
  }

  return {
    list: async () => (await run('list')).items,
    save: (original, { name, value }) => run('save', { oldName: original?.name ?? null, name, value }),
    remove: (items) => run('remove', items.map((item) => item.name)),
    id: (item) => item.name,
  };
}
