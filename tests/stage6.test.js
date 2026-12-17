import { describe, expect, it } from 'vitest';
import { analyzeRequest } from '../src/engine/extractor.js';
import { validateItems } from '../src/engine/validator.js';
import {
  MAX_REQUEST_DRAFT_CHARS,
  REQUEST_DRAFT_KEY,
  clearRequestDraft,
  readRequestDraft,
  writeRequestDraft,
} from '../src/engine/requestDraft.js';
import { FLUSH_KEY, createLocalStore } from '../src/engine/localStore.js';

const decision = (text, key) => analyzeRequest(text).decisions.find((d) => d.key === key);

describe('Stage 6: hyphenated page counts ("5-page website")', () => {
  it('a digit joined by a hyphen is an explicit page or screen count, quoted exactly', () => {
    for (const [text, quote] of [
      ['Just a 5-page brochure website: Home, About, Services, Gallery, Contact.', '5-page'],
      ['We want a 12-screen mobile app for iOS.', '12-screen'],
    ]) {
      const d = decision(text, 'pageCount');
      expect(d.status).toBe('Confirmed');
      const item = analyzeRequest(text).items.find((i) => i.decisionKey === 'pageCount' && i.quote);
      expect(item.quote).toBe(quote);
      expect(text.includes(item.quote)).toBe(true);
    }
  });
  it('hedged hyphenated counts stay unconfirmed, and "one-page" keeps its own rule', () => {
    expect(decision('Maybe a 5-page website.', 'pageCount').status).not.toBe('Confirmed');
    expect(decision('Around 5-page site for a bakery.', 'pageCount').status).not.toBe('Confirmed');
    const one = analyzeRequest('We need a one-page website.').items.find((i) => i.decisionKey === 'pageCount' && i.quote);
    expect(one.quote).toBe('one-page');
    expect(one.note).toBe('A single-page site was requested.');
  });
  it('words with a hyphen are not counts ("multi-page", "landing-page")', () => {
    expect(decision('A multi-page website for our bakery.', 'pageCount').status).not.toBe('Confirmed');
    expect(decision('A landing-page style website.', 'pageCount').status).not.toBe('Confirmed');
  });
  it('every quote still passes the validator', () => {
    const text = 'We need a 5-page website with a contact form. Budget $3000.';
    const { items } = analyzeRequest(text);
    const res = validateItems(text, items);
    expect(res.stats.failedQuotes).toBe(0);
    expect(res.items.some((i) => i.decisionKey === 'pageCount' && i.quote === '5-page' && i.verified)).toBe(true);
  });
});

function fakeWindow() {
  const m = new Map();
  return {
    sessionStorage: {
      getItem: (k) => (m.has(k) ? m.get(k) : null),
      setItem: (k, v) => m.set(k, String(v)),
      removeItem: (k) => m.delete(k),
    },
    map: m,
  };
}

describe('Stage 6: the typed request survives a refresh (sessionStorage only)', () => {
  it('writes, reads and clears under one key', () => {
    const w = fakeWindow();
    writeRequestDraft('We need a website.', w);
    expect(w.map.get(REQUEST_DRAFT_KEY)).toBe('We need a website.');
    expect(readRequestDraft(w)).toBe('We need a website.');
    clearRequestDraft(w);
    expect(readRequestDraft(w)).toBe('');
  });
  it('an empty or blank request removes the draft; an oversized one is not kept', () => {
    const w = fakeWindow();
    writeRequestDraft('x', w);
    writeRequestDraft('   ', w);
    expect(w.map.has(REQUEST_DRAFT_KEY)).toBe(false);
    writeRequestDraft('a'.repeat(MAX_REQUEST_DRAFT_CHARS + 1), w);
    expect(w.map.has(REQUEST_DRAFT_KEY)).toBe(false);
  });
  it('blocked or failing storage never throws', () => {
    const throwing = { get sessionStorage() { throw new Error('SecurityError'); } };
    expect(() => writeRequestDraft('x', throwing)).not.toThrow();
    expect(readRequestDraft(throwing)).toBe('');
    const full = { sessionStorage: { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('QuotaExceeded'); }, removeItem: () => {} } };
    expect(() => writeRequestDraft('x', full)).not.toThrow();
    expect(readRequestDraft(full)).toBe('');
    expect(readRequestDraft(undefined)).toBe('');
  });
});

describe('Stage 6: last-chance flush of the reply loop (pagehide / visibilitychange)', () => {
  const lsFake = () => {
    const m = new Map();
    return { m, getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
  };

  it('a synchronous flush is written at once and is what the next page load reads', async () => {
    const ls = lsFake();
    const store = createLocalStore({ indexedDB: null, localStorage: ls });
    await store.save({ v: 'older' });
    expect(store.saveSync({ v: 'newest' })).toEqual({ ok: true, backend: 'localStorage' });
    expect(JSON.parse(ls.m.get(FLUSH_KEY))).toEqual({ v: 'newest' }); // no await needed
    const next = createLocalStore({ indexedDB: null, localStorage: ls }); // the reloaded page
    expect((await next.load()).data).toEqual({ v: 'newest' });
  });

  it('an older save finishing after the flush does not remove it; a newer save does', async () => {
    const ls = lsFake();
    const store = createLocalStore({ indexedDB: null, localStorage: ls });
    const inFlight = store.save({ v: 'older' });
    store.saveSync({ v: 'newest' });
    await inFlight;
    expect(ls.m.has(FLUSH_KEY)).toBe(true);
    expect((await store.load()).data).toEqual({ v: 'newest' });
    await store.save({ v: 'after-return' });
    expect(ls.m.has(FLUSH_KEY)).toBe(false);
    expect((await store.load()).data).toEqual({ v: 'after-return' });
  });

  it('after a reload, the first successful save replaces the flushed copy; clear removes it', async () => {
    const ls = lsFake();
    createLocalStore({ indexedDB: null, localStorage: ls }).saveSync({ v: 'flushed' });
    const next = createLocalStore({ indexedDB: null, localStorage: ls });
    expect((await next.load()).flushed).toBe(true);
    await next.save({ v: 'restored' });
    expect(ls.m.has(FLUSH_KEY)).toBe(false);
    next.saveSync({ v: 'again' });
    await next.clear();
    expect(ls.m.has(FLUSH_KEY)).toBe(false);
    expect((await next.load()).data).toBeNull();
  });

  it('a full or missing localStorage makes the flush report failure, never throw', () => {
    const full = { getItem: () => null, setItem: () => { const e = new Error('full'); e.name = 'QuotaExceededError'; throw e; }, removeItem: () => {} };
    expect(createLocalStore({ indexedDB: null, localStorage: full }).saveSync({ v: 1 })).toEqual({ ok: false, error: 'full' });
    expect(createLocalStore({ indexedDB: null, localStorage: null }).saveSync({ v: 1 })).toEqual({ ok: false, error: 'unavailable' });
  });
});
