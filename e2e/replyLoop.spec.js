import { expect, test } from '@playwright/test';

// Stage 2: client reply loop with version history. The preview server has no backend, so every
// test here also runs with the backend, database and AI off; /api is additionally blocked.

const replySection = (page) => page.locator('section[aria-labelledby="client-reply-heading"]');
const historySection = (page) => page.locator('section[aria-labelledby="version-history-heading"]');
const replyBox = (page) => page.locator('#client-reply-input');
const clipboard = (page) => page.evaluate(() => navigator.clipboard.readText());

async function startStoreSample(page) {
  await page.route('**/api/**', (route) => route.abort());
  await page.goto('/');
  await expect(page.getByTestId('backend-status-pill')).toContainText('Offline');
  // Two clicks: sample request, then sample reply.
  await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
  await replySection(page).getByRole('button', { name: 'Use sample client reply' }).click();
  await expect(replySection(page).getByRole('heading', { name: /Answers found \(3\)/ })).toBeVisible();
}

async function acceptEverything(page) {
  const sec = replySection(page);
  await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
  for (const name of ['Use reply', 'Remove it']) {
    const buttons = sec.getByRole('button', { name, exact: true });
    for (let i = 0; i < (await buttons.count()); i += 1) await buttons.nth(i).click();
  }
  await sec.getByTestId('proposal-newScope').getByRole('button', { name: 'Accept', exact: true }).click();
}

test.describe('Client reply loop (Stage 2)', () => {
  test('sample request → sample reply → accept → version 2 → diff → copy summary, backend off', async ({ page }) => {
    await startStoreSample(page);
    const sec = replySection(page);

    // Proposals: answers, a contradiction (both quotes) and flagged new scope; nothing applied yet.
    await expect(sec.getByText('Changed — you choose')).toBeVisible();
    await expect(sec.locator('q[data-quote-source="version"]', { hasText: 'by June 15, 2026' })).toBeVisible();
    await expect(sec.locator('q[data-quote-source="reply"]', { hasText: 'July 1, 2026' })).toBeVisible();
    await expect(sec.getByText('New scope — not in the original request')).toBeVisible();
    await expect(page.getByTestId('active-version-banner')).toHaveCount(0);

    await acceptEverything(page);
    await expect(sec.getByText('New scope (1 found, 1 accepted)')).toBeVisible();
    await sec.getByRole('button', { name: /Apply 6 accepted → create version 2/ }).click();

    // Version 2 is now what steps 4–6 show.
    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');
    await page.getByRole('button', { name: 'Copy Brief' }).click();
    const brief = await clipboard(page);
    expect(brief).toContain('Deadline / Timeline: July 1, 2026');
    expect(brief).toContain('Hosting & Domain: Hosting will be on Shopify and we already own mugcraft.com');
    expect(brief).toContain('wishlist');
    expect(brief).not.toContain('discount codes');

    // Version list and diff.
    const hist = historySection(page);
    await expect(hist.getByRole('list', { name: 'Versions' }).getByRole('listitem')).toHaveCount(2);
    await expect(hist.getByTestId('diff-counts')).toHaveText('3 resolved · 2 changed · 0 reopened · 2 still open · 1 new scope');
    await hist.getByRole('button', { name: 'Copy "What changed" summary' }).click();
    const summary = await clipboard(page);
    expect(summary).toContain('WHAT CHANGED SINCE VERSION 1');
    expect(summary).toContain('- Deadline: "by June 15, 2026" -> "July 1, 2026"');
    expect(summary).toContain('wishlist');

    // Open version 1 read-only, copy it, then restore it as version 3.
    await hist.getByRole('button', { name: 'View version 1' }).click();
    await expect(hist.getByRole('region', { name: 'Version 1 (read-only)' })).toBeVisible();
    await hist.getByRole('button', { name: 'Copy brief' }).click();
    expect(await clipboard(page)).toContain('by June 15, 2026');
    await hist.getByRole('button', { name: 'Restore as new version' }).click();
    await expect(hist.getByRole('list', { name: 'Versions' }).getByRole('listitem')).toHaveCount(3);
    await expect(page.getByTestId('active-version-banner')).toContainText('version 3');
  });

  test('refresh mid-flow restores the request, versions, draft reply and pending choices', async ({ page }) => {
    await startStoreSample(page);
    const sec = replySection(page);
    await sec.getByTestId('proposal-update').first().getByRole('button', { name: 'Accept', exact: true }).click();
    await expect(sec.getByText(/^1 accepted ·/)).toBeVisible();
    await page.waitForTimeout(600); // debounced save

    await page.reload();
    await expect(replyBox(page)).toHaveValue(/Hosting will be on Shopify/);
    await expect(replySection(page).getByText(/^1 accepted ·/)).toBeVisible();
    await replySection(page).getByRole('button', { name: /create version 2/ }).click();
    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');

    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');
    await expect(historySection(page).getByRole('list', { name: 'Versions' }).getByRole('listitem')).toHaveCount(2);
  });

  test('double click on Apply and pasting the same reply twice create only one version', async ({ page }) => {
    await startStoreSample(page);
    await acceptEverything(page);
    await replySection(page).getByRole('button', { name: /create version 2/ }).dblclick();
    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');
    await expect(historySection(page).getByRole('list', { name: 'Versions' }).getByRole('listitem')).toHaveCount(2);

    await replySection(page).getByRole('button', { name: 'Use sample client reply' }).click();
    await expect(replySection(page).getByText('This exact reply was already applied as version 2')).toBeVisible();
    await expect(replySection(page).getByRole('button', { name: /create version/ })).toHaveCount(0);
    await expect(historySection(page).getByRole('list', { name: 'Versions' }).getByRole('listitem')).toHaveCount(2);
  });

  test('HTML and script tags in a reply are shown as text and never run', async ({ page }) => {
    let dialog = false;
    page.on('dialog', async (d) => {
      dialog = true;
      await d.dismiss();
    });
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    const payload = '<script>window.__pwned=1</script><img src=x onerror="window.__pwned=2;alert(1)"> Includes 2 rounds of revisions.';
    await replyBox(page).fill(payload);
    const sec = replySection(page);
    await expect(sec.getByText('Includes 2 rounds of revisions', { exact: true })).toBeVisible();
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    await sec.getByRole('button', { name: /create version 2/ }).click();

    const hist = historySection(page);
    await hist.getByRole('button', { name: 'View version 2' }).click();
    await hist.getByText('Client reply used for this version').click();
    await expect(hist.locator('pre')).toContainText('<script>window.__pwned=1</script>');
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();
    expect(await page.locator('main img[src="x"], main script').count()).toBe(0);
    expect(dialog).toBe(false);
  });

  test('empty, nothing-matched and too-long replies, edited request warning, delete all local data', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    const sec = replySection(page);
    await expect(sec.getByText('Paste a request in step 1')).toBeVisible();

    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    await expect(sec.getByText('No reply yet.')).toBeVisible();

    await replyBox(page).fill('Thanks, sounds great, talk soon!');
    await expect(sec.getByText(/Nothing in this reply answers an open question/)).toBeVisible();

    await replyBox(page).fill('x'.repeat(25001));
    await expect(sec.getByRole('alert')).toContainText('over the 25,000-character limit');

    // Make a version, then edit the request: replies pause with a warning.
    await sec.getByRole('button', { name: 'Use sample client reply' }).click();
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    await sec.getByRole('button', { name: /create version 2/ }).click();
    const request = page.getByRole('textbox').first();
    await request.fill(`${await request.inputValue()} We also want a blog.`);
    await expect(sec.getByRole('alert')).toContainText('The request in step 1 was changed after replies were applied');
    await expect(replyBox(page)).toBeDisabled();
    await sec.getByRole('button', { name: 'Go back to the original request' }).click();
    await expect(replyBox(page)).toBeEnabled();
    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');

    // Delete all local data asks first, then removes everything from this browser.
    const hist = historySection(page);
    await hist.getByRole('button', { name: 'Delete all local data' }).click();
    await hist.getByRole('button', { name: 'Yes, delete everything' }).click();
    await expect(hist.getByText('No versions yet.')).toBeVisible();
    await page.waitForTimeout(400);
    await page.reload();
    await expect(page.getByTestId('active-version-banner')).toHaveCount(0);
    await expect(replyBox(page)).toHaveCount(0);
  });

  test('manual brief edits and custom checklist items survive reply import and restore', async ({ page }) => {
    await startStoreSample(page);

    // Edit the Budget field manually and add a custom checklist item in version 1
    await page.locator('#brief-field-budget').fill('$4,500 milestone split');
    const checklistSection = page.locator('section[aria-labelledby="deliverables-checklist-heading"]');
    await checklistSection.getByLabel('New deliverable item').fill('Custom handmade packaging photos');
    await checklistSection.getByRole('button', { name: 'Add', exact: true }).click();
    await expect(checklistSection.locator('input[value="Custom handmade packaging photos"]')).toBeVisible();

    // Accept verified answers from sample reply and create version 2
    const sec = replySection(page);
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    await sec.getByRole('button', { name: /create version 2/ }).click();

    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');

    // Manual brief edit (budget) and custom checklist item must survive into version 2
    await expect(page.locator('#brief-field-budget')).toHaveValue('$4,500 milestone split');
    await expect(page.locator('input[value="Custom handmade packaging photos"]')).toBeVisible();

    // Copy Brief reflects both the manual edit and the newly accepted reply answers
    await page.getByRole('button', { name: 'Copy Brief' }).click();
    const brief = await clipboard(page);
    expect(brief).toContain('Budget: $4,500 milestone split');
    expect(brief).toContain('mugcraft.com');

    // Edit Budget again in version 2, then restore version 1 and verify v1 manual edit returns
    await page.locator('#brief-field-budget').fill('$5,200 revised in v2');
    const hist = historySection(page);
    await hist.getByRole('button', { name: 'View version 1' }).click();
    await hist.getByRole('button', { name: 'Restore as new version' }).click();
    await expect(page.getByTestId('active-version-banner')).toContainText('version 3');
    await expect(page.locator('#brief-field-budget')).toHaveValue('$4,500 milestone split');
    await expect(page.locator('input[value="Custom handmade packaging photos"]')).toBeVisible();
  });
});
