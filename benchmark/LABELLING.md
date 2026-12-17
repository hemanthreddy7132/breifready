# BriefReady Benchmark — Labelling Rules (v1.1.0)

These rules define the gold labels in [`dataset.json`](dataset.json). They were written **before** any
extractor change, and labels follow these rules, not what the current extractor outputs. If a rule
and a label disagree, the label is the bug.

## Honesty note about the data
The 62 requests are **authored by us**, modelled on common freelance and agency enquiries (email,
WhatsApp, marketplace posts). They are not real client messages, contain no personal data, and some
were written specifically to probe known weaknesses (negation, hedging, questions, currencies,
broken English). Results on this set describe these cases, not every real client.

## What is labelled per request
| Field | Meaning |
| --- | --- |
| `id`, `tags` | Stable id and categories (e.g. `negation`, `tentative`, `currency`). |
| `text` | The client request, exactly as pasted. |
| `confirmed` | For each of the 12 decisions that the text **settles**, a list of evidence quotes. A decision not listed is gold **Missing**. |
| `features` | Concrete features the client actually asks for (not negated, not hedged). Used for feature-level precision. |
| `unclear` | Vague or hedged phrases a reviewer should flag. Recall only; informational. |
| `notConfirmed` | Phrases that look like facts but must **not** be Confirmed (negated, hedged, asked as a question). Any Confirmed quote overlapping one of these is an error. |
| `note` | Optional reasoning for a hard call. |

Every quote in `confirmed`, `features`, `unclear` and `notConfirmed` must be an exact substring of
`text` (case-insensitive). `node benchmark/check-dataset.mjs` enforces this.

## General rules
1. **Confirmed means settled.** The text states the decision as a fact or requirement.
2. **Hedged = Missing.** Words such as *maybe, possibly, perhaps, probably, likely, hopefully, ideally,
   roughly, around, about, approximately, tentative, aiming for, not sure, TBD, flexible, could slip*
   attached to the value make the decision Missing.
3. **Questions = Missing.** A value that only appears in a question to the freelancer
   ("Can you do it by June 1?", "Is $500 enough?") is not settled.
4. **Negation = not that thing.** "No login needed", "We don't need a cart", "not a website" never
   confirm the negated item. A negation can still *settle* a decision when it defines it
   (e.g. "No login needed" settles Users and roles as public-only).
5. **Open-ended lists = Feature list Missing.** "etc.", "and more", "things like that",
   "like Uber/Amazon/Notion" leave the feature list Missing even when some features are named
   (the named ones still go in `features`).
6. **Evidence is the shortest phrase that settles the decision.** Several evidence quotes may be
   listed; overlapping any one of them counts as a match.
7. **F1 — Feature list evidence equals `features`.** When Feature list is Confirmed, its evidence
   list is exactly the request's `features` list (no feature counted in one and not the other).
   *Added in v1.1.0 after store-04, pay-03, pay-05, mob-06 and misc-02 had features missing from
   their Feature list evidence.*
8. **R1 — Phone-friendly web is responsive web.** "works on phones", "mobile-friendly",
   "responsive" or similar wording about a site settles **Platform = responsive web**. It is not a
   separate platform: it never confirms iOS, Android, "both stores" or a mobile app.
   *Added in v1.1.0; applied to every request (only web-05 uses such wording; its label already
   followed the rule).*

## Per-decision rules
| Decision | Confirmed when the text… | Missing when… |
| --- | --- | --- |
| `deliverable` | names the product type: website/site, landing page, online store/shop, app (any), dashboard, admin panel, portal, API. | only undecided options are given, or no product is named. |
| `platform` | names an OS, store, stack or runtime: iOS, Android, "both stores", web/web app/portal, "works on phones" (responsive web), Shopify, WordPress, Webflow, WooCommerce, React, Next.js, Flutter, React Native. A bare "website" does **not** settle platform. | the platform is undecided or only implied. |
| `pageCount` | gives an exact number of pages/screens, or a complete named list. | the count is hedged or vague ("a few", "about 10", "4 or 5"). |
| `featureList` | names at least one concrete feature and has no open-ended marker. | no concrete feature, or an open-ended marker (rule 5). |
| `deadline` | gives a calendar date, quarter, month-end, or fixed duration ("within 30 days", "in 10 weeks"). | hedged, a question, seasonal ("before summer"), or urgency only (ASAP, soon). |
| `budget` | gives an amount, range, ceiling ("under ₹60,000") or rate, in any currency or notation (`$`, USD, `Rs.`, rupees, lakh, `€`, `£`, `k`). | hedged, TBD/flexible, a question, or only adjectives (cheap, reasonable). |
| `contentSupply` | says who supplies the main content — text/copy or images/photos. A logo alone is not enough. | unknown, uncertain, or only the logo is mentioned. |
| `designStyle` | points to a design artifact: Figma file/mockups, brand guidelines/book, style guide, wireframes, colour codes, or "match/same look as our existing X". | only adjectives (modern, clean, sleek) or a brand comparison ("like Apple's"). |
| `hostingDomain` | states the hosting provider, domain ownership, or who sets up/manages hosting or domain. | unknown, hedged, or asked as a question. |
| `usersRoles` | names at least one user type with what it can do, or states the access model ("no login", "public visitors only", "read-only for everyone"). | users are implied only ("user registration") without types or access model. |
| `definitionOfDone` | states acceptance or completion criteria ("done when…", "acceptance criteria:", a test or score that must pass). | no criteria. |
| `revisions` | gives a number of revision rounds, including none/unlimited. | hedged or asked. |

## How the benchmark scores (implemented in a later commit)
- **Decision detection**: for each request × 12 decisions, predicted status vs gold status.
  A predicted Confirmed counts as correct only if gold is Confirmed **and** the predicted quote
  overlaps a gold evidence quote. Reported as accuracy and Confirmed-class precision/recall/F1.
- **Confirmed-item precision**: every Confirmed decision and Confirmed feature the extractor outputs
  is correct only if it overlaps gold evidence (decisions) or a gold `features` quote (features),
  and does not overlap a `notConfirmed` phrase.
- Constraint/responsibility extras are not labelled in v1 and are excluded from scoring.
- Targets (from SUBMISSION.md): ≥ 90% Confirmed-item precision, ≥ 80% F1 on 12-decision detection.
  Measured scores are reported honestly, including any target not met.
