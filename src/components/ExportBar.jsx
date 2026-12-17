import React, { useRef, useState } from 'react';
import { buildExport, downloadTextFile } from '../engine/exportBrief.js';

/** Download the brief, checklist and questions as Markdown, plain text, or multi-page PDF. */
export function ExportBar({
  hasAnalysedContent,
  briefFields,
  checklist,
  questions,
  items = [],
  decisions = [],
  versions = [],
  versionNumber = 1,
  projectType = '',
  approval = null,
  conflicts = [],
  onExported,
}) {
  const lockRef = useRef({}); // per format: Markdown right after plain text still works
  const [pdfBusy, setPdfBusy] = useState(false);

  const download = (format) => {
    if (!hasAnalysedContent || lockRef.current[format]) return; // a double click downloads once
    lockRef.current[format] = true;
    setTimeout(() => {
      lockRef.current[format] = false;
    }, 800);
    const file = buildExport({ briefFields, checklist, questions }, format);
    downloadTextFile(file);
    onExported?.(file.fileName);
  };

  const downloadPdf = async () => {
    if (!hasAnalysedContent || lockRef.current.pdf || pdfBusy) return;
    lockRef.current.pdf = true;
    setPdfBusy(true);
    try {
      const { buildBriefPdf, downloadPdfFile } = await import('../engine/pdfExport.js');
      const pdfFile = await buildBriefPdf({
        briefFields,
        checklist,
        questions,
        items,
        decisions,
        versions,
        versionNumber,
        projectType,
        approval,
        conflicts,
      });
      downloadPdfFile(pdfFile);
      onExported?.(pdfFile.fileName);
    } finally {
      setPdfBusy(false);
      setTimeout(() => {
        lockRef.current.pdf = false;
      }, 800);
    }
  };

  const btn =
    'rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-800 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:text-slate-400 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100 dark:hover:bg-slate-800 dark:disabled:text-slate-500';

  return (
    <section
      aria-labelledby="export-heading"
      data-testid="export-bar"
      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-slate-800 dark:bg-slate-900"
    >
      <div>
        <h2 id="export-heading" className="text-sm font-semibold text-slate-900 dark:text-white">
          Export brief, checklist and questions
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-400">
          {hasAnalysedContent
            ? 'One file with steps 4–6, including your edits. Made in your browser; nothing is uploaded.'
            : 'Paste and review a request first.'}
        </p>
      </div>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-testid="export-pdf"
          disabled={!hasAnalysedContent || pdfBusy}
          onClick={downloadPdf}
          className="rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-500 dark:disabled:bg-slate-800 dark:disabled:text-slate-400"
        >
          {pdfBusy ? 'Generating PDF…' : 'Download PDF (.pdf)'}
        </button>
        <button type="button" data-testid="export-md" className={btn} disabled={!hasAnalysedContent} onClick={() => download('markdown')}>
          Download Markdown (.md)
        </button>
        <button type="button" data-testid="export-txt" className={btn} disabled={!hasAnalysedContent} onClick={() => download('text')}>
          Download plain text (.txt)
        </button>
      </div>
    </section>
  );
}
