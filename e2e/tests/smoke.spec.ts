import { expect, test } from '@playwright/test';
import { SYNC_HTTP_URL } from '../env.ts';

// M0 smoke tests. M3 adds the multi-context offline convergence suite
// (tests/convergence.spec.ts) described in docs/PLAN.md.

test('app shell renders and the skip link is the first tab stop', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1, name: 'knitpad' })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
});

test('production build links a web app manifest', async ({ page, request }) => {
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  expect(href).toBeTruthy();
  const manifest = await request.get(href ?? '');
  expect(manifest.ok()).toBe(true);
  expect(await manifest.json()).toMatchObject({ name: 'knitpad', display: 'standalone' });
});

test('sync server reports healthy', async ({ request }) => {
  const response = await request.get(`${SYNC_HTTP_URL}/health`);
  expect(response.status()).toBe(200);
  expect(await response.json()).toMatchObject({ status: 'ok', service: 'knitpad-sync' });
});
