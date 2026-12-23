import { test as base, chromium, expect } from '@playwright/test';
import { fileURLToPath } from 'node:url';

const EXTENSION_PATH = fileURLToPath(new URL('..', import.meta.url));

export const HTTPS_SITE = 'https://app.example.test:8443';
export const HTTP_SITE = 'http://app.example.test:8081';

const SEED_COOKIES = [
  'dup=host; Path=/; Secure',
  'dup=parent; Domain=example.test; Path=/; Secure',
  'dup=deep; Path=/deep; Secure',
  'sid=secret; Path=/; Secure; HttpOnly; Max-Age=86400',
];
// route.fulfill() perde l'attributo Partitioned: questo cookie nasce da document.cookie.
const PARTITIONED_COOKIE = 'part=chips; Path=/; Secure; SameSite=None; Partitioned';

/** Comandi sull'interfaccia dell'estensione, aperta come scheda per una pagina del sito. */
class Panel {
  constructor(page, extensionId) {
    this.page = page;
    this.baseUrl = `chrome-extension://${extensionId}/popup.html`;
    this.message = page.locator('#message');
    this.items = page.locator('#items li');
  }

  tabId(url) {
    return this.page.evaluate(
      async (prefix) => (await chrome.tabs.query({})).find((tab) => tab.url?.startsWith(prefix)).id,
      url,
    );
  }

  async open(url) {
    await this.page.goto(this.baseUrl);
    await this.page.goto(`${this.baseUrl}?tabId=${await this.tabId(url)}`);
    await expect(this.page.locator('#list-view')).toBeVisible();
  }

  area(name) {
    return this.page.locator(`nav [data-area="${name}"]`).click();
  }

  row(text) {
    return this.items.filter({ hasText: text });
  }

  async create(fields) {
    await this.page.click('#create');
    await this.submit(fields);
  }

  async edit(row, fields) {
    await row.locator('.open').click();
    await this.submit(fields);
  }

  /** Compila i campi per id: un booleano per le checkbox, un testo per gli altri. */
  async submit(fields) {
    for (const [id, value] of Object.entries(fields)) {
      const field = this.page.locator(`#${id}`);
      if (typeof value === 'boolean') await field.setChecked(value);
      else if (id === 'same-site') await field.selectOption(value);
      else await field.fill(value);
    }
    await this.page.click('#editor [type="submit"]');
  }

  async confirm() {
    await this.page.click('#confirm [value="ok"]');
    await expect(this.message).toContainText(/eliminat|Eliminazione/);
  }

  async remove(row) {
    await row.locator('.danger').click();
    await this.confirm();
  }

  async expectSaved() {
    await expect(this.message).toContainText('salvato');
    await expect(this.page.locator('#editor')).toBeHidden();
  }

  async expectError(text) {
    await expect(this.message).toHaveClass('error');
    await expect(this.message).toContainText(text);
  }

  /** Tutti i cookie del browser, letti senza passare dal codice dell'estensione. */
  async cookies(name) {
    const all = await this.page.evaluate(() => chrome.cookies.getAll({ partitionKey: {} }));
    return name === undefined ? all : all.filter((cookie) => cookie.name === name);
  }

  async exportJson() {
    const download = this.page.waitForEvent('download');
    await this.page.click('#export');
    const file = await download;
    const chunks = [];
    for await (const chunk of await file.createReadStream()) chunks.push(chunk);
    return { name: file.suggestedFilename(), text: Buffer.concat(chunks).toString('utf8') };
  }

  async chooseImport(text) {
    await this.page.click('#import');
    await this.page.setInputFiles('#import-file', {
      name: 'backup.json',
      mimeType: 'application/json',
      buffer: Buffer.from(text),
    });
  }

  async runImport({ overwrite = false } = {}) {
    await this.page.locator('#import-overwrite').setChecked(overwrite);
    await this.page.click('#import-submit');
    await expect(this.message).toContainText('Importate:');
  }
}

export const test = base.extend({
  context: async ({}, use, testInfo) => {
    const context = await chromium.launchPersistentContext(testInfo.outputPath('profile'), {
      channel: 'chromium', // la modalità headless completa: carica le estensioni
      viewport: null,
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
        '--window-size=1400,900',
        '--screen-info={1600x1000}',
      ],
    });
    await context.route(/^https?:\/\/app\.example\.test/, (route) =>
      route.fulfill({
        contentType: 'text/html',
        headers: route.request().url().endsWith('/seed') ? { 'Set-Cookie': SEED_COOKIES.join('\n') } : {},
        body: '<!doctype html><title>Sito di test</title>',
      }),
    );
    await use(context);
    await context.close();
  },

  extensionId: async ({ context }, use) => {
    const page = await context.newPage();
    await page.goto('chrome://extensions');
    const id = await page.locator('extensions-item').getAttribute('id');
    await page.close();
    await use(id);
  },

  /** Pagina del sito, con cinque cookie e lo storage vuoto. */
  site: async ({ context }, use) => {
    const page = await context.newPage();
    await page.goto(`${HTTPS_SITE}/seed`);
    await page.evaluate((cookie) => { document.cookie = cookie; }, PARTITIONED_COOKIE);
    await use(page);
  },

  panel: async ({ context, extensionId, site }, use) => {
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', (error) => errors.push(error.message));
    const panel = new Panel(page, extensionId);
    await panel.open(new URL(site.url()).origin);
    await use(panel);
    expect(errors).toEqual([]);
  },
});

export { expect };
