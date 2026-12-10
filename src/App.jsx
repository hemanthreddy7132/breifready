import React, { useEffect, useMemo, useState } from 'react';
import { Header } from './components/Header.jsx';
import { RequestInput } from './components/RequestInput.jsx';
import { HighlightedSource } from './components/HighlightedSource.jsx';
import { ExtractionReview } from './components/ExtractionReview.jsx';
import { GuidedOptions } from './components/GuidedOptions.jsx';
import { BriefOutputs } from './components/BriefOutputs.jsx';
import { AiConsentModal } from './components/AiConsentModal.jsx';
import { Toast } from './components/Toast.jsx';
import { analyzeRequest } from './engine/extractor.js';
import { detectProjectType } from './engine/projectDetector.js';
import {
  buildBriefOutputs,
  formatBriefAsText,
  formatChecklistAsText,
  formatQuestionsAsText,
} from './engine/briefBuilder.js';
import { mergeAiProposals, requestAiExtraction } from './engine/aiExtractor.js';

export default function App() {
  const [rawText, setRawText] = useState('');
  const [darkMode, setDarkMode] = useState(() => {
    if (typeof window !== 'undefined' && window.matchMedia) {
      return window.matchMedia('(prefers-color-scheme: dark)').matches;
    }
    return false;
  });

  const [activeItemId, setActiveItemId] = useState(null);
  const [selectedTypeId, setSelectedTypeId] = useState(null);
  const [chosenOptionIds, setChosenOptionIds] = useState(() => new Set());

  // Optional AI layer (OFF by default)
  const [aiEnabled, setAiEnabled] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState(null);
  const [aiProposals, setAiProposals] = useState([]);

  const [toastMessage, setToastMessage] = useState('');

  // Sync dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [darkMode]);

  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => {
      setToastMessage((prev) => (prev === msg ? '' : prev));
    }, 2400);
  };

  // Deterministic rule analysis
  const ruleAnalysis = useMemo(() => analyzeRequest(rawText), [rawText]);

  // Combined analysis (adds verified AI proposals only if present)
  const analysis = useMemo(() => {
    if (aiProposals.length === 0) return ruleAnalysis;
    return mergeAiProposals(rawText, ruleAnalysis, aiProposals);
  }, [rawText, ruleAnalysis, aiProposals]);

  // Project type detection for Guided Options
  const detectedTypeInfo = useMemo(() => detectProjectType(rawText), [rawText]);

  // Generated brief, checklist, and questions from CONFIRMED details only
  const derivedOutputs = useMemo(
    () => buildBriefOutputs(analysis.items, analysis.decisions),
    [analysis.items, analysis.decisions]
  );

  // Editable output state
  const [briefFields, setBriefFields] = useState(derivedOutputs.briefFields);
  const [checklist, setChecklist] = useState(derivedOutputs.checklist);
  const [questions, setQuestions] = useState(derivedOutputs.questions);
  const [hasManualEdits, setHasManualEdits] = useState(false);

  useEffect(() => {
    setBriefFields(derivedOutputs.briefFields);
    setChecklist(derivedOutputs.checklist);
    setQuestions(derivedOutputs.questions);
    setHasManualEdits(false);
  }, [derivedOutputs]);

  const handleTextChange = (nextText) => {
    setRawText(nextText);
    setActiveItemId(null);
    setAiProposals([]);
    setAiError(null);
    setSelectedTypeId(null);
  };

  const handleClear = () => {
    handleTextChange('');
    setChosenOptionIds(new Set());
  };

  const handleSelectSample = (sampleText) => {
    handleTextChange(sampleText);
    setChosenOptionIds(new Set());
  };

  // Guided options handlers
  const handleToggleOption = (optionId) => {
    setChosenOptionIds((prev) => {
      const next = new Set(prev);
      if (next.has(optionId)) next.delete(optionId);
      else next.add(optionId);
      return next;
    });
  };

  const handleCopyText = async (text, label) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      showToast(`${label} copied to clipboard`);
    } catch {
      showToast('Copy failed — please select and copy manually');
    }
  };

  // AI opt-in & execution
  const handleRequestToggleAi = () => {
    if (aiEnabled) {
      setAiEnabled(false);
      setAiProposals([]);
      setAiError(null);
    } else {
      setConsentOpen(true);
    }
  };

  const handleConfirmAiConsent = () => {
    setConsentOpen(false);
    setAiEnabled(true);
    setAiError(null);
  };

  const handleRunAi = async () => {
    if (!aiEnabled || !rawText.trim()) return;
    setAiLoading(true);
    setAiError(null);
    const res = await requestAiExtraction(rawText);
    setAiLoading(false);
    if (!res.ok) {
      setAiError(res.error);
      setAiProposals([]);
      return;
    }
    setAiProposals(res.proposals);
    showToast(`AI check complete (${res.proposals.length} proposal(s) checked by validator)`);
  };

  // Editable field handlers
  const handleUpdateBriefField = (key, value) => {
    setHasManualEdits(true);
    setBriefFields((prev) =>
      prev.map((f) => (f.key === key ? { ...f, value } : f))
    );
  };

  const handleResetEdits = () => {
    setBriefFields(derivedOutputs.briefFields);
    setChecklist(derivedOutputs.checklist);
    setQuestions(derivedOutputs.questions);
    setHasManualEdits(false);
  };

  const handleToggleChecklistItem = (id) => {
    setHasManualEdits(true);
    setChecklist((prev) =>
      prev.map((it) => (it.id === id ? { ...it, done: !it.done } : it))
    );
  };

  const handleUpdateChecklistText = (id, text) => {
    setHasManualEdits(true);
    setChecklist((prev) =>
      prev.map((it) => (it.id === id ? { ...it, text } : it))
    );
  };

  const handleRemoveChecklistItem = (id) => {
    setHasManualEdits(true);
    setChecklist((prev) => prev.filter((it) => it.id !== id));
  };

  const handleAddChecklistItem = (text) => {
    setHasManualEdits(true);
    setChecklist((prev) => [
      ...prev,
      { id: `chk-custom-${Date.now()}`, text, quote: '', done: false },
    ]);
  };

  const handleUpdateQuestionText = (id, question) => {
    setHasManualEdits(true);
    setQuestions((prev) =>
      prev.map((q) => (q.id === id ? { ...q, question } : q))
    );
  };

  const handleRemoveQuestion = (id) => {
    setHasManualEdits(true);
    setQuestions((prev) => prev.filter((q) => q.id !== id));
  };

  const handleAddQuestion = (question) => {
    setHasManualEdits(true);
    setQuestions((prev) => [
      ...prev,
      {
        id: `q-custom-${Date.now()}`,
        question,
        priority: 'high',
        label: 'Missing',
        quote: '',
      },
    ]);
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <Header
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        validatorStats={analysis.validatorStats}
        aiEnabled={aiEnabled}
        onRequestToggleAi={handleRequestToggleAi}
      />

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {/* Top Row: Paste Input + Original Highlighted Wording Side-by-Side */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <RequestInput
            value={rawText}
            onChange={handleTextChange}
            onClear={handleClear}
            onSelectSample={handleSelectSample}
            aiEnabled={aiEnabled}
            aiLoading={aiLoading}
            aiError={aiError}
            aiStats={analysis.aiStats}
            onRunAi={handleRunAi}
          />

          <HighlightedSource
            rawText={analysis.rawText}
            items={analysis.items}
            activeItemId={activeItemId}
            onSelectItem={setActiveItemId}
          />
        </div>

        {/* Main Review & Editable Outputs Workspace */}
        <div className="grid grid-cols-1 gap-5 xl:grid-cols-12">
          <div className="space-y-5 xl:col-span-6">
            <ExtractionReview
              items={analysis.items}
              decisions={analysis.decisions}
              validatorStats={analysis.validatorStats}
              activeItemId={activeItemId}
              onSelectItem={setActiveItemId}
              isEmpty={analysis.isEmpty}
            />

            <GuidedOptions
              detectedTypeInfo={detectedTypeInfo}
              selectedTypeId={selectedTypeId}
              onSelectTypeId={setSelectedTypeId}
              chosenOptionIds={chosenOptionIds}
              onToggleOption={handleToggleOption}
              onClearChosen={() => setChosenOptionIds(new Set())}
              onCopyChosen={(opts, pagesCount) => {
                const lines = [
                  `CHOSEN BY USER (Proposed Options — ${pagesCount} pages/screens)`,
                  '==============================================================',
                  ...opts.map((o) => `- ${o.label}`),
                ];
                handleCopyText(lines.join('\n'), 'Chosen options');
              }}
            />
          </div>

          <div className="xl:col-span-6">
            <BriefOutputs
              briefFields={briefFields}
              onUpdateBriefField={handleUpdateBriefField}
              onResetEdits={handleResetEdits}
              hasManualEdits={hasManualEdits}
              checklist={checklist}
              onToggleChecklistItem={handleToggleChecklistItem}
              onUpdateChecklistText={handleUpdateChecklistText}
              onRemoveChecklistItem={handleRemoveChecklistItem}
              onAddChecklistItem={handleAddChecklistItem}
              questions={questions}
              onUpdateQuestionText={handleUpdateQuestionText}
              onRemoveQuestion={handleRemoveQuestion}
              onAddQuestion={handleAddQuestion}
              onCopyBrief={() => handleCopyText(formatBriefAsText(briefFields), 'Draft brief')}
              onCopyChecklist={() =>
                handleCopyText(formatChecklistAsText(checklist), 'Deliverables checklist')
              }
              onCopyQuestions={() =>
                handleCopyText(formatQuestionsAsText(questions), 'Client questions')
              }
            />
          </div>
        </div>
      </main>

      <AiConsentModal
        open={consentOpen}
        onConfirm={handleConfirmAiConsent}
        onCancel={() => setConsentOpen(false)}
      />

      <Toast message={toastMessage} />
    </div>
  );
}
