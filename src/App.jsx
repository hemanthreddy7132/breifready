import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header.jsx';
import { RequestInput } from './components/RequestInput.jsx';
import { HighlightedSource } from './components/HighlightedSource.jsx';
import { ExtractionReview } from './components/ExtractionReview.jsx';
import { GuidedOptions } from './components/GuidedOptions.jsx';
import { BriefOutputs } from './components/BriefOutputs.jsx';
import { AiConsentModal } from './components/AiConsentModal.jsx';
import { SaveBriefModal } from './components/SaveBriefModal.jsx';
import { Toast } from './components/Toast.jsx';
import { analyzeRequest } from './engine/extractor.js';
import { detectProjectType } from './engine/projectDetector.js';
import {
  buildBriefOutputs,
  formatBriefAsText,
  formatChecklistAsText,
  formatQuestionsAsText,
} from './engine/briefBuilder.js';
import { mergeAiProposals } from './engine/aiExtractor.js';
import {
  deleteBrief,
  extractWithAi,
  fetchHealth,
  loadBrief,
  saveBrief,
} from './api/client.js';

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

  // Backend health status (additive — core runs locally even when offline)
  const [healthChecking, setHealthChecking] = useState(true);
  const [backendHealth, setBackendHealth] = useState({
    online: false,
    version: null,
    database: { available: false },
    ai: { configured: false, available: false, provider: null },
  });

  // Optional AI layer (OFF by default)
  const [aiEnabled, setAiEnabled] = useState(false);
  const [consentOpen, setConsentOpen] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState(null);
  const [aiProposals, setAiProposals] = useState([]);

  // Optional Save / Load brief state
  const [saveModalOpen, setSaveModalOpen] = useState(false);
  const [savingBrief, setSavingBrief] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [savedBriefInfo, setSavedBriefInfo] = useState(null);
  const [deletingBrief, setDeletingBrief] = useState(false);
  const [loadingBriefError, setLoadingBriefError] = useState(null);
  const [loadingSavedBrief, setLoadingSavedBrief] = useState(false);

  const [toastMessage, setToastMessage] = useState('');
  const skipNextDerivedSyncRef = useRef(false);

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
    }, 2600);
  };

  // Poll /api/health on mount (+ retry if backend is online while cold DB wakes up, + load ?brief=<token> if present)
  useEffect(() => {
    let active = true;
    const timers = [];

    async function loadSavedFromUrl() {
      const params = new URLSearchParams(window.location.search);
      const token = params.get('brief');
      if (!token) return;

      setLoadingSavedBrief(true);
      const res = await loadBrief(token);
      if (!active) return;
      setLoadingSavedBrief(false);
      if (!res.ok) {
        setLoadingBriefError(res.error);
        return;
      }
      const loaded = res.data;
      skipNextDerivedSyncRef.current = true;
      if (loaded.originalRequest) {
        setRawText(loaded.originalRequest);
      }
      setBriefFields(loaded.brief);
      setChecklist(loaded.checklist || []);
      setQuestions(loaded.questions || []);
      setHasManualEdits(true);
      setSavedBriefInfo({
        token: loaded.token,
        expiresAt: loaded.expiresAt,
        shareUrl: `${window.location.origin}/?brief=${loaded.token}`,
        justCreated: false,
      });
    }

    async function init() {
      const health = await fetchHealth();
      if (!active) return;
      setBackendHealth(health);
      setHealthChecking(false);

      await loadSavedFromUrl();
      if (!active) return;

      if (health.online && !health.database?.available) {
        const retry1 = setTimeout(async () => {
          if (!active) return;
          const h1 = await fetchHealth();
          if (!active) return;
          setBackendHealth(h1);
          if (h1.online && !h1.database?.available) {
            const retry2 = setTimeout(async () => {
              if (!active) return;
              const h2 = await fetchHealth();
              if (!active) return;
              setBackendHealth(h2);
            }, 8000);
            timers.push(retry2);
          }
        }, 3000);
        timers.push(retry1);
      }
    }

    init();
    return () => {
      active = false;
      timers.forEach((t) => clearTimeout(t));
    };
  }, []);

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
    if (skipNextDerivedSyncRef.current) {
      skipNextDerivedSyncRef.current = false;
      return;
    }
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
    setSavedBriefInfo(null);
    setLoadingBriefError(null);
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

  const aiAvailable = Boolean(backendHealth.online && backendHealth.ai?.available);
  const dbAvailable = Boolean(backendHealth.online && backendHealth.database?.available);

  // AI opt-in & execution
  const handleRequestToggleAi = () => {
    if (aiEnabled) {
      setAiEnabled(false);
      setAiProposals([]);
      setAiError(null);
    } else if (aiAvailable) {
      setConsentOpen(true);
    }
  };

  const handleConfirmAiConsent = () => {
    setConsentOpen(false);
    setAiEnabled(true);
    setAiError(null);
  };

  const handleRunAi = async () => {
    if (!aiAvailable || !aiEnabled || !rawText.trim()) return;
    setAiLoading(true);
    setAiError(null);
    const res = await extractWithAi(rawText);
    setAiLoading(false);
    if (!res.ok) {
      setAiError(res.error);
      setAiProposals([]);
      return;
    }
    setAiProposals(res.proposals);
    showToast(
      `AI check complete (${res.proposals.length} verified, ${res.rejectedCount} rejected)`
    );
  };

  // Save & Delete handlers
  const handleConfirmSaveBrief = async (includeOriginalRequest) => {
    setSavingBrief(true);
    setSaveError(null);
    const res = await saveBrief({
      brief: briefFields,
      checklist,
      questions,
      includeOriginalRequest: Boolean(includeOriginalRequest && rawText.trim()),
      originalRequest: includeOriginalRequest && rawText.trim() ? rawText : undefined,
    });
    setSavingBrief(false);

    if (!res.ok) {
      setSaveError(res.error);
      return;
    }

    const token = res.data.token;
    const shareUrl = `${window.location.origin}/?brief=${token}`;
    setSavedBriefInfo({
      token,
      expiresAt: res.data.expiresAt,
      shareUrl,
      justCreated: true,
    });
    setSaveModalOpen(false);
    showToast('Brief saved — copy your private link');
  };

  const handleDeleteSavedBrief = async (token) => {
    setDeletingBrief(true);
    const res = await deleteBrief(token);
    setDeletingBrief(false);
    if (!res.ok) {
      showToast(res.error);
      return;
    }
    setSavedBriefInfo(null);
    if (window.location.search.includes('brief=')) {
      window.history.replaceState({}, '', window.location.pathname);
    }
    showToast('Saved brief deleted from server');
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
        backendHealth={backendHealth}
        healthChecking={healthChecking}
      />

      <main className="mx-auto max-w-7xl space-y-5 px-4 py-5 sm:px-6">
        {loadingSavedBrief && (
          <div
            role="status"
            className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-xs text-blue-900 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-200"
          >
            Loading saved brief...
          </div>
        )}

        {loadingBriefError && (
          <div
            role="alert"
            className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900 dark:border-amber-700 dark:bg-amber-950/50 dark:text-amber-200"
          >
            Could not load saved brief: {loadingBriefError.replace(/\.+$/, '')}. You can still paste a request below in local mode.
          </div>
        )}

        {/* Top Row: Paste Input + Original Highlighted Wording Side-by-Side */}
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <RequestInput
            value={rawText}
            onChange={handleTextChange}
            onClear={handleClear}
            onSelectSample={handleSelectSample}
            aiAvailable={aiAvailable}
            aiConfigured={Boolean(backendHealth.ai?.configured)}
            aiReason={backendHealth.ai?.reason || null}
            aiEnabled={aiEnabled}
            aiLoading={aiLoading}
            aiError={aiError}
            aiStats={analysis.aiStats}
            onRunAi={handleRunAi}
            backendOnline={backendHealth.online}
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
                const unit = pagesCount === 1 ? 'page/screen' : 'pages/screens';
                const lines = [
                  `CHOSEN BY USER (Proposed Options — ${pagesCount} ${unit})`,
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
              dbAvailable={dbAvailable}
              backendOnline={backendHealth.online}
              onOpenSaveModal={() => {
                setSaveError(null);
                setSaveModalOpen(true);
              }}
              savedBriefInfo={savedBriefInfo}
              onCopyPrivateLink={(url) => handleCopyText(url, 'Private link')}
              onDeleteSavedBrief={handleDeleteSavedBrief}
              deletingBrief={deletingBrief}
            />
          </div>
        </div>
      </main>

      <AiConsentModal
        open={consentOpen}
        onConfirm={handleConfirmAiConsent}
        onCancel={() => setConsentOpen(false)}
      />

      <SaveBriefModal
        open={saveModalOpen}
        hasOriginalRequest={Boolean(rawText.trim())}
        saving={savingBrief}
        error={saveError}
        onConfirm={handleConfirmSaveBrief}
        onCancel={() => setSaveModalOpen(false)}
      />

      <Toast message={toastMessage} />
    </div>
  );
}
