import { expect, test } from '@playwright/test';
import { uiAudit } from './helpers/uiAudit.js';

// Stage 4: recovery, cold start, AI failures, how-it-works, export, retention wording, and a UI audit
// (contrast in both themes, no horizontal overflow at 375/768/desktop, focus styles, console errors).

const ONLINE = (ai = false) => ({
  status: 'ok',
  version: '1.0.0',
  database: { available: true },
  questionnaires: { available: true },
  ai: ai ? { configured: true, available: true, provider: 'gemini' } : { configured: false, available: false, provider: null },
});
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test.describe('Stage 4 on the built app (no backend)', () => {
  test('a render error shows a recovery message with Reload, never a white screen', async ({ page }) => {
    // Fault injection: number formatting (used by step 1 on every keystroke) throws while the flag is set.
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
    await page.evaluate(() => sessionStorage.setItem('br-fault', '1'));
    await page.reload();
    await page.getByLabel('Client project request text').fill('We need a website.');

    const fallback = page.getByTestId('error-boundary');
    await expect(fallback).toBeVisible();
    await expect(fallback).toContainText('Something went wrong on this page');
    await expect(fallback).not.toContainText('injected render fault'); // no internals shown
    expect((await page.locator('body').innerText()).trim().length).toBeGreaterThan(50);

    // "Start fresh" asks first; Cancel keeps everything.
    await page.getByRole('button', { name: 'Still broken? Start fresh' }).click();
    await expect(page.getByRole('button', { name: 'Yes, delete and reload' })).toBeVisible();
    await page.getByRole('button', { name: 'Cancel' }).click();

    await page.evaluate(() => sessionStorage.removeItem('br-fault'));
    await page.getByRole('button', { name: 'Reload' }).click();
    await expect(page.getByRole('heading', { name: '1. Paste the request' })).toBeVisible();
    await page.getByLabel('Client project request text').fill('We need a website.');
    await expect(page.getByText('18 characters')).toBeVisible();
  });

  test('cold start: "Waking up the server" while it boots, retried automatically, then online', async ({ page }) => {
    let calls = 0;
    await page.route('**/api/health', (route) => {
      calls += 1;
      // What free hosting returns while the instance boots: an HTML 503 from the proxy.
      if (calls <= 2) return route.fulfill({ status: 503, contentType: 'text/html', body: '<html>Service waking up</html>' });
      return route.fulfill(json(ONLINE()));
    });
    await page.goto('/');
    const banner = page.getByTestId('server-waking');
    await expect(banner).toBeVisible();
    await expect(banner).toContainText('Waking up the server, the core review already works.');
    await expect(page.getByTestId('backend-status-pill')).toContainText('waking up');

    // The core review works meanwhile.
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    await expect(page.getByRole('heading', { name: '4. Draft brief' })).toBeVisible();

    await expect(banner).toBeHidden({ timeout: 15_000 });
    await expect(page.getByTestId('backend-status-pill')).toContainText('Backend: Online (DB)');
    await expect(page.getByText('The server is awake')).toBeVisible();
    expect(calls).toBe(3);
  });

  test('cold start that never ends: a clear message and "Try again"', async ({ page }) => {
    await page.clock.install();
    let online = false;
    await page.route('**/api/health', (route) => (online ? route.fulfill(json(ONLINE())) : route.abort()));
    await page.goto('/');
    await expect(page.getByTestId('server-waking')).toBeVisible();
    for (let i = 0; i < 12 && !(await page.getByTestId('server-gave-up').isVisible()); i += 1) {
      await page.clock.runFor(31_000);
      await page.waitForTimeout(50);
    }
    const gaveUp = page.getByTestId('server-gave-up');
    await expect(gaveUp).toContainText('The server is not answering. Everything on this page still works in your browser');
    online = true;
    await gaveUp.getByRole('button', { name: 'Try again' }).click();
    await expect(gaveUp).toBeHidden();
    await expect(page.getByTestId('backend-status-pill')).toContainText('Backend: Online');
  });

  test('AI failures: one clear line each, and the rule-based result stays', async ({ page }) => {
    await page.route('**/api/health', (route) => route.fulfill(json(ONLINE(true))));
    let next = null;
    await page.route('**/api/extract', (route) => next(route));
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    await page.getByTitle('Toggle optional server-side AI extraction').click();
    await page.getByRole('button', { name: 'Allow & Enable AI Assist' }).click();

    const reviewText = () =>
      page.locator('section').filter({ has: page.getByRole('heading', { name: /^(2\. Review|4\. Draft brief|5\. Deliverables checklist|6\. Questions for the client)$/ }) }).allInnerTexts();
    const before = await reviewText();
    expect(before.join('').length).toBeGreaterThan(200);

    const cases = [
      ['503 busy', (r) => r.fulfill(json({ error: 'x', code: 'AI_UPSTREAM_ERROR', kind: 'busy' }, 503)), 'The AI service is busy right now.'],
      ['429 provider', (r) => r.fulfill(json({ error: 'x', code: 'AI_UPSTREAM_ERROR', kind: 'rate-limited' }, 503)), 'Too many AI requests right now.'],
      ['429 our limit', (r) => r.fulfill(json({ error: 'x', code: 'RATE_LIMITED' }, 429)), 'Too many AI requests right now.'],
      ['quota', (r) => r.fulfill(json({ error: 'x', code: 'AI_DAILY_CAP_REACHED', kind: 'quota' }, 429)), "Today's AI quota is used up."],
      ['timeout', (r) => r.fulfill(json({ error: 'x', code: 'AI_TIMEOUT', kind: 'timeout' }, 504)), 'The AI took too long to answer.'],
      ['bad JSON from the model', (r) => r.fulfill(json({ error: 'x', code: 'AI_MALFORMED_JSON', kind: 'bad-json' }, 502)), 'could not read'],
      ['200 that is not JSON', (r) => r.fulfill({ status: 200, contentType: 'text/html', body: '<html>proxy page</html>' }), 'could not read'],
      ['no connection', (r) => r.abort(), 'Could not reach the server for AI.'],
    ];
    const status = page.locator('section').filter({ has: page.getByRole('heading', { name: '1. Paste the request' }) }).getByRole('status');
    for (const [name, respond, text] of cases) {
      next = respond;
      await page.getByRole('button', { name: 'Run AI Assist' }).click();
      await expect(status, name).toContainText(text);
      await expect(status, name).toContainText('Your rule-based review is unchanged.');
      expect((await status.innerText()).trim().split('\n'), name).toHaveLength(1);
      expect(await reviewText(), name).toEqual(before);
    }
  });

  test('"How it works" sits above step 1 and "Try it in 60 seconds" moves focus to the samples', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    const how = page.getByRole('heading', { name: 'How it works' });
    const step1 = page.getByRole('heading', { name: '1. Paste the request' });
    expect((await how.boundingBox()).y).toBeLessThan((await step1.boundingBox()).y);
    for (const t of ['Paste', 'Review', 'Answer the client', 'Track versions']) {
      await expect(page.getByRole('region', { name: 'How it works' }).getByText(t, { exact: true })).toBeVisible();
    }
    await page.getByRole('button', { name: /Try it in 60 seconds/ }).click();
    await expect(page.getByRole('group', { name: 'Sample client requests' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('button', { name: 'Vague Website Request' })).toBeFocused();
  });

  test('export: Markdown and plain text downloads with edits; a double click downloads once', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');
    await expect(page.getByTestId('export-md')).toBeDisabled();
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    await page.getByPlaceholder('Add another client question...').fill('Edited question for the export?');
    await page.getByPlaceholder('Add another client question...').press('Enter');

    const read = async (testId) => {
      const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId(testId).click()]);
      const stream = await download.createReadStream();
      let text = '';
      for await (const chunk of stream) text += chunk;
      return { name: download.suggestedFilename(), text };
    };
    const md = await read('export-md');
    expect(md.name).toMatch(/^briefready-brief-\d{4}-\d{2}-\d{2}\.md$/);
    for (const h of ['# Project brief', '## Draft brief', '## Deliverables checklist', '## Questions for the client']) expect(md.text).toContain(h);
    expect(md.text).toContain('Edited question for the export?');
    expect(md.text).toMatch(/- \[ \] /);

    const txt = await read('export-txt');
    expect(txt.name).toMatch(/\.txt$/);
    expect(txt.text).toContain('PROJECT BRIEF (Confirmed Details Only)');
    expect(txt.text).toContain('Edited question for the export?');
    expect(txt.text).not.toContain('## ');

    await page.waitForTimeout(900); // past the per-button guard from the click above
    let downloads = 0;
    page.on('download', () => (downloads += 1));
    await page.getByTestId('export-md').dblclick();
    await page.waitForTimeout(1000);
    expect(downloads).toBe(1);
  });
});

test.describe('Stage 4 with the API', () => {
  test.use({ baseURL: 'http://127.0.0.1:4174' });

  test('retention is stated plainly in the create panel, next to the links, on the client form and the owner view', async ({ page, browser }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    await page.getByRole('button', { name: 'Create client questionnaire' }).click();
    const retention = page.getByTestId('questionnaire-retention');
    await expect(retention).toHaveText(
      'The link expires after 7 days. After that, the answers stay readable to you (owner link) for 7 more days, then they are deleted.'
    );
    await page.getByLabel('Link expires after').selectOption('3');
    await expect(retention).toContainText('The link expires after 3 days.');
    await page.getByRole('group', { name: 'Create client questionnaire' }).getByRole('button', { name: /Create link for/ }).click();
    await expect(page.getByTestId('questionnaire-links-retention')).toContainText(/The link expires on .+ for 7 more days, then they are deleted \(by .+\)\./);

    const clientUrl = await page.getByTestId('questionnaire-client-link').inputValue();
    const ownerUrl = await page.getByTestId('questionnaire-owner-link').inputValue();
    const ctx = await browser.newContext();
    const client = await ctx.newPage();
    await client.goto(clientUrl);
    await expect(client.getByTestId('questionnaire-privacy')).toContainText(
      /The link expires on .+\. After that, the answers stay readable to the person who sent it for 7 more days, then they are deleted/
    );
    await page.goto(ownerUrl);
    await expect(page.getByTestId('owner-retention')).toContainText('for 7 more days, then they are deleted');
    await ctx.close();
  });

  test('client form while the server wakes: a waking message, then the questions appear by themselves', async ({ page }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
    await page.getByRole('button', { name: 'Create client questionnaire' }).click();
    await page.getByRole('group', { name: 'Create client questionnaire' }).getByRole('button', { name: /Create link for/ }).click();
    const clientUrl = await page.getByTestId('questionnaire-client-link').inputValue();

    let calls = 0;
    await page.route('**/api/q/*', (route) => {
      calls += 1;
      return calls === 1 ? route.fulfill({ status: 502, contentType: 'text/html', body: 'Bad gateway' }) : route.continue();
    });
    await page.goto(clientUrl);
    await expect(page.getByTestId('questionnaire-state-waking')).toContainText('Waking up the server');
    await expect(page.getByTestId('questionnaire-privacy')).toBeVisible({ timeout: 10_000 });
    expect(calls).toBe(2);
  });

  for (const scheme of ['light', 'dark']) {
    test(`UI audit (${scheme}): contrast, no horizontal overflow at 375/768/1280, focus styles, zero console errors`, async ({ browser }) => {
      test.setTimeout(90_000);
      const problems = [];
      for (const width of [375, 768, 1280]) {
        const ctx = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme, baseURL: 'http://127.0.0.1:4174' });
        const page = await ctx.newPage();
        const consoleErrors = [];
        ctx.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()));
        ctx.on('weberror', (e) => consoleErrors.push(e.error().message));
        const audit = async (p, where) => {
          const r = await p.evaluate(uiAudit);
          if (r.overflow.scrollWidth > r.overflow.clientWidth) problems.push(`${width}px ${where}: horizontal overflow ${JSON.stringify(r.overflow)}`);
          r.contrast.forEach((c) => problems.push(`${width}px ${where}: contrast ${c.ratio} ${c.el}`));
          r.focus.forEach((f) => problems.push(`${width}px ${where}: no focus style ${f}`));
        };

        await page.goto('/');
        await expect(page.getByTestId('backend-status-pill')).toContainText('Online');
        await audit(page, 'empty');
        await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();
        await audit(page, 'reviewed');
        await page.locator('section[aria-labelledby="client-reply-heading"]').getByRole('button', { name: 'Use sample client reply' }).click();
        await audit(page, 'reply matched');
        await page.getByRole('button', { name: 'Create client questionnaire' }).click();
        await page.getByRole('group', { name: 'Create client questionnaire' }).getByRole('button', { name: /Create link for/ }).click();
        await expect(page.getByTestId('questionnaire-links')).toBeVisible();
        await audit(page, 'questionnaire created');
        const clientUrl = await page.getByTestId('questionnaire-client-link').inputValue();
        const ownerUrl = await page.getByTestId('questionnaire-owner-link').inputValue();

        const client = await ctx.newPage();
        await client.goto(clientUrl);
        await expect(client.getByTestId('questionnaire-privacy')).toBeVisible();
        await audit(client, 'client form');
        await client.locator('textarea').first().fill('Hosting will be on SiteGround.');
        await client.getByRole('button', { name: /Send/ }).click();
        await expect(client.getByTestId('questionnaire-state-thanks')).toBeVisible();
        await audit(client, 'client thanks');
        await client.goto(ownerUrl);
        await expect(client.getByTestId('owner-answers')).toBeVisible();
        await audit(client, 'owner view');

        expect(consoleErrors, `${width}px console errors`).toEqual([]);
        await ctx.close();
      }
      expect(problems).toEqual([]);
    });
  }
});
