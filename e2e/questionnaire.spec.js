import crypto from 'node:crypto';
import { expect, test } from '@playwright/test';

// Stage 3: shareable client questionnaire. Runs against scripts/e2e-server.mjs (dist/ + real API,
// in-memory store or TEST_DATABASE_URL). Owner and client use separate browser contexts.
test.use({ baseURL: 'http://127.0.0.1:4174' });

const API = 'http://127.0.0.1:4174';

async function ownerCreatesQuestionnaire(page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
  const create = page.getByRole('button', { name: 'Create client questionnaire' });
  await expect(create).toBeEnabled();
  await create.click();
  const panel = page.getByRole('group', { name: 'Create client questionnaire' });
  await expect(panel).toBeVisible();
  await panel.getByRole('button', { name: /Create link for \d+ questions?/ }).click();
  const links = page.getByTestId('questionnaire-links');
  await expect(links).toBeVisible();
  await expect(links).toContainText('Open this in a private window to answer as the client');
  await expect(links).toContainText('shown only once');
  const clientUrl = await page.getByTestId('questionnaire-client-link').inputValue();
  const ownerUrl = await page.getByTestId('questionnaire-owner-link').inputValue();
  expect(clientUrl).toMatch(/^http:\/\/127\.0\.0\.1:4174\/q\/[A-Za-z0-9_-]{43}$/);
  expect(ownerUrl).toMatch(/^http:\/\/127\.0\.0\.1:4174\/owner\/[A-Za-z0-9_-]{43}$/);
  return { clientUrl, ownerUrl };
}

test.describe('Client questionnaire (Stage 3)', () => {
  test('round trip: create from a sample → client answers in another browser → owner imports into step 7 → version 2', async ({ browser, page }) => {
    const { clientUrl, ownerUrl } = await ownerCreatesQuestionnaire(page);

    // The client: a separate browser context (like a private window), no login.
    const clientContext = await browser.newContext();
    const client = await clientContext.newPage();
    const apiBodies = [];
    client.on('response', async (r) => {
      if (r.url().includes('/api/q/')) apiBodies.push(await r.text().catch(() => ''));
    });
    await client.goto(clientUrl);
    await expect(client.getByRole('heading', { name: 'A few questions about your project' })).toBeVisible();
    await expect(client.getByTestId('questionnaire-privacy')).toContainText('No account, no cookies, no tracking');
    // Nothing about the request beyond the questions themselves.
    const body = await client.locator('body').innerText();
    for (const secret of ['ceramic mugs', 'Stripe checkout', '$3,500', 'June 15, 2026']) expect(body).not.toContain(secret);
    expect(apiBodies.join('')).not.toContain('decisionKey');
    expect(await client.evaluate(() => document.querySelector('meta[name="robots"]')?.content)).toBe('noindex, nofollow, noarchive');

    await client.getByLabel(/hosting/i).fill('Hosting will be on Shopify and we already own mugcraft.com.');
    await client.getByLabel(/revision/i).fill('Includes 2 rounds of revisions.');
    await client.getByLabel(/done|finished|complete/i).first().fill('<img src=x onerror="window.__pwned=1"><b>Done</b> when 20 products are live.');
    await client.getByRole('button', { name: /Send 3 answers/ }).click();
    await expect(client.getByTestId('questionnaire-state-thanks')).toBeVisible();
    await client.reload();
    await expect(client.getByTestId('questionnaire-state-submitted')).toBeVisible();
    await clientContext.close();

    // The owner opens the owner link (same browser as the request), sees answers, imports.
    await page.goto(ownerUrl);
    await expect(page.getByTestId('owner-status')).toHaveText('Answered');
    const answers = page.getByTestId('owner-answers');
    await expect(answers).toContainText('Hosting will be on Shopify and we already own mugcraft.com.');
    await expect(answers).toContainText('<img src=x onerror="window.__pwned=1"><b>Done</b> when 20 products are live.');
    expect(await answers.locator('img, b').count()).toBe(0);
    expect(await page.evaluate(() => window.__pwned)).toBeUndefined();

    await page.getByRole('button', { name: 'Import answers into the reply loop (step 7)' }).click();
    await expect(page).toHaveURL('http://127.0.0.1:4174/');
    const reply = page.locator('#client-reply-input');
    await expect(reply).toHaveValue(/Hosting and domain: Hosting will be on Shopify and we already own mugcraft\.com\./);
    await expect(page.getByTestId('import-note')).toContainText('Only the client');
    const sec = page.locator('section[aria-labelledby="client-reply-heading"]');
    await expect(sec.getByRole('heading', { name: /Answers found \(\d+\)/ })).toBeVisible();
    // Every quote shown comes from the client's answers, never from BriefReady's labels.
    for (const q of await sec.locator('q[data-quote-source="reply"]').allInnerTexts()) {
      expect(q).not.toMatch(/^(Hosting and domain|Revisions|Definition of done):/);
    }
    await expect(page.getByTestId('active-version-banner')).toHaveCount(0); // nothing applied yet
    await sec.getByRole('button', { name: 'Accept all verified answers' }).click();
    await expect(sec.getByRole('textbox', { name: 'Version label' })).toHaveValue('Questionnaire answers');
    await sec.getByRole('button', { name: /create version 2/ }).click();
    await expect(page.getByTestId('active-version-banner')).toContainText('version 2');
    await page.getByRole('button', { name: 'Copy Brief' }).click();
    const brief = await page.evaluate(() => navigator.clipboard.readText());
    expect(brief).toContain('Hosting will be on Shopify and we already own mugcraft.com');
  });

  test('owner actions: revoke closes the client link; reopen allows new answers; delete while the client is filling', async ({ browser, page }) => {
    const first = await ownerCreatesQuestionnaire(page);
    const clientContext = await browser.newContext();
    const client = await clientContext.newPage();

    // Answer, reopen, answer again.
    await client.goto(first.clientUrl);
    await client.getByLabel(/revision/i).fill('Two rounds.');
    await client.getByRole('button', { name: /Send 1 answer/ }).click();
    await expect(client.getByTestId('questionnaire-state-thanks')).toBeVisible();
    await page.goto(first.ownerUrl);
    await page.getByRole('button', { name: 'Reopen for new answers' }).click();
    await expect(page.getByTestId('owner-status')).toHaveText('Waiting for answers');
    await client.goto(first.clientUrl);
    await client.getByLabel(/revision/i).fill('Three rounds of revisions.');
    await client.getByRole('button', { name: /Send 1 answer/ }).click();
    await expect(client.getByTestId('questionnaire-state-thanks')).toBeVisible();
    await page.getByRole('button', { name: 'Refresh' }).click();
    await expect(page.getByTestId('owner-answers')).toContainText('Three rounds of revisions.');

    // Revoke (with confirmation): the client sees "closed".
    await page.getByRole('button', { name: 'Revoke client link' }).click();
    await page.getByRole('button', { name: 'Yes, revoke' }).click();
    await expect(page.getByTestId('owner-status')).toHaveText('Revoked');
    await client.goto(first.clientUrl);
    await expect(client.getByTestId('questionnaire-state-revoked')).toBeVisible();

    // A second questionnaire: the owner deletes it while the client is filling the form.
    await page.goto('/');
    const second = await ownerCreatesQuestionnaire(page);
    await client.goto(second.clientUrl);
    await client.getByLabel(/hosting/i).fill('We own mugcraft.com.');
    await page.goto(second.ownerUrl);
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await page.getByRole('button', { name: 'Yes, delete' }).click();
    await expect(page.getByTestId('owner-state-deleted')).toBeVisible();
    await client.getByRole('button', { name: /Send 1 answer/ }).click();
    await expect(client.getByTestId('questionnaire-state-notfound')).toBeVisible();
    await clientContext.close();
  });

  test('client form: empty and oversized answers are stopped; a slow double submit sends once', async ({ browser, page }) => {
    const { clientUrl, ownerUrl } = await ownerCreatesQuestionnaire(page);
    const client = await (await browser.newContext()).newPage();
    await client.goto(clientUrl);

    await client.getByRole('button', { name: /Send 0 answers/ }).click();
    await expect(client.getByRole('alert')).toContainText('answer at least one question');

    const box = client.getByLabel(/hosting/i);
    await box.fill('x'.repeat(4001));
    await expect(client.getByText('4,001 / 4,000')).toBeVisible();
    await client.getByRole('button', { name: /Send 1 answer/ }).click();
    await expect(client.getByRole('alert')).toContainText('at most 4,000 characters');

    // Skip clears the answer from the submission.
    await client.getByRole('checkbox').first().check();
    await box.fill('');

    // Slow connection: hold the request for 1.5 s and double-click Send.
    let posts = 0;
    await client.route('**/api/q/*/answers', async (route) => {
      posts += 1;
      await new Promise((r) => setTimeout(r, 1500));
      await route.continue();
    });
    await client.getByLabel(/revision/i).fill('Two rounds of revisions.');
    await client.getByRole('button', { name: /Send 1 answer/ }).dblclick();
    await expect(client.getByRole('button', { name: 'Sending…' })).toBeDisabled();
    await expect(client.getByTestId('questionnaire-state-thanks')).toBeVisible();
    expect(posts).toBe(1);

    await page.goto(ownerUrl);
    await expect(page.getByTestId('owner-answers')).toContainText('Two rounds of revisions.');
  });

  test('token guessing and broken links show "not valid"; server down shows a retry', async ({ page }) => {
    const random = crypto.randomBytes(32).toString('base64url');
    for (const url of [`/q/${random}`, '/q/abc', '/q/', `/q/%E0%A4%A`]) {
      await page.goto(url);
      await expect(page.getByTestId('questionnaire-state-notfound')).toBeVisible();
    }
    await page.goto(`/owner/${random}`);
    await expect(page.getByTestId('owner-state-notfound')).toBeVisible();

    await page.route('**/api/q/**', (route) => route.fulfill({ status: 503, contentType: 'application/json', body: '{"code":"DB_UNAVAILABLE"}' }));
    await page.goto(`/q/${random}`);
    await expect(page.getByTestId('questionnaire-state-server-down')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  });

  test('pages are served with noindex headers and robots.txt disallows them', async ({ request }) => {
    const res = await request.get(`${API}/q/${'C'.repeat(43)}`);
    expect(res.headers()['x-robots-tag']).toBe('noindex, nofollow, noarchive');
    expect(res.headers()['set-cookie']).toBeUndefined();
    const robots = await (await request.get(`${API}/robots.txt`)).text();
    expect(robots).toContain('Disallow: /q/');
    expect(robots).toContain('Disallow: /owner/');
  });
});

test.describe('Client questionnaire with the backend off', () => {
  test.use({ baseURL: 'http://127.0.0.1:4173' });

  test('the create button is disabled with a clear reason; the rest of the app works', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    await expect(page.getByRole('button', { name: 'Create client questionnaire' })).toBeDisabled();
    await expect(page.getByTestId('questionnaire-availability')).toContainText('the server is offline');
    await expect(page.getByRole('button', { name: 'Copy Questions' })).toBeEnabled();
  });
});
