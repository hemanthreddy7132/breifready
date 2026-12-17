import { describe, expect, it } from 'vitest';
import { analyzeRequest } from '../src/engine/extractor.js';
import { buildBriefOutputs } from '../src/engine/briefBuilder.js';
import { buildExport, exportFileName, formatExportMarkdown, formatExportText } from '../src/engine/exportBrief.js';

const NOW = new Date('2027-01-15T10:00:00Z');
const outputs = {
  briefFields: [
    { label: 'Project type', value: 'Online store' },
    { label: 'Payments', value: 'Stripe *and* PayPal | cards' },
  ],
  checklist: [
    { text: 'Product catalogue', quote: 'sell around 40 products', done: false },
    { text: 'Checkout', quote: '', done: true },
  ],
  questions: [
    { question: 'What is the launch date?', priority: 'blocking', quotes: ['ASAP'] },
    { question: 'Who writes the copy?', priority: 'medium' },
  ],
};

describe('export', () => {
  it('Markdown has the three sections, checklist boxes, priorities and quotes', () => {
    const md = formatExportMarkdown(outputs, NOW);
    expect(md).toContain('# Project brief');
    expect(md).toContain('Exported from BriefReady on 2027-01-15');
    expect(md).toContain('## Draft brief\n\n- **Project type:** Online store');
    expect(md).toContain('- **Payments:** Stripe \\*and\\* PayPal \\| cards'); // user text cannot break the Markdown
    expect(md).toContain('## Deliverables checklist\n\n- [ ] Product catalogue — client: “sell around 40 products”\n- [x] Checkout');
    expect(md).toContain('## Questions for the client\n\n1. **BLOCKING** What is the launch date?\n   - re: “ASAP”\n2. **MEDIUM** Who writes the copy?');
    expect(md.endsWith('\n')).toBe(true);
  });

  it('plain text has the same content with the existing copy formats', () => {
    const txt = formatExportText(outputs, NOW);
    expect(txt).toContain('PROJECT BRIEF (Confirmed Details Only)\n====================================\nProject type: Online store');
    expect(txt).toContain('[ ] Product catalogue (Quote: "sell around 40 products")');
    expect(txt).toContain('[x] Checkout');
    expect(txt).toContain('1. [BLOCKING] What is the launch date? [re: "ASAP"]');
    expect(txt).not.toMatch(/[*#]{2}/);
  });

  it('empty outputs still export clear placeholder lines', () => {
    const md = formatExportMarkdown({}, NOW);
    expect(md).toContain('No confirmed details yet.');
    expect(md).toContain('No confirmed deliverables yet');
    expect(md).toContain('No open questions for the client.');
    expect(formatExportText({}, NOW)).toContain('No open questions for the client.');
  });

  it('file names and types', () => {
    expect(exportFileName('markdown', NOW)).toBe('briefready-brief-2027-01-15.md');
    expect(exportFileName('text', NOW)).toBe('briefready-brief-2027-01-15.txt');
    expect(buildExport(outputs, 'markdown', NOW).mimeType).toBe('text/markdown;charset=utf-8');
    expect(buildExport(outputs, 'text', NOW).mimeType).toBe('text/plain;charset=utf-8');
  });

  it('works on a real review: every checklist quote in the export is in the request', () => {
    const request = 'We need an online store to sell around 40 handmade candles. Customers pay by card. Launch before Christmas.';
    const analysis = analyzeRequest(request);
    const real = buildBriefOutputs(analysis.items, analysis.decisions);
    expect(real.checklist.length).toBeGreaterThan(0);
    const md = formatExportMarkdown(real, NOW);
    for (const c of real.checklist) if (c.quote) expect(request).toContain(c.quote);
    expect(md.split('## ').length).toBe(4);
  });
});
