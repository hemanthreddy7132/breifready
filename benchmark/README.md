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
