/**
 * Professional Multi-Page PDF Export (Round 3 — Feature 3).
 *
 * Generates a real, downloadable PDF binary entirely in the browser (or Node tests)
 * using pdf-lib. Matches the latest active/saved brief, including:
 *   - Branded header, version metadata, and client approval status
 *   - Project overview & confirmed requirements (with manual edits)
 *   - Unclear / ambiguous statements with exact verbatim quotes
 *   - Missing information
 *   - Deliverables checklist
 *   - Open clarification questions
 *   - Client replies & version history
 *   - Multi-page pagination with page numbers
 */
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const PAGE_W = 595.28; // A4 width in pt
const PAGE_H = 841.89; // A4 height in pt
const MARGIN = 48;
const CONTENT_W = PAGE_W - MARGIN * 2;
const FOOTER_Y = 28;
const MIN_Y = 58;

const COLOR_BRAND = rgb(0.11, 0.31, 0.72);
const COLOR_DARK = rgb(0.08, 0.12, 0.19);
const COLOR_MUTED = rgb(0.38, 0.44, 0.53);
const COLOR_LINE = rgb(0.86, 0.89, 0.93);
const COLOR_BG_LIGHT = rgb(0.96, 0.97, 0.99);
const COLOR_GREEN = rgb(0.05, 0.47, 0.31);
const COLOR_AMBER = rgb(0.68, 0.4, 0.04);
const COLOR_ROSE = rgb(0.73, 0.12, 0.24);

/**
 * Standard Helvetica uses WinAnsi encoding. Replace common typographic glyphs
 * and strip characters outside WinAnsi so PDF generation never throws on emojis
 * or non-Latin characters in pasted client messages.
 */
export function sanitizePdfText(value) {
  return String(value ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '*')
    .replace(/\u20B9/g, 'INR ')
    .replace(/\u2192/g, '->')
    .replace(/\u2713/g, '[x]')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function wrapText(text, font, size, maxWidth) {
  const clean = sanitizePdfText(text);
  if (!clean) return [''];
  const words = clean.split(' ');
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      // Break overly long single words (e.g. URLs)
      if (font.widthOfTextAtSize(word, size) > maxWidth) {
        let chunk = '';
        for (const ch of word) {
          if (font.widthOfTextAtSize(chunk + ch, size) > maxWidth && chunk) {
            lines.push(chunk);
            chunk = ch;
          } else {
            chunk += ch;
          }
        }
        current = chunk;
      } else {
        current = word;
      }
    }
  }
  if (current) lines.push(current);
  return lines;
}

/**
 * Builds a multi-page professional BriefReady PDF and returns { bytes: Uint8Array, fileName, pageCount }.
 */
export async function buildBriefPdf({
  briefFields = [],
  checklist = [],
  questions = [],
  items = [],
  decisions = [],
  versions = [],
  versionNumber = 1,
  projectType = '',
  approval = null,
  conflicts = [],
  date = new Date(),
} = {}) {
  const pdf = await PDFDocument.create();
  pdf.setTitle('BriefReady Project Brief');
  pdf.setCreator('BriefReady');
  pdf.setProducer('BriefReady PDF Export');

  const fontRegular = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdf.embedFont(StandardFonts.HelveticaOblique);

  const pages = [];
  let page = null;
  let y = 0;

  const newPage = () => {
    page = pdf.addPage([PAGE_W, PAGE_H]);
    pages.push(page);
    y = PAGE_H - MARGIN;
    return page;
  };

  const ensureSpace = (needed) => {
    if (!page || y - needed < MIN_Y) {
      newPage();
    }
  };

  const drawSectionTitle = (title) => {
    ensureSpace(32);
    y -= 8;
    page.drawText(sanitizePdfText(title), {
      x: MARGIN,
      y,
      size: 12,
      font: fontBold,
      color: COLOR_BRAND,
    });
    y -= 6;
    page.drawLine({
      start: { x: MARGIN, y },
      end: { x: PAGE_W - MARGIN, y },
      thickness: 0.75,
      color: COLOR_LINE,
    });
    y -= 14;
  };

  const drawWrapped = (text, { x = MARGIN, size = 9.5, font = fontRegular, color = COLOR_DARK, maxWidth = CONTENT_W, lineGap = 4 } = {}) => {
    const lines = wrapText(text, font, size, maxWidth);
    const step = size + lineGap;
    for (const line of lines) {
      ensureSpace(step + 2);
      page.drawText(line, { x, y, size, font, color });
      y -= step;
    }
  };

  // Start Page 1 with Branded Header Banner
  newPage();
  const bannerH = 68;
  page.drawRectangle({
    x: 0,
    y: PAGE_H - bannerH,
    width: PAGE_W,
    height: bannerH,
    color: COLOR_BRAND,
  });

  page.drawText('BriefReady', {
    x: MARGIN,
    y: PAGE_H - 30,
    size: 18,
    font: fontBold,
    color: rgb(1, 1, 1),
  });
  page.drawText('Verified Project Brief — Facts Separated from Assumptions', {
    x: MARGIN,
    y: PAGE_H - 48,
    size: 9.5,
    font: fontRegular,
    color: rgb(0.85, 0.91, 1),
  });

  const dateStr = date instanceof Date ? date.toISOString().slice(0, 10) : String(date).slice(0, 10);
  const metaRight = sanitizePdfText(`Version ${versionNumber || 1} | ${dateStr}`);
  const metaW = fontBold.widthOfTextAtSize(metaRight, 9.5);
  page.drawText(metaRight, {
    x: PAGE_W - MARGIN - metaW,
    y: PAGE_H - 30,
    size: 9.5,
    font: fontBold,
    color: rgb(1, 1, 1),
  });

  if (projectType) {
    const typeText = sanitizePdfText(`Type: ${projectType}`);
    const typeW = fontRegular.widthOfTextAtSize(typeText, 8.5);
    page.drawText(typeText, {
      x: PAGE_W - MARGIN - typeW,
      y: PAGE_H - 46,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.85, 0.91, 1),
    });
  }

  y = PAGE_H - bannerH - 20;

  // Approval Status Callout (if present)
  if (approval && approval.status && approval.status !== 'draft') {
    ensureSpace(34);
    const isUnsyncedOutdated = Boolean(approval.unsyncedChanges) && approval.status === 'approved';
    const statusLabel = isUnsyncedOutdated
      ? `UNSYNCED LOCAL EDITS - Approval for Version ${approval.approvedVersion || versionNumber} is outdated.`
      : approval.status === 'approved'
        ? `CLIENT APPROVED (Version ${approval.approvedVersion || versionNumber})`
        : approval.status === 'clarification_requested'
          ? 'CLARIFICATION REQUESTED BY CLIENT'
          : 'PENDING CLIENT APPROVAL';
    const statusColor = isUnsyncedOutdated
      ? COLOR_AMBER
      : approval.status === 'approved'
        ? COLOR_GREEN
        : approval.status === 'clarification_requested'
          ? COLOR_ROSE
          : COLOR_AMBER;

    page.drawRectangle({
      x: MARGIN,
      y: y - 20,
      width: CONTENT_W,
      height: 28,
      color: COLOR_BG_LIGHT,
      borderColor: statusColor,
      borderWidth: 1,
    });
    const detail = !isUnsyncedOutdated && approval.clientName ? ` — ${approval.clientName}` : '';
    const at = !isUnsyncedOutdated && approval.updatedAt ? ` (${String(approval.updatedAt).slice(0, 10)})` : '';
    page.drawText(sanitizePdfText(`${statusLabel}${detail}${at}`), {
      x: MARGIN + 10,
      y: y - 10,
      size: 9,
      font: fontBold,
      color: statusColor,
    });
    y -= 34;
  }

  // 1. Project Overview & Draft Brief
  drawSectionTitle('1. Project Overview & Draft Brief');
  if (briefFields.length === 0) {
    drawWrapped('No brief fields available yet.', { color: COLOR_MUTED, font: fontItalic });
  } else {
    for (const field of briefFields) {
      const val = sanitizePdfText(field.value || 'To be confirmed');
      const isTbc = val === 'To be confirmed' || val === 'None stated';
      const lines = wrapText(val, fontRegular, 9.5, CONTENT_W - 150);
      const rowH = Math.max(16, lines.length * 13 + 4);
      ensureSpace(rowH + 4);

      page.drawText(sanitizePdfText(`${field.label}:`), {
        x: MARGIN,
        y,
        size: 9.5,
        font: fontBold,
        color: COLOR_DARK,
      });

      let lineY = y;
      for (const ln of lines) {
        page.drawText(ln, {
          x: MARGIN + 145,
          y: lineY,
          size: 9.5,
          font: isTbc ? fontItalic : fontRegular,
          color: isTbc ? COLOR_MUTED : COLOR_DARK,
        });
        lineY -= 13;
      }
      y -= rowH;
    }
  }

  // 2. Confirmed, Unclear & Missing Breakdown
  const confirmedItems = items.filter((it) => it.label === 'Confirmed' && it.quote);
  const unclearItems = items.filter((it) => it.label === 'Unclear' && it.quote);
  const missingDecisions = decisions.filter((d) => d.status !== 'Confirmed');

  drawSectionTitle(`2. Confirmed Requirements (${confirmedItems.length})`);
  if (confirmedItems.length === 0) {
    drawWrapped('No confirmed requirements recorded yet.', { color: COLOR_MUTED, font: fontItalic });
  } else {
    for (const it of confirmedItems) {
      drawWrapped(`* ${it.title}: "${it.quote}"`, { x: MARGIN + 6, maxWidth: CONTENT_W - 6 });
    }
  }

  drawSectionTitle(`3. Unclear / Ambiguous Wording (${unclearItems.length})`);
  if (unclearItems.length === 0) {
    drawWrapped('No ambiguous or vague wording flagged.', { color: COLOR_MUTED, font: fontItalic });
  } else {
    for (const it of unclearItems) {
      drawWrapped(`* ${it.title}: "${it.quote}"${it.note ? ` — ${it.note}` : ''}`, {
        x: MARGIN + 6,
        maxWidth: CONTENT_W - 6,
        color: COLOR_AMBER,
      });
    }
  }

  drawSectionTitle(`4. Missing Decisions (${missingDecisions.length})`);
  if (missingDecisions.length === 0) {
    drawWrapped('All 12 core project decisions are confirmed.', { color: COLOR_GREEN, font: fontBold });
  } else {
    for (const d of missingDecisions) {
      drawWrapped(`* ${d.title}: To be confirmed`, { x: MARGIN + 6, maxWidth: CONTENT_W - 6, color: COLOR_MUTED });
    }
  }

  // 5. Deliverables Checklist
  drawSectionTitle(`5. Deliverables Checklist (${checklist.length})`);
  if (checklist.length === 0) {
    drawWrapped('No confirmed deliverables yet.', { color: COLOR_MUTED, font: fontItalic });
  } else {
    for (const item of checklist) {
      const box = item.done ? '[x]' : '[ ]';
      drawWrapped(`${box} ${item.text}`, { x: MARGIN + 6, maxWidth: CONTENT_W - 6 });
    }
  }

  // 6. Open Clarification Questions
  drawSectionTitle(`6. Clarification Questions for Client (${questions.length})`);
  if (questions.length === 0) {
    drawWrapped('No open clarification questions remaining.', { color: COLOR_GREEN });
  } else {
    questions.forEach((q, idx) => {
      const prio = q.priority ? `[${String(q.priority).toUpperCase()}] ` : '';
      drawWrapped(`${idx + 1}. ${prio}${q.question}`, { x: MARGIN + 6, maxWidth: CONTENT_W - 6 });
    });
  }

  // 7. Detected Conflicts (if any)
  if (conflicts && conflicts.length > 0) {
    drawSectionTitle(`7. Flagged Conflicts (${conflicts.length})`);
    for (const c of conflicts) {
      drawWrapped(
        `* ${c.title}: "${c.statementA?.quote || ''}" vs "${c.statementB?.quote || ''}" — ${c.explanation || ''}`,
        { x: MARGIN + 6, maxWidth: CONTENT_W - 6, color: COLOR_ROSE }
      );
    }
  }

  // 8. Version History & Client Answers (if multiple versions)
  if (versions && versions.length > 0) {
    const secNum = conflicts && conflicts.length > 0 ? 8 : 7;
    drawSectionTitle(`${secNum}. Version History & Client Replies (${versions.length})`);
    for (const v of versions) {
      const vDate = v.createdAt ? String(v.createdAt).slice(0, 10) : '';
      drawWrapped(`Version ${v.number} — ${v.label || 'Snapshot'} (${vDate})`, {
        font: fontBold,
        x: MARGIN + 4,
        maxWidth: CONTENT_W - 4,
      });
      if (v.replyText && v.replyText.trim()) {
        const snippet = v.replyText.trim().slice(0, 260) + (v.replyText.trim().length > 260 ? '...' : '');
        drawWrapped(`Client reply: "${snippet}"`, {
          font: fontItalic,
          color: COLOR_MUTED,
          x: MARGIN + 14,
          maxWidth: CONTENT_W - 14,
          size: 8.5,
        });
      }
    }
  }

  // Add consistent footer with Page X of Y on every page
  const totalPages = pages.length;
  pages.forEach((p, idx) => {
    p.drawLine({
      start: { x: MARGIN, y: FOOTER_Y + 12 },
      end: { x: PAGE_W - MARGIN, y: FOOTER_Y + 12 },
      thickness: 0.5,
      color: COLOR_LINE,
    });
    p.drawText('Generated by BriefReady — Every confirmed claim is grounded in client wording.', {
      x: MARGIN,
      y: FOOTER_Y,
      size: 7.5,
      font: fontRegular,
      color: COLOR_MUTED,
    });
    const pageLabel = `Page ${idx + 1} of ${totalPages}`;
    const pw = fontRegular.widthOfTextAtSize(pageLabel, 7.5);
    p.drawText(pageLabel, {
      x: PAGE_W - MARGIN - pw,
      y: FOOTER_Y,
      size: 7.5,
      font: fontRegular,
      color: COLOR_MUTED,
    });
  });

  const bytes = await pdf.save();
  return {
    bytes,
    fileName: `briefready-v${versionNumber || 1}-${dateStr}.pdf`,
    pageCount: totalPages,
  };
}

/** Triggers a browser download of the generated PDF bytes. */
export function downloadPdfFile({ bytes, fileName }) {
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
