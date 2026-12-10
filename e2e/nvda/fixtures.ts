import { nvda as screenReader } from '@guidepup/guidepup';
import { navigateNVDAtoWebContent } from '@guidepup/playwright/lib/navigateNVDAtoWebContent.js';
import { test as base, type Page } from '@playwright/test';

type NVDA = typeof screenReader;

/**
 * NVDA for the whole run, started before the browser opens: started next to an open browser
 * window it took longer than Guidepup's 30 s limit on this machine (D67). `toPage` moves NVDA
 * into a page (focus, browse mode, top of the document) and clears what it has said so far.
 */
export const test = base.extend<{ toPage: (page: Page) => Promise<void> }, { nvda: NVDA }>({
  nvda: [
    // Playwright requires a destructuring pattern for a fixture's first argument, even when empty.
    // eslint-disable-next-line no-empty-pattern
    async ({}, use) => {
      await screenReader.start();
      try {
        await use(screenReader);
      } finally {
        await screenReader.stop().catch(() => undefined);
      }
    },
    { scope: 'worker', auto: true },
  ],
  toPage: async ({ nvda }, use) => {
    await use(async (page) => {
      await navigateNVDAtoWebContent({
        nvda,
        page,
        applicationName: 'Google Chrome For Testing',
        capture: 'initial',
      });
      await nvda.clearSpokenPhraseLog();
    });
  },
});
