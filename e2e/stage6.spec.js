import { expect, test } from '@playwright/test';

// Stage 6 (self-audit fixes): the typed request and unsent client answers survive a refresh, and
// both modals behave like dialogs from the keyboard (focus in, Tab trapped, Escape, focus back).

const ONLINE = {
  status: 'ok',
  version: '1.0.0',
  database: { available: true },
  questionnaires: { available: true },
  ai: { configured: true, available: true, provider: 'gemini' },
};
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });
const draftSaved = (page) => page.evaluate(() => sessionStorage.getItem('briefready.requestDraft.v1'));
const inDialog = (page) => page.evaluate(() => Boolean(document.activeElement?.closest('[role="dialog"]')));

test.describe('Stage 6 fixes', () => {
  test('a typed request survives a refresh; Clear removes it', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    const box = page.getByLabel('Client project request text');
    const typed = 'We need a 5-page website for our bakery with online ordering. Budget $3000.';
    await box.fill(typed);
    await expect(page.getByText('5-page', { exact: true }).first()).toBeVisible(); // hyphenated count found
    await expect.poll(() => draftSaved(page)).toBe(typed);
    await page.reload();
    await expect(box).toHaveValue(typed);
    // Kept in sessionStorage only: nothing in localStorage holds it.
    expect(await page.evaluate(() => JSON.stringify(localStorage))).not.toContain('bakery');
    await page.getByRole('button', { name: 'Clear', exact: true }).first().click();
    await expect.poll(() => draftSaved(page)).toBeNull();
    await page.reload();
    await expect(box).toHaveValue('');
  });

  test('"Start fresh" on the error screen removes a request draft that breaks the page (no crash loop)', async ({ page }) => {
    await page.addInitScript(() => {
      if (sessionStorage.getItem('br-fault') !== '1') return;
      const original = Number.prototype.toLocaleString;
      Number.prototype.toLocaleString = function patched(...args) {
        if (Number(this) > 0) throw new Error('injected render fault');
        return original.apply(this, args);
      };
    });
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    await page.getByLabel('Client project request text').fill('We need a website.'); // saved as a draft
    await expect.poll(() => draftSaved(page)).toBe('We need a website.');
    // Later the same draft breaks the page (for example after an update): every reload restores it and fails.
    await page.evaluate(() => sessionStorage.setItem('br-fault', '1'));
    await page.reload();
    await expect(page.getByTestId('error-boundary')).toBeVisible();
    await page.reload();
    await expect(page.getByTestId('error-boundary')).toBeVisible();
    await page.getByRole('button', { name: 'Still broken? Start fresh' }).click();
    await page.getByRole('button', { name: 'Yes, delete and reload' }).click();
    await expect(page.getByRole('heading', { name: '1. Paste the request' })).toBeVisible(); // fault still set: no draft, no crash
    await expect(page.getByLabel('Client project request text')).toHaveValue('');
  });

  test('a new tab does not get another tab\'s request', async ({ page, context }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    await page.getByLabel('Client project request text').fill('We need a website for our gym.');
    const other = await context.newPage();
    await other.route('**/api/**', (route) => route.abort());
    await other.goto('/');
    await expect(other.getByLabel('Client project request text')).toHaveValue('');
  });

  test('Save brief and AI consent dialogs: focus moves in, Tab stays in, Escape closes, focus returns', async ({ page }) => {
    await page.route('**/api/health', (route) => route.fulfill(json(ONLINE)));
    await page.goto('/');
    await expect(page.getByTestId('backend-status-pill')).toContainText('Online');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();

    const save = page.getByTestId('save-brief-btn');
    await save.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    expect(await inDialog(page)).toBe(true);
    for (let i = 0; i < 7; i += 1) {
      await page.keyboard.press('Tab');
      expect(await inDialog(page)).toBe(true);
    }
    await page.keyboard.press('Shift+Tab');
    expect(await inDialog(page)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(save).toBeFocused();

    const ai = page.getByTestId('ai-assist-toggle');
    await ai.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Keep AI OFF' })).toBeFocused(); // the safe choice first
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(ai).toBeFocused();
    await expect(ai).toContainText('OFF'); // Escape means "no"
  });

  test('unsent client answers survive a refresh and are dropped once sent', async ({ page }) => {
    const token = 'A'.repeat(43);
    let posted = null;
    await page.route(`**/api/q/${token}`, (route) =>
      route.fulfill(json({
        title: 'A few questions about your project',
        note: '',
        questions: [{ id: 'q1', text: 'Who hosts the site?' }, { id: 'q2', text: 'How many revisions?' }],
        expiresAt: new Date(Date.now() + 7 * 86400000).toISOString(),
        retentionDays: 30,
      }))
    );
    await page.route(`**/api/q/${token}/answers`, (route) => {
      posted = route.request().postDataJSON();
      return route.fulfill(json({ ok: true }, 201));
    });
    await page.goto(`/q/${token}`);
    const first = page.getByLabel(/Who hosts the site/);
    await first.fill('We host on Shopify.');
    await page.getByRole('checkbox').nth(1).check(); // skip question 2
    await expect.poll(() => page.evaluate(() => Object.keys(sessionStorage).some((k) => k.startsWith('briefready.qnDraft.v1:') && sessionStorage.getItem(k).includes('"q2":true')))).toBe(true);
    await page.reload();
    await expect(first).toHaveValue('We host on Shopify.');
    await expect(page.getByRole('checkbox').nth(1)).toBeChecked();
    await expect(page.getByTestId('questionnaire-privacy')).toContainText('stay only in this browser tab');
    await page.getByRole('button', { name: /Send 1 answer/ }).click();
    await expect(page.getByTestId('questionnaire-state-thanks')).toBeVisible();
    expect(posted.answers).toEqual([{ id: 'q1', answer: 'We host on Shopify.' }, { id: 'q2', answer: '' }]);
    expect(await page.evaluate(() => Object.keys(sessionStorage).filter((k) => k.startsWith('briefready.qnDraft')))).toEqual([]);
  });
});
