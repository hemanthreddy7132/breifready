import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyzeRequest } from '../src/engine/extractor.js';
import { buildBriefOutputs, formatQuestionsAsText } from '../src/engine/briefBuilder.js';
import { SAMPLE_REQUESTS } from '../src/data/sampleRequests.js';

function questionsFor(text) {
  const analysis = analyzeRequest(text);
  return buildBriefOutputs(analysis.items, analysis.decisions).questions;
}

function assertOnePerDecision(questions, label) {
  const keys = questions.map((q) => q.decisionKey).filter(Boolean);
  assert.equal(new Set(keys).size, keys.length, `${label}: duplicate decision in ${JSON.stringify(keys)}`);
}

test('"Build a modern website quickly" gives one design question and one deadline question', () => {
  const questions = questionsFor('Build a modern website quickly');

  const design = questions.filter((q) => q.decisionKey === 'designStyle');
  const deadline = questions.filter((q) => q.decisionKey === 'deadline');
  assert.equal(design.length, 1);
  assert.equal(deadline.length, 1);

  assert.match(design[0].question, /"modern"/);
  assert.match(design[0].question, /brand guidelines|Figma|reference/i);
  assert.match(deadline[0].question, /"quickly"/);
  assert.match(deadline[0].question, /launch date|weeks/i);

  const text = formatQuestionsAsText(questions);
  assert.match(text, /\[re: "modern"\]/);
  assert.match(text, /\[re: "quickly"\]/);
  assertOnePerDecision(questions, 'modern website quickly');
});

test('no two questions share the same decision (samples and edge cases)', () => {
  const inputs = [
    ...SAMPLE_REQUESTS.map((s) => [s.name, s.text]),
    ['ASAP + quickly + soon', 'Need a website ASAP, built quickly, launch soon.'],
    ['cheap + affordable', 'Make it cheap and affordable, a web app for our team.'],
    ['few + maybe pages', 'A few pages, maybe 5 pages, for our bakery website.'],
    ['empty', ''],
  ];
  for (const [label, text] of inputs) {
    assertOnePerDecision(questionsFor(text), label);
  }
});

test('vague words merge into the decision they belong to', () => {
  const q = questionsFor('We want a cheap, affordable website with a few pages, needed ASAP and quickly.');
  const byKey = (k) => q.filter((x) => x.decisionKey === k);

  assert.equal(byKey('budget').length, 1);
  assert.deepEqual(byKey('budget')[0].quotes, ['cheap', 'affordable']);
  assert.match(byKey('budget')[0].question, /budget/i);

  assert.equal(byKey('pageCount').length, 1);
  assert.deepEqual(byKey('pageCount')[0].quotes, ['a few pages']);

  assert.equal(byKey('deadline').length, 1);
  assert.deepEqual(byKey('deadline')[0].quotes, ['ASAP', 'quickly']);
  assert.match(formatQuestionsAsText(q), /\[re: "ASAP", "quickly"\]/);
});

test('a vague word on a confirmed decision still gets exactly one question', () => {
  const store = SAMPLE_REQUESTS.find((s) => s.id === 'sample-store').text;
  const q = questionsFor(store).filter((x) => x.decisionKey === 'featureList');
  assert.equal(q.length, 1);
  assert.match(q[0].question, /"simple"/);
});

test('priorities: high blocks work, medium shapes it, hosting is low-medium; sorted high first', () => {
  const q = questionsFor('Need an analytics dashboard. Make it modern.');
  const priorityOf = (k) => q.find((x) => x.decisionKey === k)?.priority;

  for (const k of ['platform', 'pageCount', 'featureList', 'deadline', 'budget', 'contentSupply', 'definitionOfDone']) {
    assert.equal(priorityOf(k), 'high', k);
  }
  for (const k of ['designStyle', 'usersRoles', 'revisions']) {
    assert.equal(priorityOf(k), 'medium', k);
  }
  assert.equal(priorityOf('hostingDomain'), 'low-medium');

  const rank = { high: 0, medium: 1, 'low-medium': 2, low: 3 };
  const ranks = q.map((x) => rank[x.priority]);
  assert.deepEqual(ranks, [...ranks].sort((a, b) => a - b));
  assert.ok(!q.some((x) => x.priority === 'blocking'));
});

test('users/roles is asked only when the deliverable suggests logins or accounts', () => {
  const site = questionsFor('We need a modern website for our bakery, user-friendly please.');
  assert.ok(!site.some((x) => x.decisionKey === 'usersRoles'), 'plain website should not ask about roles');

  const dashboard = questionsFor('We need an analytics dashboard for our sales team.');
  assert.ok(dashboard.some((x) => x.decisionKey === 'usersRoles'), 'dashboard should ask about roles');

  const loginFeature = questionsFor('We need a website with user login for members.');
  assert.ok(loginFeature.some((x) => x.decisionKey === 'usersRoles'), 'login feature should ask about roles');
});

test('"fast" merges into the deadline question and asks about both launch date and page-load speed', () => {
  const q = questionsFor('We need a fast website for our bakery.');
  const deadline = q.filter((x) => x.decisionKey === 'deadline');
  assert.equal(deadline.length, 1);
  assert.deepEqual(deadline[0].quotes, ['fast']);
  assert.match(deadline[0].question, /launch date/i);
  assert.match(deadline[0].question, /page-load speed/i);
  assert.match(formatQuestionsAsText(q), /\[re: "fast"\]/);
  assertOnePerDecision(q, 'fast website');

  // With a confirmed deadline, "fast" still gets one question covering both meanings.
  const dated = questionsFor('We need a fast website by June 15, 2027.');
  const datedDeadline = dated.filter((x) => x.decisionKey === 'deadline');
  assert.equal(datedDeadline.length, 1);
  assert.match(datedDeadline[0].question, /launch date/i);
  assert.match(datedDeadline[0].question, /page-speed/i);
});

test('"user-friendly", "intuitive" and "easy to use" merge into the single design question', () => {
  const q = questionsFor('We need a modern website that is user-friendly, intuitive and easy to use.');
  const design = q.filter((x) => x.decisionKey === 'designStyle');
  assert.equal(design.length, 1);
  assert.deepEqual(design[0].quotes, ['modern', 'user-friendly', 'intuitive', 'easy to use']);
  assert.ok(!q.some((x) => x.decisionKey === 'usersRoles'), 'usability words must not create a users/roles question');
  assertOnePerDecision(q, 'usability words');
});

test('the fully settled sample still has no questions', () => {
  const full = SAMPLE_REQUESTS.find((s) => s.id === 'sample-complete').text;
  assert.deepEqual(questionsFor(full), []);
});
