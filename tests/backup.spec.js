import { test, expect, HTTPS_SITE, HTTP_SITE } from './fixtures.js';

const seedStorage = (site) =>
  site.evaluate(() => {
    localStorage.setItem('tema', 'scuro');
    localStorage.setItem('righe', 'a\r\nb');
    localStorage.setItem('__proto__', 'x');
    sessionStorage.setItem('passo', '1 è 😀');
  });

const readStorage = (site) =>
  site.evaluate(() => {
    const read = (s) => Object.keys(s).sort().map((key) => [key, s.getItem(key)]);
    return { local: read(localStorage), session: read(sessionStorage) };
  });

const byIdentity = (a, b) => (a.name + a.domain + a.path).localeCompare(b.name + b.domain + b.path);

const backup = (data) =>
  JSON.stringify({ format: 'crud-cookie-storage', version: 1, origin: HTTPS_SITE, ...data });

test('esporta, elimina e importa: i dati tornano identici', async ({ panel, site }) => {
  await seedStorage(site);
  const cookies = (await panel.cookies()).sort(byIdentity);
  const storage = await readStorage(site);
  expect(cookies).toHaveLength(5);

  const file = await panel.exportJson();
  expect(file.name).toMatch(/^storage_app\.example\.test_\d{4}-\d\d-\d\d\.json$/);
  await expect(panel.message).toContainText('valori in chiaro');

  await panel.page.click('#remove-all');
  await panel.confirm();
  await site.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
  expect(await panel.cookies()).toEqual([]);

  await panel.chooseImport(file.text);
  await expect(panel.page.locator('#import-summary')).toContainText('5 cookie, 3 local storage, 1 session storage.');
  await panel.runImport();
  await expect(panel.message).toHaveText('Importate: 9. Ignorate perché già presenti: 0. Errori: 0.');
  expect((await panel.cookies()).sort(byIdentity)).toEqual(cookies);
  expect(await readStorage(site)).toEqual(storage);
});

for (const overwrite of [false, true]) {
  test(`le voci esistenti ${overwrite ? 'sono sovrascritte su richiesta' : 'non sono sovrascritte'}`, async ({ panel, site }) => {
    await seedStorage(site);
    const file = await panel.exportJson();
    const changed = file.text.replace('"secret"', '"importato"').replace('"scuro"', '"chiaro"');

    await panel.chooseImport(changed);
    await expect(panel.page.locator('#import-summary')).toContainText('Già presenti: 9.');
    await panel.runImport({ overwrite });

    await expect(panel.message).toContainText(overwrite ? 'Importate: 9.' : 'già presenti: 9.');
    expect(await panel.cookies('sid')).toMatchObject([{ value: overwrite ? 'importato' : 'secret' }]);
    expect(await site.evaluate(() => localStorage.getItem('tema'))).toBe(overwrite ? 'chiaro' : 'scuro');
  });
}

test('un cookie rifiutato non ferma gli altri e compare tra gli errori', async ({ panel, site }) => {
  const cookie = { value: '1', path: '/', hostOnly: true, secure: true, httpOnly: false, sameSite: 'lax' };
  await panel.chooseImport(backup({
    cookies: [
      { ...cookie, name: 'estraneo', domain: 'altro.test' },
      { ...cookie, name: 'scaduto', domain: 'app.example.test', expirationDate: 1 },
      { ...cookie, name: 'valido', domain: 'app.example.test' },
    ],
    localStorage: [{ name: 'k', value: 'v' }],
  }));
  await panel.runImport();
  await panel.expectError('Importate: 2. Ignorate perché già presenti: 0. Errori: 2.');
  await panel.expectError('cookie "estraneo"');
  await panel.expectError('cookie "scaduto"');
  expect(await panel.cookies('valido')).toHaveLength(1);
  expect(await site.evaluate(() => localStorage.getItem('k'))).toBe('v');
});

test('segnala un file di un altro sito', async ({ panel }) => {
  await panel.chooseImport(backup({ origin: 'https://altro.test', localStorage: [{ name: 'k', value: 'v' }] }));
  await expect(panel.page.locator('#import-summary')).toContainText('il file proviene da https://altro.test');
});

for (const [title, text, error] of [
  ['testo non JSON', 'ciao', 'non è un JSON valido'],
  ['JSON estraneo', '{"a":1}', 'non è un\'esportazione'],
  ['JSON null', 'null', 'non è un\'esportazione'],
  ['versione futura', JSON.stringify({ format: 'crud-cookie-storage', version: 2 }), 'Versione del file non supportata: 2'],
  ['elenco errato', backup({ localStorage: {} }), '"localStorage" non è un elenco'],
  ['voce errata', backup({ localStorage: [{ name: 'k', value: 'v' }, { name: 'n', value: 3 }] }), 'Voce 2 di localStorage non valida'],
  ['cookie incompleto', backup({ cookies: [{ name: 'a', value: 'b' }] }), 'Voce 1 di cookies non valida'],
]) {
  test(`rifiuta il file prima di scrivere: ${title}`, async ({ panel }) => {
    await panel.chooseImport(text);
    await expect(panel.page.locator('#import-summary')).toContainText(error);
    await expect(panel.page.locator('#import-submit')).toBeDisabled();
  });
}

test('non esporta un file parziale se la scheda ha cambiato sito', async ({ panel, site }) => {
  await site.goto(HTTP_SITE);
  await panel.page.click('#export');
  await panel.expectError('Esportazione annullata');
});
