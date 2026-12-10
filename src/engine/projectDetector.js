import { PROJECT_TYPES } from '../data/optionMenus.js';

/**
 * Detects the best-matching project type from the pasted request using
 * explicit keyword matches from `src/data/optionMenus.js`.
 * Never invents requirements; only selects which curated option menu to display.
 */
export function detectProjectType(rawText) {
  const text = typeof rawText === 'string' ? rawText : '';
  const lower = text.toLowerCase();

  if (!text.trim()) {
    const fallback = PROJECT_TYPES.find((p) => p.id === 'website') || PROJECT_TYPES[0];
    return {
      projectType: fallback,
      matchedKeywords: [],
      isDefault: true,
    };
  }

  let best = null;
  let bestScore = 0;
  let bestKeywords = [];

  for (const pt of PROJECT_TYPES) {
    const matched = [];
    for (const kw of pt.keywords) {
      if (lower.includes(kw.toLowerCase())) {
        matched.push(kw);
      }
    }

    // Weight payment-kyc only when true fintech/KYC/wallet/payout signals appear.
    // A bare "payment" or "payments" mention alone (common in stores) must NOT trigger payment-kyc.
    let score = matched.length;
    if (pt.id === 'payment-kyc') {
      const strongSignals = matched.filter(
        (kw) => kw !== 'payment' && kw !== 'payments'
      );
      if (strongSignals.length === 0) {
        score = 0;
      } else {
        const hasKyc = lower.includes('kyc') || lower.includes('identity verification') || lower.includes('aml');
        const hasPayment = lower.includes('payment') || lower.includes('wallet') || lower.includes('payout');
        if (hasKyc && hasPayment) {
          score += 5;
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = pt;
      bestKeywords = matched;
    }
  }

  if (!best) {
    const fallback = PROJECT_TYPES.find((p) => p.id === 'website') || PROJECT_TYPES[0];
    return {
      projectType: fallback,
      matchedKeywords: [],
      isDefault: true,
    };
  }

  return {
    projectType: best,
    matchedKeywords: bestKeywords,
    isDefault: false,
  };
}
