import { expect, test } from '@playwright/test';

// Stage 7: the consent notice names every configured AI provider, and the result says which one
// answered. The API is mocked: no AI provider is called.

const HEALTH = {
  status: 'ok',
  version: '1.0.0',
  database: { available: true },
  questionnaires: { available: true },
  ai: {
    configured: true,
    available: true,
    provider: 'groq',
    providers: [
      { name: 'gemini', label: 'Google Gemini', configured: true, available: false, reason: 'AI_UPSTREAM_ERROR' },
      { name: 'groq', label: 'Groq', configured: true, available: true },
    ],
  },
};
const json = (body, status = 200) => ({ status, contentType: 'application/json', body: JSON.stringify(body) });

test('consent names Google Gemini and Groq; the result says Groq answered; quotes are re-checked', async ({ page }) => {
  await page.route('**/api/health', (route) => route.fulfill(json(HEALTH)));
  await page.route('**/api/extract', (route) =>
    route.fulfill(
      json({
        provider: 'groq',
        model: 'openai/gpt-oss-120b',
        rejectedCount: 0,
        proposals: [
          { id: 'ai-srv-0', label: 'Confirmed', title: 'Product count', quote: 'NOT IN THE REQUEST AT ALL', note: '', question: '', priority: 'low', category: 'constraint', decisionKey: null, source: 'ai', verified: true },
        ],
      })
    )
  );
  await page.goto('/');
  await expect(page.getByTestId('backend-status-pill')).toContainText('Online');
  await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();

  await page.getByTestId('ai-assist-toggle').click();
  const consent = page.getByTestId('ai-consent-providers');
  await expect(consent).toContainText('tries 2 AI providers in turn');
  await expect(consent).toContainText('Google Gemini or Groq');
  await expect(consent).toContainText('whichever answers');
  await page.getByRole('button', { name: /Allow & Enable/ }).click();

  await page.getByRole('button', { name: 'Run AI Assist' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'answered by Groq' })).toBeVisible();
  // Even a proposal the server marked verified is validated again in the browser: it never appears.
  await expect(page.getByText('NOT IN THE REQUEST AT ALL')).toHaveCount(0);
});

test('with one provider configured, the notice names just that one', async ({ page }) => {
  await page.route('**/api/health', (route) =>
    route.fulfill(json({ ...HEALTH, ai: { configured: true, available: true, provider: 'gemini', providers: [{ name: 'gemini', label: 'Google Gemini', configured: true, available: true }, { name: 'groq', label: 'Groq', configured: false, available: false }] } }))
  );
  await page.goto('/');
  await expect(page.getByTestId('backend-status-pill')).toContainText('Online');
  await page.getByTestId('ai-assist-toggle').click();
  await expect(page.getByTestId('ai-consent-providers')).toHaveText(/The server sends it to Google Gemini\./);
  await expect(page.getByTestId('ai-consent-providers')).not.toContainText('Groq');
});
