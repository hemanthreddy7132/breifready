import { expect, test } from '@playwright/test';

test.describe('Round 3 Seven Major Features E2E', () => {
  test('Conflict Detection, Scope Change Analysis, and Professional PDF Export work end-to-end offline', async ({ page }) => {
    await page.route('**/api/**', (route) => route.abort());
    await page.goto('/');

    // Paste a request containing deliberate contradictions
    const requestText =
      'Build a 5-page Shopify website with a contact form. Budget is $2,000, wait budget is $6,000. Deadline is August 15, 2026. No login needed, plus an admin dashboard.';
    await page.getByRole('textbox').first().fill(requestText);

    // Feature 2: Conflict Detection panel appears with both quotes and lets user choose Statement A
    const conflictPanel = page.getByTestId('conflict-detector-panel');
    await expect(conflictPanel).toBeVisible();
    await expect(conflictPanel.getByTestId('conflict-count-badge')).toContainText('unresolved');
    await conflictPanel.getByRole('button', { name: 'Use Statement A' }).first().click();
    await expect(conflictPanel.getByText('Resolved (Statement A)')).toBeVisible();

    // Feature 1: Scope Change Analysis detects scope creep in a pasted follow-up message
    const scopePanel = page.getByTestId('scope-change-panel');
    await expect(scopePanel).toBeVisible();
    await scopePanel
      .getByTestId('scope-check-input')
      .fill('We also need a blog and 12 pages by July 1, 2026.');
    await expect(scopePanel.getByTestId('scope-creep-badge')).toBeVisible();
    await scopePanel.getByTestId('acknowledge-all-scope-btn').click();
    await expect(scopePanel.getByText('✓ Acknowledged').first()).toBeVisible();

    // Issue 6: Conflict resolution survives a full browser reload
    await page.waitForTimeout(450); // wait for debounced localStore save
    await page.reload();
    await expect(page.getByTestId('conflict-detector-panel').getByText('Resolved (Statement A)')).toBeVisible();

    // Feature 3: Professional PDF Export triggers a real .pdf download
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-pdf').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^briefready-v1-\d{4}-\d{2}-\d{2}\.pdf$/);
  });

  test('Cloud Sync, Client Live Workspace, Approval Workflow, and Device Pairing work end-to-end', async ({ page }) => {
    // Mock cloud project API with in-memory state in Playwright route handler
    let savedProject = null;
    const ownerToken = 'O'.repeat(43);
    const clientToken = 'C'.repeat(43);

    await page.route('**/api/health', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          status: 'ok',
          version: '1.0.0',
          database: { available: true },
          ai: { configured: false, available: false, provider: null },
          questionnaires: { available: true },
          cloudProjects: { available: true },
        }),
      })
    );

    await page.route('**/api/projects', async (route) => {
      const body = route.request().postDataJSON();
      savedProject = {
        id: 'proj-1',
        title: body.title,
        latestVersion: 1,
        approvalStatus: 'draft',
        approvedVersion: null,
        chain: body.chain,
        privateNotes: body.privateNotes || '',
        progressUpdates: body.progressUpdates || [],
        clientAnswers: [],
        ownerUnreadEvents: 0,
        approvals: [],
        pairedDevices: [],
        pendingPairings: [],
        accessRole: 'owner',
        updatedAt: new Date().toISOString(),
      };
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ ownerToken, clientToken, project: savedProject }),
      });
    });

    await page.route(`**/api/projects/owner/${ownerToken}/request-approval`, (route) => {
      savedProject.approvalStatus = 'pending_approval';
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ project: savedProject }),
      });
    });

    await page.route(`**/api/projects/owner/${ownerToken}/pair/start`, (route) =>
      route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ pairId: 'pair-1', code: '482913', expiresAt: new Date(Date.now() + 300000).toISOString() }),
      })
    );

    await page.route(`**/api/workspace/${clientToken}`, (route) => {
      const latest = savedProject.chain.versions[savedProject.chain.versions.length - 1];
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          workspace: {
            id: savedProject.id,
            title: savedProject.title,
            latestVersion: savedProject.latestVersion,
            approvalStatus: savedProject.approvalStatus,
            approvedVersion: savedProject.approvedVersion,
            staleApproval: false,
            latestSnapshot: latest,
            versionCount: 1,
            progressUpdates: savedProject.progressUpdates,
            clientAnswers: savedProject.clientAnswers,
            approvals: savedProject.approvals,
          },
        }),
      });
    });

    await page.route(`**/api/workspace/${clientToken}/approval`, (route) => {
      const body = route.request().postDataJSON();
      const ev = {
        id: 'ev-1',
        versionNumber: savedProject.latestVersion,
        decision: body.decision,
        clientName: body.clientName,
        comment: body.comment,
        createdAt: new Date().toISOString(),
      };
      savedProject.approvals = [ev];
      savedProject.approvalStatus = body.decision === 'acknowledged' ? 'approved' : 'clarification_requested';
      savedProject.approvedVersion = savedProject.latestVersion;
      const latest = savedProject.chain.versions[savedProject.chain.versions.length - 1];
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({
          event: ev,
          workspace: {
            id: savedProject.id,
            title: savedProject.title,
            latestVersion: savedProject.latestVersion,
            approvalStatus: savedProject.approvalStatus,
            approvedVersion: savedProject.approvedVersion,
            staleApproval: false,
            latestSnapshot: latest,
            versionCount: 1,
            progressUpdates: savedProject.progressUpdates,
            clientAnswers: savedProject.clientAnswers,
            approvals: savedProject.approvals,
          },
        }),
      });
    });

    await page.goto('/');
    await page.getByRole('button', { name: 'Online Store Partial Spec' }).click();

    // Feature 5: Enable Cloud Sync
    await page.getByTestId('enable-cloud-sync-btn').click();
    await expect(page.getByTestId('client-workspace-url')).toHaveValue(new RegExp(`/workspace/${clientToken}$`));

    // Feature 4: Request Client Approval
    await page.getByTestId('request-approval-btn').click();
    await expect(page.getByTestId('owner-approval-status')).toContainText('Pending client approval');

    // Top-bar Connect Device button opens modal and generates QR + 6-digit code, Join with Code links to /pair
    await expect(page.getByTestId('header-join-device-btn')).toHaveAttribute('href', '/pair');
    await page.getByTestId('header-connect-device-btn').click();
    await expect(page.getByTestId('connect-device-modal')).toBeVisible();
    await page.getByTestId('modal-generate-pair-btn').click();
    await expect(page.getByTestId('modal-pair-code')).toHaveText('482913');
    await page.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByTestId('connect-device-modal')).toHaveCount(0);

    // Feature 7: Generate QR & 6-digit pairing code
    await page.getByTestId('generate-pair-code-btn').click();
    await expect(page.getByTestId('generated-pair-code')).toHaveText('482913');

    // Issue 8: Disconnect this device clears local browser credentials without calling DELETE
    let deleteCalled = false;
    await page.route(`**/api/projects/owner/${ownerToken}`, (route) => {
      if (route.request().method() === 'DELETE') deleteCalled = true;
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ deleted: true }) });
    });
    await page.getByTestId('cloud-disconnect-btn').click();
    await page.getByTestId('cloud-disconnect-confirm-btn').click();
    await expect(page.getByTestId('enable-cloud-sync-btn')).toBeVisible();
    expect(deleteCalled).toBe(false);

    // Feature 6: Open Client Live Workspace and approve Version 1
    await page.goto(`/workspace/${clientToken}`);
    await expect(page.getByTestId('workspace-status-badge')).toContainText('Awaiting your review');
    await page.locator('#approval-client-name').fill('Jordan Lee');
    await page.getByTestId('approve-brief-btn').click();
    await expect(page.getByTestId('workspace-status-badge')).toContainText('Approved');
  });
});
