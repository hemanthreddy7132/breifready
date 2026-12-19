import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Header } from './components/Header.jsx';
import { RequestInput } from './components/RequestInput.jsx';
import { ExtractionReview } from './components/ExtractionReview.jsx';
import { GuidedOptions } from './components/GuidedOptions.jsx';
import { BriefOutputs } from './components/BriefOutputs.jsx';
import { AiConsentModal } from './components/AiConsentModal.jsx';
import { SaveBriefModal } from './components/SaveBriefModal.jsx';
import { Toast } from './components/Toast.jsx';
import { AccuracyPanel } from './components/AccuracyPanel.jsx';
import { ClientReply } from './components/ClientReply.jsx';
import { VersionHistory } from './components/VersionHistory.jsx';
import { SAMPLE_REQUESTS } from './data/sampleRequests.js';
import { SAMPLE_REPLIES } from './data/sampleReplies.js';
import { matchReply, MAX_REPLY_CHARS } from './engine/replyMatcher.js';
import { retryWhileWaking } from './api/wake.js';
import { AI_PROVIDER_LABELS, aiFailureMessage } from './api/aiMessages.js';
import { IMPORT_HANDOFF_KEY } from './engine/questionnaireReply.js';
import { QuestionnaireCreate } from './components/QuestionnaireCreate.jsx';
import { HowItWorks } from './components/HowItWorks.jsx';
import { ExportBar } from './components/ExportBar.jsx';
import { ScopeChangePanel } from './components/ScopeChangePanel.jsx';
import { ConflictDetectorPanel } from './components/ConflictDetectorPanel.jsx';
import { CloudSyncPanel } from './components/CloudSyncPanel.jsx';
import { ConnectDeviceModal } from './components/ConnectDeviceModal.jsx';
import { detectConflicts } from './engine/conflictDetector.js';
import {
  applyManualEditsToOutputs,
  applyReply,
  createChain,
  emptyManualEdits,
  findDuplicateReply,
  hasAnyManualEdits,
  latestVersion,
  normalizeAcknowledgedScopeIds,
  normalizeConflictResolutions,
  normalizeManualEdits,
  restoreVersion,
  updateLatestManualEdits,
  verifyChain,
  versionOutputs,
} from './engine/versions.js';
import { createLocalStore } from './engine/localStore.js';
import { normalizeInputText } from './engine/sanitize.js';
import { analyzeRequest } from './engine/extractor.js';
import { detectProjectType } from './engine/projectDetector.js';
import {
  buildBriefOutputs,
  formatBriefAsText,
  formatChecklistAsText,
  formatQuestionsAsText,
} from './engine/briefBuilder.js';
import { mergeAiProposals } from './engine/aiExtractor.js';
import { clearRequestDraft, readRequestDraft, writeRequestDraft } from './engine/requestDraft.js';
import {
  deleteBrief,
  extractWithAi,
  fetchHealth,
  loadBrief,
  saveBrief,
} from './api/client.js';

/** Reads and removes the owner view's import hand-off (localStorage). Returns null if absent or invalid. */
function takeImportHandoff() {
  try {
    const raw = window.localStorage.getItem(IMPORT_HANDOFF_KEY);
    if (raw === null) return null;
    window.localStorage.removeItem(IMPORT_HANDOFF_KEY);
    const h = JSON.parse(raw);
    const sources = validSources(h?.sourceTexts);
    if (typeof h?.text !== 'string' || !h.text.trim() || h.text.length > MAX_REPLY_CHARS || !sources) return null;
    return { text: h.text, sourceTexts: sources, title: typeof h.title === 'string' ? h.title.slice(0, 120) : '' };
  } catch {
    return null;
  }
}

function validSources(list) {
  if (!Array.isArray(list) || !list.length || list.length > 30) return null;
  return list.every((s) => typeof s === 'string' && s.length <= 4000) ? list : null;
}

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
  // 'idle' | 'waking' (server booting, retrying) | 'gave-up' (not answering after ~2 minutes)
  const [serverWake, setServerWake] = useState('idle');
  const [healthAttempt, setHealthAttempt] = useState(0);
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

  // Round 3: Scope Change Analysis acknowledgements, Conflict resolutions, and Cloud Approval metadata
  const [acknowledgedScopeIds, setAcknowledgedScopeIds] = useState([]);
  const [conflictResolutions, setConflictResolutions] = useState({});
  const [cloudApproval, setCloudApproval] = useState(null);
  const [connectModalOpen, setConnectModalOpen] = useState(false);

  // Client reply loop (Stage 2): versions live in this browser only.
  const storeRef = useRef(null);
  if (!storeRef.current) storeRef.current = createLocalStore();
  const [chain, setChain] = useState(null);
  const [replyText, setReplyText] = useState('');
  const [replyDecisions, setReplyDecisions] = useState({});
  const [replyLabel, setReplyLabel] = useState('');
  const [storageStatus, setStorageStatus] = useState({ backend: null, error: null });
  const [applyingReply, setApplyingReply] = useState(false);
  const applyingRef = useRef(false);
  // Bumped on "delete"/"new history" so a save already in flight cannot write old data back.
  const storeGenRef = useRef(0);
  const requestDraftReadyRef = useRef(false);
  // The latest reply-loop save not yet confirmed, and the latest request text, for the page-hide flush.
  const pendingSaveRef = useRef(null);
  // Updated while rendering (not in an effect), so a refresh right after typing flushes the new text.
  const rawTextRef = useRef('');
  rawTextRef.current = rawText;
  // The request text at the moment of "Delete all local data" (null otherwise): not saved again until it changes.
  const requestDraftDeletedRef = useRef(null);
  const [confirmNewHistory, setConfirmNewHistory] = useState(false);
  const [confirmDeleteLocal, setConfirmDeleteLocal] = useState(false);
  const [replyAi, setReplyAi] = useState({ loading: false, error: null, proposals: [] });
  // Questionnaire import (Stage 3): the client's answers; quotes must come from these.
  const [importSources, setImportSources] = useState(null);
  const [importTitle, setImportTitle] = useState('');
  const [pendingImport, setPendingImport] = useState(null);

  // Sync dark mode class on <html> before paint (public/theme.js sets it first, from the system setting)
  useLayoutEffect(() => {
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
    const wakeAbort = new AbortController();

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
      // Free hosting sleeps when idle: keep retrying while it wakes (the core review works meanwhile).
      const health = await retryWhileWaking(() => fetchHealth(), {
        signal: wakeAbort.signal,
        onWaking: () => {
          if (!active) return;
          setServerWake('waking');
          setHealthChecking(false);
        },
      });
      if (!active || !health) return;
      setBackendHealth(health);
      setHealthChecking(false);
      setServerWake((prev) => {
        if (health.gaveUp) return 'gave-up';
        if (prev === 'waking' && health.online) showToast('The server is awake — saving, questionnaires and AI are available');
        return 'idle';
      });

      if (healthAttempt === 0) await loadSavedFromUrl(); // a manual "Try again" never reloads over edits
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
      wakeAbort.abort();
      timers.forEach((t) => clearTimeout(t));
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [healthAttempt]);

  // Restore an in-progress reply loop from this browser (refresh mid-flow).
  useEffect(() => {
    let active = true;
    (async () => {
      if (new URLSearchParams(window.location.search).get('brief')) return;
      const res = await storeRef.current.load();
      if (!active) return;
      // Taken only after the "still mounted" check, so a cancelled effect run cannot lose it.
      const handoff = takeImportHandoff();
      let checked = null;
      if (!res.ok) {
        setStorageStatus({ backend: null, error: res.error });
      } else {
        setStorageStatus({ backend: res.backend || null, error: null });
        checked = res.data ? verifyChain(res.data.chain) : null;
      }
      if (checked) {
        const draft = res.data.draft && typeof res.data.draft === 'object' ? res.data.draft : {};
        setRawText(checked.chain.requestText);
        setChain(checked.chain);
        setManualEdits(normalizeManualEdits(latestVersion(checked.chain)?.manualEdits));
        setAcknowledgedScopeIds(normalizeAcknowledgedScopeIds(checked.chain.acknowledgedScopeIds));
        setConflictResolutions(normalizeConflictResolutions(checked.chain.conflictResolutions));
        setReplyText(typeof draft.replyText === 'string' ? draft.replyText : '');
        setReplyDecisions(draft.decisions && typeof draft.decisions === 'object' ? draft.decisions : {});
        setReplyLabel(typeof draft.label === 'string' ? draft.label.slice(0, 60) : '');
        setImportSources(validSources(draft.sources));
        setImportTitle(typeof draft.importTitle === 'string' ? draft.importTitle.slice(0, 120) : '');
      }
      if (!checked) {
        // No reply history: bring back a request typed before a refresh (this tab only).
        const typed = readRequestDraft();
        if (typed) setRawText((prev) => prev || typed);
      }
      requestDraftReadyRef.current = true;
      // Text typed before this restore finished was not saved yet: save it now.
      if (rawTextRef.current.trim()) writeRequestDraft(rawTextRef.current);
      if (handoff && checked) {
        // Answers imported from the owner view go straight into step 7 (nothing is applied).
        setReplyText(handoff.text);
        setImportSources(handoff.sourceTexts);
        setImportTitle(handoff.title);
        setReplyDecisions({});
        setReplyLabel('Questionnaire answers');
        showToast('Questionnaire answers imported into step 7 — review and accept them there');
        return;
      }
      if (handoff) {
        setPendingImport(handoff);
        showToast('Questionnaire answers are waiting in step 7');
        return;
      }
      if (!checked) return;
      showToast(
        checked.dropped
          ? `Restored your reply history (${checked.dropped} item(s) that failed verification were removed)`
          : 'Restored your reply history from this browser'
      );
    })();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the typed request across a refresh (sessionStorage, this tab only). Not for ?brief= links,
  // and not before the restore above has run, so the first empty render cannot wipe the draft.
  useEffect(() => {
    if (requestDraftDeletedRef.current !== null && requestDraftDeletedRef.current !== rawText) requestDraftDeletedRef.current = null;
    if (!requestDraftReadyRef.current || requestDraftDeletedRef.current !== null) return;
    if (new URLSearchParams(window.location.search).get('brief')) return;
    writeRequestDraft(rawText);
  }, [rawText]);

  // Persist the reply loop (debounced). Nothing is saved until the reply step is used.
  useEffect(() => {
    if (!chain) return undefined;
    const gen = storeGenRef.current;
    const data = {
      schema: 1,
      chain,
      draft: { replyText, decisions: replyDecisions, label: replyLabel, sources: importSources, importTitle },
    };
    pendingSaveRef.current = { gen, data };
    const t = setTimeout(async () => {
      if (gen !== storeGenRef.current) return;
      const res = await storeRef.current.save(data);
      if (pendingSaveRef.current?.data === data) pendingSaveRef.current = null;
      if (gen !== storeGenRef.current) {
        await storeRef.current.clear();
        return;
      }
      setStorageStatus((prev) => {
        const next = res.ok ? { backend: res.backend, error: null } : { backend: null, error: res.error };
        return prev.backend === next.backend && prev.error === next.error ? prev : next;
      });
    }, 250);
    return () => clearTimeout(t);
  }, [chain, replyText, replyDecisions, replyLabel, importSources, importTitle]);

  // Leaving or hiding the page with a save still waiting (the 250 ms debounce, or an IndexedDB write
  // that may not finish): write it synchronously now, then also start the normal save.
  useEffect(() => {
    const flush = () => {
      if (!new URLSearchParams(window.location.search).get('brief') && requestDraftReadyRef.current && rawTextRef.current !== requestDraftDeletedRef.current) {
        writeRequestDraft(rawTextRef.current);
      }
      const pending = pendingSaveRef.current;
      if (!pending || pending.gen !== storeGenRef.current) return;
      storeRef.current.saveSync(pending.data);
      storeRef.current.save(pending.data).then((res) => {
        if (res.ok && pendingSaveRef.current === pending) pendingSaveRef.current = null;
      });
    };
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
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

  // Version chain for this request (null until the reply step is used)
  const normalizedRequest = useMemo(() => normalizeInputText(rawText), [rawText]);
  const chainMatches = Boolean(chain && chain.requestText === normalizedRequest);
  const requestEdited = Boolean(chain && !chainMatches);
  const activeVersion = chainMatches ? latestVersion(chain) : null;

  // Manual brief/checklist edits preserved across replies, refreshes, and version restores
  const [manualEdits, setManualEdits] = useState(() => emptyManualEdits());

  // Generated brief, checklist, and questions from CONFIRMED details only (latest version if any)
  const rawDerivedOutputs = useMemo(
    () =>
      activeVersion
        ? buildBriefOutputs(activeVersion.items, activeVersion.decisions)
        : buildBriefOutputs(analysis.items, analysis.decisions),
    [activeVersion, analysis.items, analysis.decisions]
  );

  const activeManualEdits = useMemo(
    () => (activeVersion ? normalizeManualEdits(activeVersion.manualEdits) : manualEdits),
    [activeVersion, manualEdits]
  );

  const derivedOutputs = useMemo(
    () => applyManualEditsToOutputs(rawDerivedOutputs, activeManualEdits),
    [rawDerivedOutputs, activeManualEdits]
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
    setHasManualEdits(hasAnyManualEdits(activeManualEdits));
  }, [derivedOutputs, activeManualEdits]);

  useEffect(() => {
    if (skipNextDerivedSyncRef.current) return;
    setQuestions(rawDerivedOutputs.questions);
  }, [rawDerivedOutputs]);

  const handleTextChange = (nextText) => {
    setRawText(nextText);
    setManualEdits(emptyManualEdits());
    setConfirmNewHistory(false);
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
  const questionnairesAvailable = Boolean(backendHealth.online && backendHealth.questionnaires?.available);
  const questionnaireUnavailableReason = healthChecking
    ? 'checking the server'
    : !backendHealth.online
      ? 'the server is offline (local mode)'
      : backendHealth.questionnaires?.reason === 'DATABASE_URL not configured'
        ? 'this server has no database'
        : 'the database is not available right now';
  const hasAnalysedContent = Boolean(!analysis.isEmpty || savedBriefInfo);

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
      // One line, and the rule-based review (analysis) is untouched.
      setAiError(aiFailureMessage(res));
      setAiProposals([]);
      return;
    }
    setAiProposals(res.proposals);
    showToast(
      `AI check complete (${res.proposals.length} verified, ${res.rejectedCount} rejected)${
        AI_PROVIDER_LABELS[res.provider] ? ` · answered by ${AI_PROVIDER_LABELS[res.provider]}` : ''
      }`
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

  // ----- Client reply loop -----
  const hasRequest = !analysis.isEmpty;
  const matchBase = activeVersion || { items: analysis.items, decisions: analysis.decisions };
  const replyMatch = useMemo(
    () =>
      hasRequest && !requestEdited
        ? matchReply({ version: matchBase, replyText, openQuestions: questions, aiProposals: replyAi.proposals, sourceTexts: importSources })
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [hasRequest, requestEdited, activeVersion, analysis, replyText, questions, replyAi.proposals, importSources]
  );
  const duplicateOf = chainMatches && replyText.trim() ? findDuplicateReply(chain, replyText) : null;
  const sampleForRequest = SAMPLE_REQUESTS.find((s) => s.text === normalizedRequest);
  const sampleReply = sampleForRequest ? SAMPLE_REPLIES[sampleForRequest.id] : null;

  const ensureChain = () => {
    if (chain || analysis.isEmpty) return;
    // Version 1 captures the current manual edits so nothing is lost when replies arrive.
    skipNextDerivedSyncRef.current = true;
    setChain(createChain(rawText, analysis, new Date(), manualEdits));
  };

  /**
   * @param {string} text
   * @param {{ sources?: string[]|null, title?: string }} [opts]  pass sources (or null) to replace the
   *   import state; typing keeps it (quotes must still come from the client's answers) until cleared.
   */
  const handleReplyChange = (text, opts) => {
    if (requestEdited) return;
    ensureChain();
    setReplyText(text);
    setReplyAi({ loading: false, error: null, proposals: [] });
    if (opts && 'sources' in opts) {
      setImportSources(opts.sources);
      setImportTitle(opts.title || '');
    } else if (!text.trim()) {
      setImportSources(null);
      setImportTitle('');
    }
  };

  const handleUsePendingImport = () => {
    if (!pendingImport || !hasRequest || requestEdited) return;
    handleReplyChange(pendingImport.text, { sources: pendingImport.sourceTexts, title: pendingImport.title });
    setReplyDecisions({});
    setReplyLabel('Questionnaire answers');
    setPendingImport(null);
  };

  const handleDecide = (id, value) => {
    setReplyDecisions((prev) => {
      const next = { ...prev };
      if (value === undefined) delete next[id];
      else next[id] = value;
      return next;
    });
  };

  const handleAcceptAllVerified = () => {
    if (!replyMatch) return;
    setReplyDecisions((prev) => {
      const next = { ...prev };
      replyMatch.updates.forEach((p) => {
        if (p.verified) next[p.id] = 'accept';
      });
      return next;
    });
  };

  const handleRejectAll = () => {
    if (!replyMatch) return;
    setReplyDecisions((prev) => {
      const next = { ...prev };
      [...replyMatch.updates, ...replyMatch.newScope].forEach((p) => {
        next[p.id] = 'reject';
      });
      replyMatch.changes.forEach((p) => {
        next[p.id] = 'keep';
      });
      return next;
    });
  };

  const handleApplyReply = () => {
    if (applyingRef.current || !chainMatches || !replyMatch) return;
    applyingRef.current = true;
    setApplyingReply(true);
    try {
      const accepted = new Set(Object.keys(replyDecisions).filter((k) => replyDecisions[k] === 'accept'));
      const res = applyReply(chain, {
        replyText,
        match: replyMatch,
        accepted,
        choices: replyDecisions,
        label: replyLabel,
        manualEdits: activeManualEdits,
      });
      if (res.error) {
        const messages = {
          'duplicate-reply': `This reply was already applied as version ${res.versionNumber}.`,
          'nothing-accepted': 'Accept at least one verified item first.',
          'empty-reply': 'Paste the client reply first.',
        };
        showToast(messages[res.error] || 'Could not create a version.');
        return;
      }
      setChain(res.chain);
      setManualEdits(normalizeManualEdits(res.version.manualEdits));
      setReplyText('');
      setReplyDecisions({});
      setReplyLabel('');
      setImportSources(null);
      setImportTitle('');
      setReplyAi({ loading: false, error: null, proposals: [] });
      showToast(`Version ${res.version.number} created — steps 4–6 now show it`);
    } finally {
      setApplyingReply(false);
      setTimeout(() => {
        applyingRef.current = false;
      }, 0);
    }
  };

  const handleRestoreVersion = (number) => {
    if (!chainMatches) return;
    const res = restoreVersion(chain, number);
    if (res.error) return;
    setChain(res.chain);
    setManualEdits(normalizeManualEdits(res.version.manualEdits));
    showToast(`Version ${number} restored as version ${res.version.number}`);
  };

  const handleDeleteLocalData = async () => {
    if (!confirmDeleteLocal) {
      setConfirmDeleteLocal(true);
      return;
    }
    setConfirmDeleteLocal(false);
    storeGenRef.current += 1;
    pendingSaveRef.current = null;
    setChain(null);
    await storeRef.current.clear();
    setImportSources(null);
    setImportTitle('');
    setPendingImport(null);
    setReplyText('');
    setReplyDecisions({});
    setReplyLabel('');
    setReplyAi({ loading: false, error: null, proposals: [] });
    requestDraftDeletedRef.current = rawTextRef.current;
    clearRequestDraft();
    showToast('Reply history deleted from this browser');
  };

  const handleStartNewHistory = async () => {
    if (!confirmNewHistory) {
      setConfirmNewHistory(true);
      return;
    }
    setConfirmNewHistory(false);
    storeGenRef.current += 1;
    await storeRef.current.clear();
    setReplyText('');
    setReplyDecisions({});
    setReplyLabel('');
    if (analysis.isEmpty) {
      setChain(null);
    } else {
      skipNextDerivedSyncRef.current = true;
      setChain(createChain(rawText, analysis));
    }
    showToast('Started a new version history for the edited request');
  };

  const handleRunReplyAi = async () => {
    if (!aiAvailable || !aiEnabled || !replyText.trim()) return;
    setReplyAi({ loading: true, error: null, proposals: [] });
    const res = await extractWithAi(replyText);
    setReplyAi({ loading: false, error: res.ok ? null : aiFailureMessage(res), proposals: res.ok ? res.proposals : [] });
  };

  const commitManualEdits = (updater) => {
    const nextEdits = normalizeManualEdits(updater(activeManualEdits));
    setManualEdits(nextEdits);
    if (chainMatches) {
      setChain((prev) => updateLatestManualEdits(prev, nextEdits));
    }
  };

  // Editable field handlers
  const handleUpdateBriefField = (key, value) => {
    setHasManualEdits(true);
    setBriefFields((prev) =>
      prev.map((f) => (f.key === key ? { ...f, value } : f))
    );
    const baseField = rawDerivedOutputs.briefFields.find((f) => f.key === key);
    commitManualEdits((prev) => {
      const briefOverrides = { ...prev.briefOverrides };
      if (baseField && baseField.value === value) delete briefOverrides[key];
      else briefOverrides[key] = value;
      return { ...prev, briefOverrides };
    });
  };

  const handleResetEdits = () => {
    const empty = emptyManualEdits();
    setManualEdits(empty);
    if (chainMatches) {
      setChain((prev) => updateLatestManualEdits(prev, empty));
    }
    setBriefFields(rawDerivedOutputs.briefFields);
    setChecklist(rawDerivedOutputs.checklist);
    setQuestions(rawDerivedOutputs.questions);
    setHasManualEdits(false);
  };

  const handleToggleChecklistItem = (id) => {
    setHasManualEdits(true);
    const current = checklist.find((it) => it.id === id);
    const nextDone = current ? !current.done : true;
    setChecklist((prev) =>
      prev.map((it) => (it.id === id ? { ...it, done: !it.done } : it))
    );
    commitManualEdits((prev) => {
      const customIdx = prev.customChecklist.findIndex((c) => c.id === id);
      if (customIdx !== -1) {
        const customChecklist = prev.customChecklist.map((c) => (c.id === id ? { ...c, done: nextDone } : c));
        return { ...prev, customChecklist };
      }
      const checklistEdits = { ...prev.checklistEdits, [id]: { ...(prev.checklistEdits[id] || {}), done: nextDone } };
      return { ...prev, checklistEdits };
    });
  };

  const handleUpdateChecklistText = (id, text) => {
    setHasManualEdits(true);
    setChecklist((prev) =>
      prev.map((it) => (it.id === id ? { ...it, text } : it))
    );
    commitManualEdits((prev) => {
      const customIdx = prev.customChecklist.findIndex((c) => c.id === id);
      if (customIdx !== -1) {
        const customChecklist = prev.customChecklist.map((c) => (c.id === id ? { ...c, text } : c));
        return { ...prev, customChecklist };
      }
      const checklistEdits = { ...prev.checklistEdits, [id]: { ...(prev.checklistEdits[id] || {}), text } };
      return { ...prev, checklistEdits };
    });
  };

  const handleRemoveChecklistItem = (id) => {
    setHasManualEdits(true);
    setChecklist((prev) => prev.filter((it) => it.id !== id));
    commitManualEdits((prev) => {
      const customIdx = prev.customChecklist.findIndex((c) => c.id === id);
      if (customIdx !== -1) {
        return { ...prev, customChecklist: prev.customChecklist.filter((c) => c.id !== id) };
      }
      const checklistEdits = { ...prev.checklistEdits, [id]: { ...(prev.checklistEdits[id] || {}), removed: true } };
      return { ...prev, checklistEdits };
    });
  };

  const handleAddChecklistItem = (text) => {
    setHasManualEdits(true);
    const newItem = { id: `chk-custom-${Date.now()}`, text, quote: '', done: false };
    setChecklist((prev) => [...prev, newItem]);
    commitManualEdits((prev) => ({
      ...prev,
      customChecklist: [...prev.customChecklist, newItem],
    }));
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

  const detectedConflicts = useMemo(() => {
    if (!hasAnalysedContent) return [];
    return detectConflicts({ requestText: analysis.rawText, replyText });
  }, [hasAnalysedContent, analysis.rawText, replyText]);

  const syncMetaToChain = (nextScopeIds, nextConflictRes) => {
    setChain((prev) => {
      const base =
        prev && normalizeInputText(prev.requestText) === normalizeInputText(rawText)
          ? prev
          : hasAnalysedContent
            ? createChain(analysis.rawText, analysis, new Date(), manualEdits)
            : null;
      if (!base) return prev;
      return {
        ...base,
        acknowledgedScopeIds: normalizeAcknowledgedScopeIds(nextScopeIds),
        conflictResolutions: normalizeConflictResolutions(nextConflictRes),
      };
    });
  };

  const handleResolveConflict = (conflictId, nextState, conflict) => {
    const nextRes = { ...conflictResolutions, [conflictId]: nextState };
    setConflictResolutions(nextRes);
    syncMetaToChain(acknowledgedScopeIds, nextRes);
    if (conflict?.decisionKey && (nextState === 'keep_a' || nextState === 'keep_b')) {
      const chosen = nextState === 'keep_a' ? conflict.statementA?.quote : conflict.statementB?.quote;
      if (chosen) {
        handleUpdateBriefField(conflict.decisionKey, chosen);
        showToast(`Applied chosen statement to ${conflict.title}.`);
      }
    } else if (nextState === 'flagged') {
      showToast('Conflict flagged for client clarification.');
    }
  };

  const handleToggleScopeAck = (id) => {
    const nextIds = acknowledgedScopeIds.includes(id)
      ? acknowledgedScopeIds.filter((x) => x !== id)
      : [...acknowledgedScopeIds, id];
    setAcknowledgedScopeIds(nextIds);
    syncMetaToChain(nextIds, conflictResolutions);
  };

  const handleAckAllScope = (ids) => {
    const nextIds = Array.from(new Set([...acknowledgedScopeIds, ...ids]));
    setAcknowledgedScopeIds(nextIds);
    syncMetaToChain(nextIds, conflictResolutions);
  };

  const baselineVersionForScope = useMemo(() => {
    if (!hasAnalysedContent) return null;
    if (chainMatches && chain?.versions?.length) return chain.versions[0];
    return {
      number: 1,
      label: 'Original request',
      items: analysis.items,
      decisions: analysis.decisions,
      manualEdits,
    };
  }, [hasAnalysedContent, chainMatches, chain, analysis.items, analysis.decisions, manualEdits]);

  const cloudReadyChain = useMemo(() => {
    if (!hasAnalysedContent) return null;
    const base = chainMatches && chain ? chain : createChain(analysis.rawText, analysis, new Date(), manualEdits);
    return {
      ...base,
      acknowledgedScopeIds: normalizeAcknowledgedScopeIds(acknowledgedScopeIds),
      conflictResolutions: normalizeConflictResolutions(conflictResolutions),
    };
  }, [hasAnalysedContent, chainMatches, chain, analysis, manualEdits, acknowledgedScopeIds, conflictResolutions]);

  const handlePullCloudChain = (incomingChain) => {
    const verified = verifyChain(incomingChain);
    if (!verified?.chain) return;
    setRawText(verified.chain.requestText);
    setChain(verified.chain);
    const latest = latestVersion(verified.chain);
    setManualEdits(normalizeManualEdits(latest?.manualEdits));
    setAcknowledgedScopeIds(normalizeAcknowledgedScopeIds(verified.chain.acknowledgedScopeIds));
    setConflictResolutions(normalizeConflictResolutions(verified.chain.conflictResolutions));
    showToast(`Loaded Version ${latest?.number || 1} from cloud.`);
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 transition-colors dark:bg-slate-950 dark:text-slate-100">
      <Header
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        validatorStats={analysis.validatorStats}
        hasAnalysedContent={hasAnalysedContent}
        aiEnabled={aiEnabled}
        onRequestToggleAi={handleRequestToggleAi}
        backendHealth={backendHealth}
        healthChecking={healthChecking}
        serverWaking={serverWake === 'waking'}
        onOpenConnectDevice={() => setConnectModalOpen(true)}
      />

      <main className="mx-auto max-w-5xl space-y-6 px-4 py-6 sm:px-6">
        {serverWake === 'waking' && (
          <p
            role="status"
            data-testid="server-waking"
            className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100"
          >
            <span className="font-semibold">Waking up the server, the core review already works.</span> Saving,
            questionnaires and AI switch on by themselves when it is ready (free hosting can take up to a minute).
          </p>
        )}
        {serverWake === 'gave-up' && (
          <div
            role="status"
            data-testid="server-gave-up"
            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-300 bg-slate-50 px-4 py-2 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
          >
            <span>
              The server is not answering. Everything on this page still works in your browser; saving, questionnaires and
              AI need the server.
            </span>
            <button
              type="button"
              onClick={() => {
                setServerWake('idle');
                setHealthChecking(true);
                setHealthAttempt((n) => n + 1);
              }}
              className="rounded-lg border border-slate-300 bg-white px-3 py-1 text-xs font-semibold text-slate-800 hover:bg-slate-100 dark:border-slate-600 dark:bg-slate-800 dark:text-slate-100"
            >
              Try again
            </button>
          </div>
        )}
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

        <HowItWorks />

        {/* 1. Paste the request */}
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

        {/* 2. Review (Quote validator, Highlighted original, 12-decision check, Extracted findings) */}
        <ExtractionReview
          rawText={analysis.rawText}
          items={analysis.items}
          decisions={analysis.decisions}
          validatorStats={analysis.validatorStats}
          activeItemId={activeItemId}
          onSelectItem={setActiveItemId}
          isEmpty={analysis.isEmpty}
        />

        {/* Conflict Detection (shows whenever contradictory statements are found) */}
        <ConflictDetectorPanel
          conflicts={detectedConflicts}
          resolutions={conflictResolutions}
          onResolveConflict={handleResolveConflict}
          onCopyConflictQuestion={(q) => handleCopyText(q, 'Conflict clarifying question')}
        />

        {/* 3. Suggested options */}
        <GuidedOptions
          detectedTypeInfo={detectedTypeInfo}
          selectedTypeId={selectedTypeId}
          onSelectTypeId={setSelectedTypeId}
          chosenOptionIds={chosenOptionIds}
          onToggleOption={handleToggleOption}
          onClearChosen={() => setChosenOptionIds(new Set())}
          hasAnalysedContent={hasAnalysedContent}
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

        {/* 4. Draft brief, 5. Deliverables checklist, 6. Questions for the client */}
        {activeVersion && activeVersion.number > 1 && (
          <p
            role="status"
            data-testid="active-version-banner"
            className="rounded-lg border border-blue-200 bg-blue-50 px-4 py-2 text-sm text-blue-900 dark:border-blue-900 dark:bg-blue-950/40 dark:text-blue-100"
          >
            Steps 4–6 show <strong>version {activeVersion.number}</strong> ({activeVersion.label}), built only from
            verified quotes in the request and accepted reply answers. See step 8 for the history.
          </p>
        )}

        <BriefOutputs
          hasAnalysedContent={hasAnalysedContent}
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
          questionnairePanel={
            <QuestionnaireCreate
              questions={questions}
              available={questionnairesAvailable}
              unavailableReason={questionnaireUnavailableReason}
              onBeforeCreate={ensureChain}
              onCopy={handleCopyText}
            />
          }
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

        <ExportBar
          hasAnalysedContent={hasAnalysedContent}
          briefFields={briefFields}
          checklist={checklist}
          questions={questions}
          items={matchBase.items}
          decisions={matchBase.decisions}
          versions={chainMatches && chain ? chain.versions : []}
          versionNumber={activeVersion?.number || 1}
          projectType={detectedTypeInfo?.label || ''}
          approval={cloudApproval}
          conflicts={detectedConflicts}
          onExported={(name) => showToast(`Downloaded ${name}`)}
        />

        <ClientReply
          hasRequest={hasRequest}
          replyText={replyText}
          onReplyChange={handleReplyChange}
          sampleReply={sampleReply}
          onUseSampleReply={() => sampleReply && handleReplyChange(sampleReply.text, { sources: null })}
          importTitle={importSources ? importTitle || 'questionnaire' : ''}
          pendingImport={pendingImport}
          onUsePendingImport={handleUsePendingImport}
          onDiscardPendingImport={() => setPendingImport(null)}
          match={replyMatch}
          decisions={replyDecisions}
          onDecide={handleDecide}
          onAcceptAllVerified={handleAcceptAllVerified}
          onRejectAll={handleRejectAll}
          label={replyLabel}
          onLabelChange={setReplyLabel}
          onApply={handleApplyReply}
          applying={applyingReply}
          duplicateOf={duplicateOf}
          nextVersionNumber={(activeVersion?.number || 1) + 1}
          requestEdited={requestEdited}
          onStartNewHistory={handleStartNewHistory}
          onRestoreOriginalRequest={() => chain && handleTextChange(chain.requestText)}
          confirmNewHistory={confirmNewHistory}
          storageStatus={storageStatus}
          aiAvailable={aiAvailable}
          aiEnabled={aiEnabled}
          aiLoading={replyAi.loading}
          aiError={replyAi.error}
          onRunReplyAi={handleRunReplyAi}
        />

        <VersionHistory
          chain={chainMatches ? chain : null}
          onRestore={handleRestoreVersion}
          onCopy={handleCopyText}
          onDeleteAll={handleDeleteLocalData}
          confirmDelete={confirmDeleteLocal}
          onCancelDelete={() => setConfirmDeleteLocal(false)}
          busy={applyingReply}
        />

        {/* Scope Change Analysis (Feature 1) */}
        <ScopeChangePanel
          hasAnalysedContent={hasAnalysedContent}
          baselineVersion={baselineVersionForScope}
          currentVersion={activeVersion || baselineVersionForScope}
          openQuestions={questions}
          acknowledgedIds={acknowledgedScopeIds}
          onToggleAcknowledge={handleToggleScopeAck}
          onAcknowledgeAll={handleAckAllScope}
          onCopyReport={(text) => handleCopyText(text, 'Scope change report')}
        />

        {/* Cloud Version History, Client Approval, Live Workspace & Secure Device Pairing (Features 4–7) */}
        <CloudSyncPanel
          hasAnalysedContent={hasAnalysedContent}
          cloudAvailable={Boolean(
            backendHealth.online &&
              (backendHealth.cloudProjects?.available ?? backendHealth.database?.available)
          )}
          chain={cloudReadyChain}
          briefTitle={briefFields.find((f) => f.key === 'deliverable')?.value !== 'To be confirmed'
            ? briefFields.find((f) => f.key === 'deliverable')?.value
            : 'Project Brief'}
          onPullCloudChain={handlePullCloudChain}
          onImportClientAnswers={(text) => handleReplyChange(text, { sources: null })}
          onApprovalChange={setCloudApproval}
          onNotify={showToast}
        />

        <AccuracyPanel />
      </main>

      <AiConsentModal
        open={consentOpen}
        providers={(backendHealth.ai?.providers || []).filter((p) => p.configured).map((p) => p.name)}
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

      <ConnectDeviceModal
        open={connectModalOpen}
        onClose={() => setConnectModalOpen(false)}
        cloudAvailable={Boolean(
          backendHealth.online &&
            (backendHealth.cloudProjects?.available ?? backendHealth.database?.available)
        )}
        hasAnalysedContent={hasAnalysedContent}
        chain={cloudReadyChain}
        briefTitle={
          briefFields.find((f) => f.key === 'deliverable')?.value !== 'To be confirmed'
            ? briefFields.find((f) => f.key === 'deliverable')?.value
            : 'Project Brief'
        }
        onCopyText={handleCopyText}
        onCloudLinked={() => showToast('Cloud sync enabled for device pairing.')}
      />

      <Toast message={toastMessage} />
    </div>
  );
}
