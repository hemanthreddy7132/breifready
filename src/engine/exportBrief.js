import { formatBriefAsText, formatChecklistAsText, formatQuestionsAsText, questionQuotes } from './briefBuilder.js';

/**
 * One document with the brief, checklist and questions, as Markdown or plain text.
 * No dependencies: the browser downloads it from a Blob.
 */

// Characters that would start Markdown structure at the beginning of a line, or inline syntax.
const mdInline = (s) => String(s ?? '').replace(/\r?\n+/g, ' ').replace(/([\\`*_[\]<>|])/g, '\\$1');

function dateStamp(now) {
  return now.toISOString().slice(0, 10);
}

export function exportFileName(format, now = new Date()) {
  return `briefready-brief-${dateStamp(now)}.${format === 'markdown' ? 'md' : 'txt'}`;
}

export function formatExportMarkdown({ briefFields = [], checklist = [], questions = [] }, now = new Date()) {
  const lines = ['# Project brief', '', `_Exported from BriefReady on ${dateStamp(now)}. Confirmed details only; every fact quotes the client._`, ''];
  lines.push('## Draft brief', '');
  if (!briefFields.length) lines.push('No confirmed details yet.');
  for (const f of briefFields) lines.push(`- **${mdInline(f.label)}:** ${mdInline(f.value)}`);

  lines.push('', '## Deliverables checklist', '');
  if (!checklist.length) lines.push('No confirmed deliverables yet — confirm scope with the client first.');
  for (const c of checklist) {
    lines.push(`- [${c.done ? 'x' : ' '}] ${mdInline(c.text)}${c.quote ? ` — client: “${mdInline(c.quote)}”` : ''}`);
  }

  lines.push('', '## Questions for the client', '');
  if (!questions.length) lines.push('No open questions for the client.');
  questions.forEach((q, i) => {
    const quotes = questionQuotes(q);
    lines.push(`${i + 1}. **${String(q.priority || 'medium').toUpperCase()}** ${mdInline(q.question)}`);
    if (quotes.length) lines.push(`   - re: ${quotes.map((r) => `“${mdInline(r)}”`).join(', ')}`);
  });
  return `${lines.join('\n')}\n`;
}

export function formatExportText(outputs, now = new Date()) {
  const { briefFields = [], checklist = [], questions = [] } = outputs;
  return `${[
    `Exported from BriefReady on ${dateStamp(now)}. Confirmed details only; every fact quotes the client.`,
    formatBriefAsText(briefFields),
    formatChecklistAsText(checklist),
    formatQuestionsAsText(questions),
  ].join('\n\n')}\n`;
}

export function buildExport(outputs, format, now = new Date()) {
  const markdown = format === 'markdown';
  return {
    fileName: exportFileName(format, now),
    mimeType: markdown ? 'text/markdown;charset=utf-8' : 'text/plain;charset=utf-8',
    content: markdown ? formatExportMarkdown(outputs, now) : formatExportText(outputs, now),
  };
}

/** Browser only: saves `content` as a file via a temporary object URL. */
export function downloadTextFile({ fileName, mimeType, content }) {
  const url = URL.createObjectURL(new Blob([content], { type: mimeType }));
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
