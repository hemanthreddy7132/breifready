import { expect, test } from '@playwright/test';

test.describe('BriefReady E2E (Built App)', () => {
  test('shows neutral empty state, strict 1-6 reading order, and disabled buttons before any request is pasted', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Strict 1-6 reading order in DOM and vertical layout (desktop)
    const headings = [
      '1. Paste the request',
      '2. Review',
      '3. Suggested options',
      '4. Draft brief',
      '5. Deliverables checklist',
      '6. Questions for the client',
    ];
    let prevTop = -1;
    for (const text of headings) {
      const h = page.getByRole('heading', { name: text });
      await expect(h).toBeVisible();
      const box = await h.boundingBox();
      expect(box.y).toBeGreaterThan(prevTop);
      prevTop = box.y;
    }

    // 2. Neutral empty state: no Missing badges, no "0 / 12 confirmed", no "Unresolved", no "all 12 core decisions are confirmed"
    await expect(page.getByText('0 / 12 confirmed')).toHaveCount(0);
    await expect(page.getByText('Unresolved', { exact: true })).toHaveCount(0);
    await expect(page.getByText('Missing', { exact: true })).toHaveCount(0);
    await expect(page.getByText('all 12 core decisions are confirmed')).toHaveCount(0);
    await expect(page.getByText('Questions will appear after you review a request.')).toBeVisible();
    await expect(page.getByText('Paste a request above to see the 12-decision check.')).toBeVisible();
    await expect(page.getByText('Paste a request above to generate an editable draft brief.')).toBeVisible();

    // 3. Save brief and Copy buttons are disabled with explanatory tooltips
    for (const btn of [
      page.getByTestId('save-brief-btn'),
      page.getByRole('button', { name: 'Copy Brief' }),
      page.getByRole('button', { name: 'Copy Checklist' }),
      page.getByRole('button', { name: 'Copy Questions' }),
    ]) {
      await expect(btn).toBeDisabled();
      const title = await btn.getAttribute('title');
      expect(title && title.trim().length).toBeGreaterThan(10);
    }

    // 4. Same reading order on mobile (375px)
    await page.setViewportSize({ width: 375, height: 812 });
    let mobilePrevTop = -1;
    for (const text of headings) {
      const box = await page.getByRole('heading', { name: text }).boundingBox();
      expect(box.y).toBeGreaterThan(mobilePrevTop);
      mobilePrevTop = box.y;
    }
  });

  test('core workflow runs end-to-end with backend OFF after pasting a request: sample, highlights, guided options, edit, copy, HTML safety', async ({
    page,
  }) => {
    await page.goto('/');

    // 1. Backend-off behavior: indicator shows Offline, AI & Save buttons are disabled
    await expect(page.getByTestId('backend-status-pill')).toContainText('Backend: Offline');
    await expect(page.getByTestId('ai-assist-toggle')).toBeDisabled();
    await expect(page.getByTestId('save-brief-btn')).toBeDisabled();

    // 2. Click a sample request ("Online Store Partial Spec")
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();

    // Check validator badge, 12-decision summary, and labelled results
    await expect(page.getByTestId('validator-badge')).toContainText('quotes verified');
    await expect(page.getByText('7 / 12 confirmed')).toBeVisible();
    await expect(page.getByRole('tab', { name: /Confirmed \(/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Unclear \(/ })).toBeVisible();
    await expect(page.getByRole('tab', { name: /Missing \(/ })).toBeVisible();

    // Copy buttons enable once content is analysed; Save remains disabled with DB/backend-offline note
    await expect(page.getByRole('button', { name: 'Copy Brief' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Copy Checklist' })).toBeEnabled();
    await expect(page.getByRole('button', { name: 'Copy Questions' })).toBeEnabled();
    await expect(page.getByTestId('save-brief-btn')).toBeDisabled();
    await expect(page.getByTestId('save-unavailable-note')).toContainText('Save brief unavailable');

    // Check highlighted quotes in Original Wording panel
    const highlightBox = page.getByLabel('Original request with highlighted quotes');
    const marks = highlightBox.locator('mark');
    await expect(marks.first()).toBeVisible();
    expect(await marks.count()).toBeGreaterThanOrEqual(3);

    // 3. Tick guided options and verify "Chosen by user" + page/screen counter
    await expect(page.getByText('0 pages/screens chosen')).toBeVisible();
    const homeOption = page.getByLabel(/Home \/ Featured collections page/);
    await homeOption.check();
    await expect(page.getByText('1 page/screen chosen')).toBeVisible();
    await expect(
      page.getByRole('heading', { name: 'Chosen by user' }).locator('..').locator('..')
    ).toContainText('Home / Featured collections page');

    // Verify Draft Brief field for Design Style (unresolved) still reads "To be confirmed"
    const designField = page.locator('#brief-field-designStyle');
    await expect(designField).toHaveValue('To be confirmed');

    // 4. Edit a Draft Brief field
    const deadlineField = page.locator('#brief-field-deadline');
    await expect(deadlineField).toHaveValue('by June 15, 2026');
    await deadlineField.fill('July 1, 2026 (confirmed in call)');
    await expect(deadlineField).toHaveValue('July 1, 2026 (confirmed in call)');

    // 5. Click copy buttons and verify toast feedback
    await page.getByRole('button', { name: 'Copy Brief' }).click();
    await expect(page.getByRole('status').filter({ hasText: 'Draft brief copied to clipboard' })).toBeVisible();

    await page.getByRole('button', { name: 'Copy Checklist' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Deliverables checklist copied to clipboard' })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Copy Questions' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Client questions copied to clipboard' })
    ).toBeVisible();

    // 6. Paste a request containing HTML/XSS tags and verify zero execution & safe literal rendering
    const textarea = page.locator('#client-request-textarea');
    await textarea.fill(
      '<script>window.__xssTriggered=true;</script><img src=x onerror="window.__xssTriggered=true"> Build a React website by August 10, 2026.'
    );
    const xssFlag = await page.evaluate(() => Boolean(window.__xssTriggered));
    expect(xssFlag).toBe(false);
    await expect(highlightBox).toContainText('<script>window.__xssTriggered=true;</script>');
    expect(await highlightBox.locator('script').count()).toBe(0);
    expect(await highlightBox.locator('img').count()).toBe(0);
  });

  test('enables Save brief and AI assist when /api/health reports them available, and saves/deletes via API', async ({
    page,
  }) => {
    const fakeToken = 'test_token_1234567890_abcdefghijklmnopqrstuvwxyz';

    await page.route('**/api/health', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          version: '1.0.0',
          database: { available: true },
          ai: { configured: true, available: true, provider: 'gemini' },
        }),
      });
    });

    await page.route('**/api/briefs', async (route) => {
      await route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          id: 1,
          token: fakeToken,
          createdAt: new Date().toISOString(),
          expiresAt: new Date(Date.now() + 30 * 86400 * 1000).toISOString(),
        }),
      });
    });

    await page.route(`**/api/briefs/${fakeToken}`, async (route) => {
      if (route.request().method() === 'DELETE') {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ deleted: true }),
        });
      }
    });

    await page.goto('/');

    await expect(page.getByTestId('backend-status-pill')).toContainText('Backend: Online (DB + AI)');
    await expect(page.getByTestId('ai-assist-toggle')).toBeEnabled();
    // Save brief stays disabled until a request is pasted/analysed
    await expect(page.getByTestId('save-brief-btn')).toBeDisabled();

    await page.getByRole('button', { name: 'Vague Website Request' }).click();
    await expect(page.getByTestId('save-brief-btn')).toBeEnabled();
    await page.getByTestId('save-brief-btn').click();
    await expect(page.getByRole('dialog')).toContainText('Save Brief to Private Link?');
    await page.getByRole('button', { name: 'Agree & Save Brief' }).click();

    await expect(page.getByLabel('Private brief share link')).toHaveValue(
      new RegExp(fakeToken)
    );
    await page.getByTestId('delete-saved-brief-btn').click();
    await expect(page.getByTestId('saved-brief-banner')).toHaveCount(0);
  });

  test('retries /api/health when DB is cold-starting and enables Save brief once DB responds', async ({
    page,
  }) => {
    const startMs = Date.now();
    await page.route('**/api/health', async (route) => {
      const dbReady = Date.now() - startMs >= 1500;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          version: '1.0.0',
          database: { available: dbReady },
          ai: { configured: false, available: false, provider: null },
        }),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Vague Website Request' }).click();
    await expect(page.getByTestId('backend-status-pill')).toContainText('Backend: Online (Core only)');
    await expect(page.getByTestId('save-brief-btn')).toBeDisabled();

    // After ~3s automatic retry, DB becomes available and Save brief enables
    await expect(page.getByTestId('save-brief-btn')).toBeEnabled({ timeout: 6000 });
    await expect(page.getByTestId('backend-status-pill')).toContainText('Backend: Online (DB)');
  });
});
