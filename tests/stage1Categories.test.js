import { describe, expect, it } from 'vitest';
import { analyzeRequest } from '../src/engine/extractor.js';

// Stage 1 category rules. Every sentence here was written for this file (none is in
// benchmark/dataset.json), so these tests check the category, not a memorised string.
const decision = (text, key) => analyzeRequest(text).decisions.find((d) => d.key === key);

describe('Users & roles categories', () => {
  it.each([
    ['Tutors and parents need separate logins.', 'parents need separate logins'],
    ['Sellers have their own accounts on the marketplace.', 'Sellers have their own accounts'],
    ['Editor and moderator roles are needed.', 'moderator roles'],
    ['Riders sign in with Google.', 'Riders sign in'],
    ['Tenants can pay rent online.', 'Tenants can pay rent online'],
    ['Teachers upload grades; the manager should approve leave requests.', 'manager should approve leave requests'],
    ['Buyers check out as guests.', 'Buyers check out as guests'],
    ['The portal is read-only for all users.', 'read-only for all users'],
  ])('"%s" confirms Users & roles', (text, expectedPart) => {
    const d = decision(text, 'usersRoles');
    expect(d.status).toBe('Confirmed');
    expect(text).toContain(d.quote);
    expect(d.quote.toLowerCase()).toContain(expectedPart.toLowerCase());
  });

  it.each([
    'Our volunteers will write all the blog posts.',
    'Our staff will provide the photos.',
    'We want a website for our customers.',
    'Members of our team will send the logo.',
  ])('"%s" (who does the project work, or a bare audience) does not confirm Users & roles', (text) => {
    expect(decision(text, 'usersRoles').status).toBe('Missing');
  });

  it('a role asked about in a question is not confirmed', () => {
    expect(decision('Should admins have separate accounts?', 'usersRoles').status).toBe('Missing');
  });
});

const features = (text) =>
  analyzeRequest(text).items.filter((i) => i.label === 'Confirmed' && i.category === 'feature').map((i) => i.quote);

describe('Feature categories', () => {
  it.each([
    ['A pet shop site with price filters and a gift button.', ['price filters', 'gift button']],
    ['Members earn reward points and leave reviews.', ['reward points']],
    ['We want a portal so tenants can report repairs.', ['report repairs']],
    ['Build a tool to schedule staff shifts.', ['schedule staff shifts']],
    ['Teachers can upload homework and parents view grades.', ['upload homework and parents view grades']],
  ])('"%s" lists its features', (text, expected) => {
    const got = features(text);
    for (const e of expected) expect(got.some((g) => g.toLowerCase().includes(e.toLowerCase()) || e.toLowerCase().includes(g.toLowerCase()))).toBe(true);
    for (const g of got) expect(text).toContain(g);
  });

  it('a feature phrase that only describes the product is not a feature', () => {
    expect(features('A meal tracking app for runners.')).toEqual([]);
  });

  it('"checkout" used as a verb is not a feature', () => {
    expect(features('Shoppers can browse; users checkout as guests.')).not.toContain('checkout');
  });

  it('the deliverable itself is not also listed as a feature', () => {
    expect(features('Admin panel for our clinic so staff can update opening hours.')).not.toContain('Admin panel');
  });

  it('negated and hedged features are still dropped', () => {
    expect(features('No gift button. Maybe price filters later.')).toEqual([]);
  });
});

describe('Deliverable categories', () => {
  it.each([
    ['Need an app for our bakery, nothing big.', 'app for our bakery'],
    ['Looking for a store for my handmade candles.', 'store for my handmade'],
    ['Meditation timer app, Android first.', 'Meditation timer app'],
    ['We want a simple Webflow shop.', 'simple Webflow shop'],
    ['A single-page website for the wedding.', 'website'],
    ['Want a clean site for the band.', 'site'],
  ])('"%s" confirms the deliverable', (text, expected) => {
    const d = decision(text, 'deliverable');
    expect(d.status).toBe('Confirmed');
    expect(d.quote.toLowerCase()).toContain(expected.toLowerCase());
  });

  it('"our app launch" alone is not a deliverable', () => {
    expect(decision('Timing depends on our app launch.', 'deliverable').status).toBe('Missing');
  });

  it('a single-page request also settles the page count', () => {
    expect(decision('We need a one-page site.', 'pageCount').status).toBe('Confirmed');
    expect(decision('A single-page website for the wedding.', 'pageCount').quote).toBe('single-page');
  });
});

describe('Indian budget notation', () => {
  it.each([
    ['Budget Rs. 75,000.', 'Rs. 75,000'],
    ['Budget is Rs 2,50,000 for everything.', 'Rs 2,50,000'],
    ['We can spend 2 lakh.', '2 lakh'],
    ['Total 1.2 crore INR.', '1.2 crore INR'],
    ['Cost is 8000 rupees.', '8000 rupees'],
    ['Price ₹40,000 max.', '₹40,000'],
  ])('"%s" confirms the budget', (text, expected) => {
    const d = decision(text, 'budget');
    expect(d.status).toBe('Confirmed');
    expect(d.quote).toContain(expected);
  });

  it('approximate rupee budgets are Unclear', () => {
    expect(decision('Budget around 3 lakh.', 'budget').status).toBe('Missing');
  });
});
