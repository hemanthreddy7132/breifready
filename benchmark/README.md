# BriefReady Extractor Accuracy Benchmark

Measures how well the rule-based extractor (`src/engine/extractor.js`) labels the 12 fixed
decisions and how often its **Confirmed** items are actually supported by the client's words.

```bash
npm run benchmark                  # tuning report + held-out headline numbers
npm run benchmark -- --errors      # also list tuning-split errors
node benchmark/check-dataset.mjs   # dataset integrity (also part of npm test)
```

## How the data was made — please read
- **The requests and the labels were authored by the AI coding agent (Claude) working on this
  project**, not collected from real clients and not labelled by an independent person. They are
  realistic, modelled on common freelance and agency enquiries, and several were written on
  purpose to probe known weaknesses (negation, hedging, questions, currencies, broken English).
  Because the same agent wrote the labels and is tuning the extractor, scores may be optimistic;
  an independent re-label of a sample is the most useful check a reader can do.
- Labels follow [LABELLING.md](LABELLING.md); `check-dataset.mjs` enforces that every gold quote is
  an exact substring and that rules F1 and R1 hold.
- **The baseline was first measured on all 62 requests before the split existed**
  (`baseline-v1.json`, dataset v1.0.0), and that run printed the full error list for all 62
  requests. The agent therefore saw some failures of requests that later landed in the held-out
  split. This is disclosed rather than hidden; it weakens, but does not remove, the value of the
  held-out numbers.
- **The split was then fixed and committed before any extractor tuning**: 40 tuning / 22
  held-out, stratified by primary tag, seed `20261217` (`split.mjs`). After the split, tuning
  uses only the tuning set; held-out failures are not printed (only headline numbers) until the
  final run (`--final`).
- Labels were corrected once after the split (v1.1.0: rules F1 and R1), from the labelling rules
  alone and before any tuning; see the commit history.

## Metrics
| Metric | Meaning | Target |
| --- | --- | --- |
| **Decision accuracy** (primary) | Correct Confirmed/Missing status over all request × decision labels. A Confirmed counts as correct only if its quote overlaps gold evidence. | ≥ 80% (promised in the Round 2 submission) |
| Confirmed-item precision | Share of Confirmed decision and feature items supported by gold evidence. | ≥ 90% |
| Assumption errors | Confirmed items overlapping negated, hedged or question phrases. | as low as possible |
| Decision F1 / precision / recall | Confirmed-class scores (secondary). | F1 ≥ 80% |

Because about 71% of gold labels are Missing, an extractor that always answers Missing would
already score about 71% accuracy; the report prints that reference next to accuracy.

## Baseline (extractor before Stage 1 changes, dataset v1.1.0)
| Split | Requests | Decision accuracy | Always-Missing reference | Confirmed-item precision | Assumption errors | Decision F1 |
| --- | --- | --- | --- | --- | --- | --- |
| Tuning | 40 | 87.9% | 70.8% | 85.3% | 17 | 75.9% |
| Held-out | 22 | 87.1% | 72.0% | 79.7% | 13 | 74.8% |

Recorded in `baseline-v1.1.json` (held-out: headline numbers only). `tests/benchmark.test.js`
fails `npm test` if either split drops below this baseline.

## Stage 1, fix 1 — context guard (hedging, questions, negation)
`src/engine/contextGuard.js` rejects a pattern match when, within its own clause, it is hedged
("maybe", "likely", "around 8 pages"), negated ("we do not need a cart") or asked ("Do you provide
hosting?"). Hedged and asked values become **Unclear** items, so the client is asked to confirm
them; negated items are simply not Confirmed. Negation still settles Users & roles ("No login
needed") and Revisions ("no revisions"). Tuned on the tuning split only.

| Split | Decision accuracy | Confirmed-item precision | Assumption errors | Decision F1 |
| --- | --- | --- | --- | --- |
| Tuning (40) | 87.9% → **91.0%** | 85.3% → **97.4%** | 17 → **1** | 75.9% → **81.7%** |
| Held-out (22, headline only) | 87.1% → **90.5%** | 79.7% → **96.6%** | 13 → **0** | 74.8% → **79.4%** |

Held-out decision F1 (79.4%) is still below its 80% target; recall is the weak side (about 68–70%):
Users & roles, feature vocabulary, apps named only as "app", and `Rs.`/lakh budgets are still missed.

**Rule change (17 Dec 2026):** an older regression test required "Target budget around 3k USD." to
stay Confirmed, which conflicted with LABELLING.md general rule 2. The labelling rule won: approximate
budgets are now Unclear like approximate counts, and that test's expectation was changed in its own
commit (see DECISIONS.md section 8). With this, tuning is 91.3% accuracy / 98.2% Confirmed precision /
0 assumption errors.

## Final result
Tuning stopped and the held-out split was evaluated once (`node benchmark/run.mjs --final`).
Results, the always-Missing reference and the full held-out failure list are in
[REPORT.md](REPORT.md) and `results.json` (both generated by `make-report.mjs`; a test fails if
`results.json` no longer matches the scorer). Held-out floors in `tests/benchmark.test.js` are now
set to the final results.
