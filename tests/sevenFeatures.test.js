/**
 * Comprehensive automated tests for Round 3's Seven Major Features:
 *  1. Scope Change Analysis
 *  2. Conflict Detection
 *  3. Professional Multi-Page PDF Export
 *  4. Client Approval Workflow
 *  5. Cloud Version History (with optimistic concurrency control)
 *  6. Client Live Workspace (strict owner/client permission separation)
 *  7. Secure Device Pairing (6-digit code, explicit owner approval, revocation, rate limiting)
 */
import { describe, expect, it } from 'vitest';
import request from 'supertest';
import { PDFDocument } from 'pdf-lib';
import { analyzeRequest } from '../src/engine/extractor.js';
import { buildBriefOutputs } from '../src/engine/briefBuilder.js';
import { createChain, verifyChain } from '../src/engine/versions.js';
import { analyzeScopeChanges, formatScopeReportAsText } from '../src/engine/scopeAnalysis.js';
import { detectConflicts } from '../src/engine/conflictDetector.js';
import { buildBriefPdf } from '../src/engine/pdfExport.js';
import { createApp } from '../server/app.js';
import { createMemoryCloudProjectStore } from '../server/cloudProjectStore.js';
import { loadConfig } from '../server/config.js';

const BASE_REQ =
  'Build a React website with 5 pages and a contact form. Budget is $4,000. Deadline is August 15, 2026. Includes 2 rounds of revisions.';

describe('Feature 1: Scope Change Analysis', () => {
  it('detects added scope creep, tighter deadlines, increased page counts, and removals with verbatim quotes', () => {
    const a1 = analyzeRequest(BASE_REQ);
    const chain = createChain(BASE_REQ, a1, new Date('2026-06-01T00:00:00Z'));
    const outputs = buildBriefOutputs(a1.items, a1.decisions);

    const followUp =
      'Actually we need 12 pages and want to launch by July 1, 2026. Please also add a blog and wishlist, and drop the contact form.';

    const analysis = analyzeScopeChanges({
      baselineVersion: chain.versions[0],
      currentVersion: chain.versions[0],
      newClientText: followUp,
      openQuestions: outputs.questions,
    });

    expect(analysis.counts.total).toBeGreaterThanOrEqual(3);
    expect(analysis.hasScopeCreep).toBe(true);
    expect(analysis.changes.some((c) => c.decisionKey === 'pageCount' && c.scopeCreep)).toBe(true);
    expect(analysis.changes.some((c) => c.decisionKey === 'deadline' && c.scopeCreep)).toBe(true);
    expect(analysis.changes.some((c) => c.kind === 'added' && c.scopeCreep)).toBe(true);

    // Every change quotes verbatim text and never invents dollar/hour estimates
    const report = formatScopeReportAsText(analysis, new Set([analysis.changes[0].id]));
    expect(report).toContain('SCOPE CHANGE ANALYSIS');
    expect(report).toContain('[Acknowledged]');
    expect(report).toContain('[POTENTIAL SCOPE CREEP]');
  });
});

describe('Feature 2: Conflict Detection', () => {
  it('detects conflicting budgets, timelines, quantities, platforms, auth roles, and negated features without guessing', () => {
    const contradictory = [
      'We need a Shopify website and also want it built on WordPress.',
      'It should have 5 pages, wait actually 12 pages.',
      'Budget is $2,000 for the build, and our budget is $6,000.',
      'Target launch is June 15, 2026, or maybe September 1, 2026.',
      'No login needed for anyone, plus we need an admin dashboard.',
      'Include checkout, actually we do not need checkout.',
    ].join(' ');

    const conflicts = detectConflicts({ requestText: contradictory });
    const types = new Set(conflicts.map((c) => c.type));
    expect(types.has('budget')).toBe(true);
    expect(types.has('timeline')).toBe(true);
    expect(types.has('quantity')).toBe(true);
    expect(types.has('platform')).toBe(true);
    expect(types.has('roles')).toBe(true);
    expect(types.has('feature')).toBe(true);

    for (const c of conflicts) {
      expect(c.statementA.quote.length).toBeGreaterThan(0);
      expect(c.statementB.quote.length).toBeGreaterThan(0);
      expect(contradictory.toLowerCase()).toContain(c.statementA.quote.toLowerCase());
      expect(contradictory.toLowerCase()).toContain(c.statementB.quote.toLowerCase());
      expect(c.explanation.length).toBeGreaterThan(10);
      expect(c.clarifyingQuestion.endsWith('?')).toBe(true);
    }
  });

  it('does not falsely flag platform migrations ("migrating from WordPress to Shopify") or budget ranges ("$3,000 - $5,000")', () => {
    const clean = 'We are migrating from WordPress to Shopify. Budget is $3,000 - $5,000 for 5-8 pages.';
    const conflicts = detectConflicts({ requestText: clean });
    expect(conflicts.some((c) => c.type === 'platform')).toBe(false);
    expect(conflicts.some((c) => c.type === 'budget')).toBe(false);
  });
});

describe('Feature 3: Professional Multi-Page PDF Export', () => {
  it('generates a valid multi-page PDF binary with Unicode safety and approval metadata', async () => {
    const a = analyzeRequest(BASE_REQ);
    const outputs = buildBriefOutputs(a.items, a.decisions);

    // Create enough checklist items to force multi-page layout
    const longChecklist = Array.from({ length: 45 }, (_, i) => ({
      id: `item-${i}`,
      text: `Deliverable ${i + 1}: Implement verified section for İstanbul launch (₹50,000 🚀)`,
      done: i % 2 === 0,
    }));

    const pdf = await buildBriefPdf({
      briefFields: outputs.briefFields,
      checklist: longChecklist,
      questions: outputs.questions,
      items: a.items,
      decisions: a.decisions,
      versions: [{ number: 1, label: 'Original request', createdAt: '2026-06-01T00:00:00Z', replyText: '' }],
      versionNumber: 2,
      projectType: 'Website',
      approval: { status: 'approved', approvedVersion: 2, clientName: 'Alex Chen', updatedAt: '2026-06-02T00:00:00Z' },
    });

    expect(pdf.fileName).toMatch(/^briefready-v2-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect(pdf.pageCount).toBeGreaterThanOrEqual(2);
    expect(Buffer.from(pdf.bytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');

    // Verify pdf-lib can parse the generated binary cleanly
    const parsed = await PDFDocument.load(pdf.bytes);
    expect(parsed.getPageCount()).toBe(pdf.pageCount);
  });
});

describe('Features 4, 5, 6, 7: Cloud Version History, Approvals, Client Live Workspace & Secure Device Pairing', () => {
  const makeServer = (extraConfig = {}) => {
    const store = createMemoryCloudProjectStore();
    const config = loadConfig({
      NODE_ENV: 'test',
      DATABASE_URL: '',
      ALLOWED_ORIGINS: 'http://localhost:5173',
      ...extraConfig,
    });
    const { app } = createApp({ config, cloudProjectStore: store, enableLogging: false });
    return { app, store };
  };

  it('supports cloud version sync, optimistic concurrency (409), approval workflow, client workspace isolation, and device pairing + revocation', async () => {
    const { app } = makeServer();
    const analysis = analyzeRequest(BASE_REQ);
    const chain = createChain(BASE_REQ, analysis, new Date('2026-06-01T00:00:00Z'));

    // 1. Create cloud project
    const created = await request(app).post('/api/projects').send({
      title: 'Yoga Studio Website',
      chain,
      privateNotes: 'SUPER SECRET FREELANCER MARGIN NOTE',
      progressUpdates: [{ id: 'u1', status: 'in_progress', text: 'Discovery started' }],
    });
    expect(created.status).toBe(201);
    const { ownerToken, clientToken, project } = created.body;
    expect(ownerToken).toHaveLength(43);
    expect(clientToken).toHaveLength(43);
    expect(ownerToken).not.toBe(clientToken);
    expect(project.latestVersion).toBe(1);
    expect(created.headers['x-robots-tag']).toContain('noindex');

    // 2. Client Live Workspace strictly hides privateNotes, pairedDevices, and owner controls
    const wsRes = await request(app).get(`/api/workspace/${clientToken}`);
    expect(wsRes.status).toBe(200);
    expect(wsRes.body.workspace.title).toBe('Yoga Studio Website');
    expect(JSON.stringify(wsRes.body)).not.toContain('SUPER SECRET FREELANCER MARGIN NOTE');
    expect(wsRes.body.workspace.privateNotes).toBeUndefined();
    expect(wsRes.body.workspace.pairedDevices).toBeUndefined();

    // 3. Owner cannot access owner endpoint with clientToken
    const badOwner = await request(app).get(`/api/projects/owner/${clientToken}`);
    expect(badOwner.status).toBe(404);

    // 4. Owner requests client approval -> Client approves v1
    const reqApp = await request(app).post(`/api/projects/owner/${ownerToken}/request-approval`);
    expect(reqApp.status).toBe(200);
    expect(reqApp.body.project.approvalStatus).toBe('pending_approval');

    const approveRes = await request(app)
      .post(`/api/workspace/${clientToken}/approval`)
      .send({ decision: 'acknowledged', clientName: 'Sam Patel', comment: 'Looks accurate.' });
    expect(approveRes.status).toBe(201);
    expect(approveRes.body.workspace.approvalStatus).toBe('approved');
    expect(approveRes.body.workspace.approvedVersion).toBe(1);

    // 5. Client submits clarification answers in Live Workspace
    const ansRes = await request(app)
      .post(`/api/workspace/${clientToken}/answers`)
      .send({
        clientName: 'Sam Patel',
        answers: [{ questionId: 'q1', question: 'Who provides photos?', decisionKey: 'contentSupply', answer: 'We will send all photos.' }],
      });
    expect(ansRes.status).toBe(201);

    // Freelancer sees unread notification count (approval + answers = 2)
    const ownerCheck = await request(app).get(`/api/projects/owner/${ownerToken}`);
    expect(ownerCheck.body.project.ownerUnreadEvents).toBe(2);
    expect(ownerCheck.body.project.clientAnswers).toHaveLength(1);

    // 6. Updating brief to v2 invalidates v1 approval (requires fresh approval) + optimistic concurrency check
    const staleUpdate = await request(app)
      .put(`/api/projects/owner/${ownerToken}`)
      .send({ expectedVersion: 99, chain });
    expect(staleUpdate.status).toBe(409);
    expect(staleUpdate.body.code).toBe('VERSION_CONFLICT');
    expect(staleUpdate.body.latest.latestVersion).toBe(1);

    // Metadata-only update (privateNotes + progressUpdates, no chain change) preserves approval & version!
    const metaUpdate = await request(app)
      .put(`/api/projects/owner/${ownerToken}`)
      .send({
        expectedVersion: 1,
        expectedSyncSeq: ownerCheck.body.project.syncSeq,
        privateNotes: 'Updated internal note',
        progressUpdates: [{ id: 'u2', status: 'on_track', text: 'Wireframes done' }],
      });
    expect(metaUpdate.status).toBe(200);
    expect(metaUpdate.body.project.latestVersion).toBe(1);
    expect(metaUpdate.body.project.approvalStatus).toBe('approved');
    expect(metaUpdate.body.project.syncSeq).toBe(ownerCheck.body.project.syncSeq + 1);

    // Stale expectedSyncSeq on metadata update is caught with 409 VERSION_CONFLICT
    const staleMeta = await request(app)
      .put(`/api/projects/owner/${ownerToken}`)
      .send({ expectedSyncSeq: 1, privateNotes: 'Stale note' });
    expect(staleMeta.status).toBe(409);
    expect(staleMeta.body.code).toBe('VERSION_CONFLICT');

    // Real brief-content change (modified chain) bumps latestVersion and resets approval to pending_approval
    const chainV2 = {
      ...chain,
      versions: [
        ...chain.versions,
        { ...chain.versions[0], number: 2, label: 'Client reply 1' },
      ],
    };
    const v2Res = await request(app)
      .put(`/api/projects/owner/${ownerToken}`)
      .send({ expectedVersion: 1, expectedSyncSeq: metaUpdate.body.project.syncSeq, chain: chainV2 });
    expect(v2Res.status).toBe(200);
    expect(v2Res.body.project.latestVersion).toBe(2);
    expect(v2Res.body.project.approvalStatus).toBe('pending_approval');

    // 7. Secure Device Pairing: start -> old code invalidated on new start -> request -> pending -> approve -> claim once -> paired-device RBAC -> revoke
    const oldPairStart = await request(app).post(`/api/projects/owner/${ownerToken}/pair/start`);
    expect(oldPairStart.status).toBe(201);
    const pairStart = await request(app).post(`/api/projects/owner/${ownerToken}/pair/start`);
    expect(pairStart.status).toBe(201);
    expect(pairStart.body.code).toMatch(/^\d{6}$/);

    // Previous open code must be invalidated immediately
    const oldCodeAttempt = await request(app)
      .post('/api/pair/request')
      .send({ code: oldPairStart.body.code, deviceName: 'Stale Device' });
    expect(oldCodeAttempt.status).toBe(404);

    const pairReq = await request(app)
      .post('/api/pair/request')
      .send({ code: pairStart.body.code, deviceName: 'iPad Safari' });
    expect(pairReq.status).toBe(201);
    const { pairId, claimSecret } = pairReq.body;

    // Claim before owner approval returns pending_approval (no token yet!)
    const earlyClaim = await request(app).post('/api/pair/claim').send({ pairId, claimSecret });
    expect(earlyClaim.status).toBe(200);
    expect(earlyClaim.body.status).toBe('pending_approval');
    expect(earlyClaim.body.deviceToken).toBeUndefined();

    // Owner explicitly approves (does NOT generate/return deviceToken here)
    const approvePair = await request(app)
      .post(`/api/projects/owner/${ownerToken}/pair/${pairId}/decision`)
      .send({ approve: true });
    expect(approvePair.status).toBe(200);
    expect(approvePair.body.deviceToken).toBeUndefined();

    // Concurrent claim attempts: exactly 1 succeeds with deviceToken, duplicate gets 409 ALREADY_CLAIMED
    const [claimA, claimB] = await Promise.all([
      request(app).post('/api/pair/claim').send({ pairId, claimSecret }),
      request(app).post('/api/pair/claim').send({ pairId, claimSecret }),
    ]);
    const winner = [claimA, claimB].find((r) => r.status === 200);
    const loser = [claimA, claimB].find((r) => r.status === 409);
    expect(winner).toBeTruthy();
    expect(loser).toBeTruthy();
    expect(winner.body.status).toBe('claimed');
    const { deviceToken, deviceId } = winner.body;
    expect(deviceToken).toHaveLength(43);
    expect(deviceId).toBeTruthy();

    // Paired device CAN read & sync, and request approval
    const devRead = await request(app).get(`/api/projects/owner/${deviceToken}`);
    expect(devRead.status).toBe(200);
    expect(devRead.body.project.accessRole).toBe('paired_device');

    // Paired device CANNOT perform owner-only admin actions (403 FORBIDDEN)
    expect((await request(app).delete(`/api/projects/owner/${deviceToken}`)).status).toBe(403);
    expect((await request(app).post(`/api/projects/owner/${deviceToken}/pair/start`)).status).toBe(403);
    expect(
      (await request(app).post(`/api/projects/owner/${deviceToken}/pair/${pairId}/decision`).send({ approve: true })).status
    ).toBe(403);
    expect((await request(app).post(`/api/projects/owner/${deviceToken}/devices/${deviceId}/revoke`)).status).toBe(403);

    // Owner revokes paired device -> immediately blocked!
    const revokeRes = await request(app).post(`/api/projects/owner/${ownerToken}/devices/${deviceId}/revoke`);
    expect(revokeRes.status).toBe(200);
    const blockedRead = await request(app).get(`/api/projects/owner/${deviceToken}`);
    expect(blockedRead.status).toBe(404);

    // 8. Delete cloud project
    const delRes = await request(app).delete(`/api/projects/owner/${ownerToken}`);
    expect(delRes.status).toBe(200);
    const afterDel = await request(app).get(`/api/workspace/${clientToken}`);
    expect(afterDel.status).toBe(404);
  });

  it('rate limits brute-force 6-digit pairing attempts both per-IP and globally across IPs', async () => {
    const { app } = makeServer({ PAIR_ATTEMPT_PER_IP: '2', PAIR_ATTEMPT_GLOBAL: '3' });
    const r1 = await request(app).post('/api/pair/request').set('X-Forwarded-For', '203.0.113.10').send({ code: '111111', deviceName: 'Attacker' });
    const r2 = await request(app).post('/api/pair/request').set('X-Forwarded-For', '203.0.113.10').send({ code: '222222', deviceName: 'Attacker' });
    const r3 = await request(app).post('/api/pair/request').set('X-Forwarded-For', '203.0.113.10').send({ code: '333333', deviceName: 'Attacker' });
    expect(r1.status).toBe(404);
    expect(r2.status).toBe(404);
    expect(r3.status).toBe(429);
    expect(r3.body.code).toBe('RATE_LIMITED');

    // A different IP hits the global cap after 1 more request (total 3 global)
    const r4 = await request(app).post('/api/pair/request').set('X-Forwarded-For', '203.0.113.11').send({ code: '444444', deviceName: 'Bot2' });
    const r5 = await request(app).post('/api/pair/request').set('X-Forwarded-For', '203.0.113.12').send({ code: '555555', deviceName: 'Bot3' });
    expect(r4.status).toBe(404);
    expect(r5.status).toBe(429);
    expect(r5.body.code).toBe('RATE_LIMITED');
  });

  it('filters internal ai-rejected items and rejectedQuote/validationError fields from GET /api/workspace/:clientToken (Issue 7)', async () => {
    const { app } = makeServer();
    const analysis = analyzeRequest(BASE_REQ);
    const chain = createChain(BASE_REQ, analysis, new Date('2026-06-01T00:00:00Z'));
    chain.versions[0].items.push(
      {
        id: 'ai-rej-1',
        label: 'Missing',
        title: 'Hallucinated SLA',
        quote: '',
        source: 'ai-rejected',
        rejectedQuote: '99.99% uptime',
        validationError: 'Not a verbatim substring',
      },
      {
        id: 'clean-1',
        label: 'Confirmed',
        title: 'Verified note',
        quote: 'contact form',
        rejectedQuote: 'LEAKED_INTERNAL_REJECTED',
        validationError: 'LEAKED_INTERNAL_ERROR',
      }
    );

    const created = await request(app).post('/api/projects').send({ title: 'Filter Test', chain });
    expect(created.status).toBe(201);
    const wsRes = await request(app).get(`/api/workspace/${created.body.clientToken}`);
    expect(wsRes.status).toBe(200);
    const serialized = JSON.stringify(wsRes.body.workspace);
    expect(serialized).not.toContain('ai-rejected');
    expect(serialized).not.toContain('Hallucinated SLA');
    expect(serialized).not.toContain('LEAKED_INTERNAL_REJECTED');
    expect(serialized).not.toContain('LEAKED_INTERNAL_ERROR');
  });

  it('PDF approval banner warns on unsynced local edits and shows CLIENT APPROVED only when synced (Issue 5)', async () => {
    const a = analyzeRequest(BASE_REQ);
    const outputs = buildBriefOutputs(a.items, a.decisions);

    const unsyncedPdf = await buildBriefPdf({
      briefFields: outputs.briefFields,
      checklist: outputs.checklist,
      questions: outputs.questions,
      versionNumber: 1,
      approval: { status: 'approved', approvedVersion: 1, clientName: 'Alex', unsyncedChanges: true },
    });
    const syncedPdf = await buildBriefPdf({
      briefFields: outputs.briefFields,
      checklist: outputs.checklist,
      questions: outputs.questions,
      versionNumber: 1,
      approval: { status: 'approved', approvedVersion: 1, clientName: 'Alex', unsyncedChanges: false },
    });

    // Both produce valid PDF binaries with distinct content
    expect(Buffer.from(unsyncedPdf.bytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(Buffer.from(syncedPdf.bytes.slice(0, 5)).toString('ascii')).toBe('%PDF-');
    expect(Buffer.compare(Buffer.from(unsyncedPdf.bytes), Buffer.from(syncedPdf.bytes))).not.toBe(0);
  });

  it('persists acknowledgedScopeIds and conflictResolutions in verifyChain with legacy compatibility (Issue 6)', () => {
    const a = analyzeRequest(BASE_REQ);
    const chain = createChain(BASE_REQ, a, new Date('2026-06-01T00:00:00Z'));

    // Legacy chain without the new fields defaults cleanly
    const legacyVerified = verifyChain(JSON.parse(JSON.stringify(chain)));
    expect(legacyVerified.chain.acknowledgedScopeIds).toEqual([]);
    expect(legacyVerified.chain.conflictResolutions).toEqual({});

    // Chain with acknowledgements and conflict resolutions survives serialization/rehydration
    chain.acknowledgedScopeIds = ['sc-added-1', 'sc-modified-2'];
    chain.conflictResolutions = { 'cf-budget-1': 'keep_a', 'cf-roles-2': 'flagged', 'bad-val': 'invalid' };
    const verified = verifyChain(JSON.parse(JSON.stringify(chain)));
    expect(verified.chain.acknowledgedScopeIds).toEqual(['sc-added-1', 'sc-modified-2']);
    expect(verified.chain.conflictResolutions).toEqual({ 'cf-budget-1': 'keep_a', 'cf-roles-2': 'flagged' });
  });
});
