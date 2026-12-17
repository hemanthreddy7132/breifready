import { expect, test } from '@playwright/test';

// Stage 6: no click is lost to the 250 ms save debounce. Each test reloads IMMEDIATELY after the
// action (no wait), so only the pagehide / visibilitychange flush can have saved it.

const replySection = (page) => page.locator('section[aria-labelledby="client-reply-heading"]');
const historySection = (page) => page.locator('section[aria-labelledby="version-history-heading"]');

test.describe('Saves flushed when the page is left', () => {
  test.beforeEach(async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
  });

  test('accepting an answer, then refreshing at once, keeps the choice', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    const sec = replySection(page);
    await sec.getByRole('button', { name: 'Use sample client reply' }).click();
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    await page.reload();
    await expect(replySection(page).getByText(/^3 accepted ·/)).toBeVisible();
  });

  test('a single Accept, then refreshing at once, keeps it', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    const sec = replySection(page);
    await sec.getByRole('button', { name: 'Use sample client reply' }).click();
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    await page.waitForTimeout(600); // this part is saved normally
    await sec.getByTestId('proposal-update').first().getByRole('button', { name: 'Reject', exact: true }).click();
    await page.reload();
    await expect(replySection(page).getByText(/^2 accepted ·/)).toBeVisible();
  });

  test('applying a version, then refreshing at once, keeps the version', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    const sec = replySection(page);
    await sec.getByRole('button', { name: 'Use sample client reply' }).click();
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    await sec.getByRole('button', { name: /create version 2/ }).click();
    await page.reload();
    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');
    await expect(historySection(page).getByRole('list', { name: 'Versions' }).getByRole('listitem')).toHaveCount(2);
  });

  test('hiding the tab writes the pending save synchronously, before any timer runs', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    const sec = replySection(page);
    await sec.getByRole('button', { name: 'Use sample client reply' }).click();
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    // In the same task as the event: no debounce or IndexedDB callback can have run yet.
    const flushed = await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
      document.dispatchEvent(new Event('visibilitychange'));
      const raw = localStorage.getItem('briefready.replyLoop.v1.flush');
      return raw ? Object.values(JSON.parse(raw).draft.decisions).filter((d) => d === 'accept').length : -1;
    });
    expect(flushed).toBe(3);
    // Once a later save finishes, the flushed copy is removed again.
    await expect.poll(() => page.evaluate(() => localStorage.getItem('briefready.replyLoop.v1.flush'))).toBeNull();
  });

  test('after "Delete all local data", leaving the page does not save the request again', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    const sec = replySection(page);
    await sec.getByRole('button', { name: 'Use sample client reply' }).click();
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    const hist = historySection(page);
    await hist.getByRole('button', { name: 'Delete all local data' }).click();
    await hist.getByRole('button', { name: 'Yes, delete everything' }).click();
    await expect(hist.getByText('No versions yet.')).toBeVisible();
    await page.reload();
    await expect(page.getByLabel('Client project request text')).toHaveValue('');
    await expect(page.getByTestId('active-version-banner')).toHaveCount(0);
    // Editing the request afterwards keeps it again.
    await page.getByLabel('Client project request text').fill('We need a website.');
    await page.reload();
    await expect(page.getByLabel('Client project request text')).toHaveValue('We need a website.');
  });

  test('a typed request survives an immediate refresh', async ({ page }) => {
    await page.goto('/');
    const box = page.getByLabel('Client project request text');
    await box.fill('We need a website for our bakery.');
    await page.reload();
    await expect(box).toHaveValue('We need a website for our bakery.');
  });

  test('a client answer survives an immediate refresh', async ({ page }) => {
    const token = 'B'.repeat(43);
    await page.unroute('**/api/**');
    await page.route(`**/api/q/${token}`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          title: 'A few questions about your project',
          note: '',
          questions: [{ id: 'q1', text: 'Who hosts the site?' }],
          expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
          retentionDays: 30,
        }),
      })
    );
    await page.goto(`/q/${token}`);
    const field = page.getByLabel(/Who hosts the site/);
    await field.fill('We host on Shopify.');
    await page.reload();
    await expect(field).toHaveValue('We host on Shopify.');
  });
});
