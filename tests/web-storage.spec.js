import { test, expect, HTTP_SITE } from './fixtures.js';

for (const area of ['localStorage', 'sessionStorage']) {
  test.describe(area, () => {
    const read = (site, key) => site.evaluate(([a, k]) => window[a].getItem(k), [area, key]);

    test.beforeEach(async ({ site, panel }) => {
      await site.evaluate((a) => {
        window[a].setItem('tema', 'scuro');
        window[a].setItem('righe', 'a\r\nb');
        window[a].setItem('__proto__', 'x');
        window[a].setItem('html', '<img src=x onerror=alert(1)>');
      }, area);
      await panel.page.click('#refresh');
      await panel.area(area);
      await expect(panel.items).toHaveCount(4);
    });

    test('mostra i valori come testo', async ({ panel }) => {
      await expect(panel.row('html')).toContainText('<img src=x');
      await expect(panel.items.locator('img')).toHaveCount(0);
    });

    test('crea, modifica ed elimina una voce', async ({ panel, site }) => {
      await panel.create({ name: 'k', value: '{"a":1}' });
      await panel.expectSaved();
      expect(await read(site, 'k')).toBe('{"a":1}');

      await panel.edit(panel.row('{"a":1}'), { value: 'due' });
      await panel.expectSaved();
      expect(await read(site, 'k')).toBe('due');

      await panel.remove(panel.row('due'));
      expect(await read(site, 'k')).toBeNull();
    });

    test('la rinomina conserva il valore, incluso CRLF', async ({ panel, site }) => {
      await panel.edit(panel.row('righe'), { name: 'righe2' });
      await panel.expectSaved();
      expect(await read(site, 'righe2')).toBe('a\r\nb');
      expect(await read(site, 'righe')).toBeNull();
    });

    test('la rinomina non sovrascrive una chiave esistente', async ({ panel, site }) => {
      await panel.edit(panel.row('tema'), { name: 'html' });
      await panel.expectError('Esiste già');
      expect(await read(site, 'tema')).toBe('scuro');
      expect(await read(site, 'html')).toContain('<img');
    });

    test('elimina solo le voci filtrate, dopo la conferma', async ({ panel, site }) => {
      await panel.page.fill('#filter', '__proto__');
      await panel.page.click('#remove-all');
      await panel.page.click('#confirm [value="cancel"]');
      expect(await read(site, '__proto__')).toBe('x');

      await panel.page.click('#remove-all');
      await panel.confirm();
      expect(await read(site, '__proto__')).toBeNull();
      expect(await read(site, 'tema')).toBe('scuro');
    });
  });
}

test('una scrittura oltre la quota conserva il valore precedente', async ({ panel, site }) => {
  await site.evaluate(() => localStorage.setItem('tema', 'scuro'));
  await panel.page.click('#refresh');
  await panel.area('localStorage');
  await panel.edit(panel.row('tema'), { value: 'x'.repeat(6_000_000) });
  await panel.expectError('Spazio esaurito');
  expect(await site.evaluate(() => localStorage.getItem('tema'))).toBe('scuro');
});

test('blocca la scrittura se la scheda ha cambiato sito', async ({ panel, site }) => {
  await panel.area('localStorage');
  await site.goto(HTTP_SITE);
  await panel.create({ name: 'z', value: '1' });
  await panel.expectError('ha cambiato sito');
  expect(await site.evaluate(() => localStorage.getItem('z'))).toBeNull();
});
