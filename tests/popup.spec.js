import { test, expect, HTTPS_SITE } from './fixtures.js';

/** Apre il popup reale sulla scheda del sito, preme un pulsante e descrive il popup. */
async function clickInPopup(panel, buttonId) {
  const tabId = await panel.tabId(HTTPS_SITE);
  return panel.page.evaluate(async ([id, button]) => {
    const waitFor = async (read) => {
      for (let i = 0; i < 100; i++) {
        const value = read();
        if (value) return value;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error('Tempo scaduto');
    };
    const getPopup = () => chrome.extension.getViews({ type: 'popup' })[0];

    await chrome.tabs.update(id, { active: true });
    await chrome.action.openPopup();
    const popup = await waitFor(() => {
      const view = getPopup();
      return view?.document.querySelector('#items li') && view;
    });
    const info = {
      site: popup.document.querySelector('#site').textContent,
      count: popup.document.querySelectorAll('#items li').length,
      overflow: popup.document.documentElement.scrollWidth > popup.innerWidth,
    };
    popup.document.getElementById(button).click();
    await waitFor(() => !getPopup());
    return info;
  }, [tabId, buttonId]);
}

test('il popup legge la scheda attiva e si apre in una scheda', async ({ context, panel }) => {
  const opened = context.waitForEvent('page');
  expect(await clickInPopup(panel, 'detach')).toEqual({ site: HTTPS_SITE, count: 5, overflow: false });
  const tab = await opened;
  await expect(tab.locator('#site')).toHaveText(HTTPS_SITE);
  await expect(tab.locator('#import-dialog')).toBeHidden();
});

test('"Importa" nel popup apre la scheda con la finestra di importazione', async ({ context, panel }) => {
  const opened = context.waitForEvent('page');
  await clickInPopup(panel, 'import');
  await expect((await opened).locator('#import-dialog')).toBeVisible();
});

test('segnala una pagina non supportata', async ({ panel }) => {
  await panel.page.goto(panel.baseUrl);
  await panel.expectError('Questa pagina non è supportata');
  await expect(panel.page.locator('#list-view')).toBeHidden();
  await expect(panel.page.locator('#export')).toBeDisabled();
});
