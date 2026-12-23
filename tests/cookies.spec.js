import { test, expect, HTTP_SITE } from './fixtures.js';

test('elenca i cookie dell\'host e del dominio padre, con ogni path', async ({ panel }) => {
  await expect(panel.items).toHaveCount(5);
  await expect(panel.row('secret')).toContainText('HttpOnly');
  await expect(panel.row('chips')).toContainText('Partitioned');
  await expect(panel.row('parent')).toContainText('.example.test/');
  expect(await panel.cookies('part')).toMatchObject([{ partitionKey: { topLevelSite: 'https://example.test' } }]);
});

test('crea un cookie con i valori predefiniti', async ({ panel }) => {
  await panel.create({ name: 'nuovo', value: 'v=1' });
  await panel.expectSaved();
  expect(await panel.cookies('nuovo')).toMatchObject([
    { value: 'v=1', domain: 'app.example.test', path: '/', hostOnly: true, session: true, secure: true, sameSite: 'lax' },
  ]);
});

test('non crea un cookie che esiste già', async ({ panel }) => {
  await panel.create({ name: 'sid', value: 'altro' });
  await panel.expectError('Esiste già');
  expect(await panel.cookies('sid')).toMatchObject([{ value: 'secret' }]);
});

for (const [name, text] of [['sid', 'secret'], ['part', 'chips']]) {
  test(`la modifica del valore di "${name}" conserva gli altri attributi`, async ({ panel }) => {
    const [before] = await panel.cookies(name);
    await panel.edit(panel.row(text), { value: 'cambiato' });
    await panel.expectSaved();
    expect(await panel.cookies(name)).toEqual([{ ...before, value: 'cambiato' }]);
  });
}

test('la rinomina con un nuovo path elimina il vecchio cookie', async ({ panel }) => {
  await panel.edit(panel.row('secret'), { name: 'sid2', path: '/x', session: true });
  await panel.expectSaved();
  expect(await panel.cookies('sid')).toEqual([]);
  expect(await panel.cookies('sid2')).toMatchObject([{ value: 'secret', path: '/x', session: true, httpOnly: true }]);
});

for (const text of ['deep', 'host', 'parent']) {
  test(`elimina solo il cookie "dup=${text}" tra gli omonimi`, async ({ panel }) => {
    await panel.remove(panel.row(text));
    const left = (await panel.cookies('dup')).map((cookie) => cookie.value).sort();
    expect(left).toEqual(['deep', 'host', 'parent'].filter((value) => value !== text));
  });
}

test('elimina un cookie partizionato', async ({ panel }) => {
  await panel.remove(panel.row('chips'));
  expect(await panel.cookies('part')).toEqual([]);
});

for (const [title, fields, error] of [
  ['dominio estraneo', { domain: 'altro.test', 'host-only': false }, 'Il dominio deve essere'],
  ['path senza "/"', { path: 'x' }, 'Il path deve iniziare'],
  ['SameSite=None senza Secure', { 'same-site': 'no_restriction', secure: false }, 'richiede l\'attributo Secure'],
  ['scadenza passata', { session: false, expires: '2020-01-01T00:00:00' }, 'data futura'],
  ['scadenza vuota', { session: false, expires: '' }, 'data futura'],
  ['valore con ";"', { value: 'a;b' }, 'Failed to parse or set cookie'],
  ['nome vuoto', { name: '' }, 'Il nome è obbligatorio'],
]) {
  test(`rifiuta un cookie non valido: ${title}`, async ({ panel }) => {
    await panel.create({ name: 'errato', ...fields });
    await panel.expectError(error);
    expect(await panel.cookies('errato')).toEqual([]);
  });
}

test('su una pagina http crea un cookie visibile alla pagina ed elimina anche i cookie Secure', async ({ panel, site }) => {
  await site.goto(HTTP_SITE);
  await panel.open(HTTP_SITE);
  await panel.create({ name: 'plain', value: '1' });
  await panel.expectSaved();
  expect(await site.evaluate(() => document.cookie)).toContain('plain=1');

  await panel.page.click('#remove-all');
  await panel.confirm();
  expect(await panel.cookies()).toEqual([]);
});
