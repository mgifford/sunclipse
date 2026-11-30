# Independent review packet — Sunclipse Phase 0

**Status:** Four reviews received (two same-family, two cross-family), reconciled. Implementation has not started.
**Baseline commit:** `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f`
**Baseline date:** 2026-09-13
**Review date:** 2026-11-30
**Related:** `current-implementation.md`, `proposed-architecture.md`,
`reviewer-a.md`, `reviewer-b.md`, `reviewer-c.md`, `reviewer-d.md`,
`tests/fixtures/observations/2026-11-30-bangkok/`.

## 1. Purpose

This packet asks two reviewers to challenge the current implementation and the
proposed architecture before any application code is changed. It is not an approval
exercise. Agreement is not evidence. A reviewer must state when a claim is
unverifiable from the available data.

The mandatory product context is in the requester’s brief:

- preserve the static GitHub Pages deployment and the Fuller terminology;
- prioritise reliable planning over an impressive score;
- never present expired arrival guidance as actionable;
- prioritise browser geolocation over automatic IP geolocation;
- separate confidence from quality;
- make missing data explicit;
- provide diagnostics, observations and regression tests;
- document limitations and empirical validation.

## 2. Materials

| Material | Location |
| --- | --- |
| Source | `index.html` (2,228 lines; reviewed SHA above) |
| Documentation | `README.md` |
| Deployment | `.github/workflows/deploy.yml` |
| Current analysis | `docs/reviews/current-implementation.md` |
| Proposed design | `docs/reviews/proposed-architecture.md` |
| Bangkok case | `tests/fixtures/observations/2026-11-30-bangkok/` |
| Published app | <https://mgifford.github.io/sunclipse/> |
| Live/local identity | SHA-256 `03fe98545d9136d098ce0539a86b5907b9df43606a1a3106abab9614838f96a9` for both |

Repository facts verified at review time:

- No tests, no `package.json`, no test runner.
- No open issues; three merged pull requests (#1 corridor sampling, #2 satellite
  map, #3 “Also in the sky”); no releases.
- One repository workflow, plus the legacy Pages build workflow.
- The published page is byte-identical to the reviewed commit and still contains
  the CARTO key placeholder.
- The only runtime dependencies are SunCalc (CDN), Leaflet (lazy CDN), and the
  third-party APIs listed in the README.

## 3. Reviewer roles

### Reviewer A — software architecture and correctness

Required focus:

- asynchronous state management and race conditions;
- location detection, permission states, accuracy and confirmation;
- timezone handling and forecast timestamp alignment;
- solar event calculation and event scheduling;
- countdown implementation and browser lifecycle;
- API request efficiency, caching and abort behaviour;
- accessibility and keyboard/focus behaviour;
- security and privacy;
- regression test design and coverage.

### Reviewer B — meteorological and scientific validity

Required focus:

- cloud-cover interpretation and layer overlap;
- cloud opacity/optical thickness and illumination geometry;
- solar geometry and viewing-window assumptions;
- observer visibility and obstruction;
- forecast resolution, lead time and model uncertainty;
- aerosol assumptions;
- the proposed scoring algorithms and confidence model;
- scientific limitations and empirical validation methodology, including the
  Bangkok suspected false positive.

Both reviewers are asked to challenge the assumptions in the requester’s brief,
not merely approve them. If a proposed requirement is scientifically or
architecturally unsound, say so and explain why.

## 4. Required output format

Each reviewer must provide:

1. **Summary verdict** — is the current implementation reliable enough to plan
   around? Is the proposed architecture sound enough to implement? What must change
   first?
2. **Findings** — one per issue, with:
   - severity (`critical` / `high` / `medium` / `low`);
   - file and line references (or document section for architecture issues);
   - supporting evidence (code path, test, calculation, authoritative reference);
   - proposed correction;
   - regression test that would catch it;
   - remaining uncertainty.
3. **Challenge to the brief** — requirements that are wrong, incomplete,
   unverifiable, or likely to cause harm/overreach.
4. **Scientific limitations** (Reviewer B) — what the available data cannot
   support, and what claims must be removed or qualified.
5. **Test plan** — deterministic tests, fixtures and browser checks that should
   exist before implementation is accepted.
6. **Uncertainties and references** — explicit unknowns; links to authoritative
   documentation where appropriate.
7. **Independence statement** — model/provider used, whether the reviewer had
   access to the other reviewer’s report, and any conflicts.

Reviewers must not modify application code. They may write their report to a file
under `docs/reviews/` if instructed by the dispatching agent.

## 5. Baseline claims to challenge

The lead reviewer’s current analysis asserts the following. Reviewers should
verify, qualify or refute them:

1. `runPrediction()` can mix data from two locations because its async callback
   reads mutable global state (`index.html:1595-1657`, `1700-1710`).
2. A failed forecast leaves the previous location’s score/timeline visible
   (`index.html:1659-1662`).
3. Missing weather values are coerced into favourable/neutral factors
   (`index.html:1068-1144`); an all-null response produced 22/100.
4. The countdown depends on a successful weather request, runs a 1 s timer, and
   does not roll over after expiry (`index.html:1434-1444`, `1657`).
5. The location hierarchy is reversed: IP first, browser geolocation only on
   click; network fixes are labelled “Exact (GPS)” (`index.html:1713-1784`,
   `2224`).
6. The score model’s mid/high average and weak low-cloud penalty are not a
   defensible estimate of observer-visible colour (`index.html:1068-1091`).
7. Fixed minute offsets are presented as astronomical/peak windows
   (`index.html:1295-1360`), and “astronomical” is factually wrong for SunCalc’s
   −0.833° event.
8. Search results introduce axe `list` and `aria-allowed-role` violations; focus
   is lost after result selection and saved-place removal (`index.html:619`,
   `1789-1832`, `1998-2003`).
9. The map failure state leaves a visible empty panel; the Leaflet wait interval
   can leak (`index.html:2036-2058`, `2173-2189`).
10. There is no cache, timeout, abort, diagnostics, confidence, observation store
    or test suite.
11. The Bangkok 98/100 observation is a suspected false positive, but the
    supporting data are incomplete and cannot establish the cause.

## 6. Evidence baseline

The lead reviewer ran the following against the reviewed commit. Reviewers may
re-run or challenge the method.

| Check | Result |
| --- | --- |
| Inline JS parse | Pass |
| axe-core 4.10.2, default state | 0 violations; 3 incomplete contrast checks (SVG/emoji) |
| axe-core 4.10.2, search results visible | `list` (serious), `aria-allowed-role` (minor) |
| html-validate 9.7.1 | 1 error: `aria-label` on `#loc-results` |
| Reflow 320 px / 100% | No horizontal scroll |
| Reflow 640 px / 200% | No horizontal scroll |
| Reflow 1280 px / 200% | No horizontal scroll |
| Map open | Leaflet loaded, 12 tiles, radar fallback, no map exception |
| All-null weather fixture | 22/100, all fields `n/a` |
| Failed forecast after success | Previous 98/100 remained |
| Two-location race | Status B, data A |
| Delayed IP after saved place | IP overwrote the saved place |
| Peak-window countdown | `00:00 until Peak Cloud Burn`; SR “About 0 minutes” |
| Focus after selection/removal | `document.activeElement` = `<body>` |

These are reproducible with Playwright route interception, fake clocks and
`axe-core`. They are not a substitute for manual assistive-technology testing.

## 7. Specific questions for Reviewer A

1. Is the proposed request-context/abort/sequence pattern sufficient for all
   interleavings (weather, IP, GPS, search, diagnostics export)?
2. Is the scheduler’s event generation robust across DST, the International Date
   Line, polar day/night and date boundaries? What is the correct algorithm?
3. What is the actual Open-Meteo contract for `timeformat=unixtime`, multi-location
   requests, model metadata and forecast limits? Which assumptions in the proposal
   are unverified?
4. Does the proposed countdown state machine handle overlapping windows, clock
   jumps, tab suspension and event rollover without stale guidance?
5. Are the proposed modules testable with the native Node test runner without
   brittle DOM shims? What should be pure?
6. What accessibility problems are likely in the 72-hour table, diagnostics panel,
   observation form and light/forced-colours themes?
7. Are the cache and request-budget proposals realistic for a static GitHub Pages
   app and the providers’ terms/limits?
8. Are there security/privacy gaps in local photo storage, EXIF removal,
   diagnostics export and the CARTO key injection?

## 8. Specific questions for Reviewer B

1. Is `cloud_cover` the right primary total, and how should overlapping layers be
   represented when only coverage percentages are available?
2. Does the multiplicative `illumination × colour × visibility` model over-penalise
   or double-count correlated factors? What alternatives are more defensible?
3. Under what conditions can a 100% high-cloud layer be vividly illuminated? How
   should optical thickness/opacity be treated when unavailable?
4. What solar-altitude thresholds are defensible for colour/viewing windows, and
   how do they vary with latitude, season and cloud altitude?
5. How should observer visibility be modelled from low/mid cloud, precipitation,
   weather code, fog and horizontal visibility?
6. Is AOD a useful colour predictor at Open-Meteo’s resolution? What are its
   limitations?
7. What forecast resolution, lead time and ensemble evidence is needed before a
   confidence label is meaningful?
8. How should the Bangkok case be used without overfitting? What additional data
   would be required to classify it conclusively?
9. What empirical validation design is feasible for a volunteer-run static app,
   and which metrics are appropriate for an ordinal colour scale?
10. Which claims in the current UI and proposed architecture must be removed or
    qualified as unsupported?

## 9. Independence and model disclosure

The requester asked for at least one independent LLM, preferably from a different
model family. Four reviews were obtained:

| Reviewer | Model / provider | Family | Access |
| --- | --- | --- | --- |
| A | DeepSeek-V4.1-Flash (`deepseek-account/deepseek-flash`) | DeepSeek | isolated subagent |
| B | DeepSeek-V4.1-Flash (`deepseek-account/deepseek-flash`) | DeepSeek | isolated subagent |
| C | `openai/gpt-oss-120b` via Hugging Face Inference Providers | OpenAI open-weight | cross-family API |
| D | `google/gemma-4-31B-it` via Hugging Face Inference Providers | Google Gemma | cross-family API |

A and B are independent instances but the same family as the lead. C and D are
genuinely different model families and did **not** receive the A/B reports. C and
D reviewed the same code, README, current implementation, proposed architecture,
Bangkok fixture and deployment workflow. Their reports are `reviewer-c.md` and
`reviewer-d.md`.

The cross-family reviews satisfy the “at least one independent LLM, preferably
from a different model family” requirement. They are still LLM reviews, not
scientific validation. Reviewer C’s line references are approximate and some are
off by a few hundred lines; its substantive findings were checked against the
code and reconciled. Reviewer D is more grounded in the actual scoring code but
proposes a hard visibility threshold that is a hypothesis, not a validated rule.

Earlier attempts to use locally authenticated CLIs failed (Claude OAuth expired,
Codex refresh 401, Gemini interactive sign-in required, Copilot monthly quota
exceeded). The Hugging Face Inference Providers route provided the cross-family
access. No fabricated review was used.

## 10. Reviewer A report

**Path:** [`reviewer-a.md`](reviewer-a.md) (1,037 lines).
**Model:** DeepSeek-V4.1-Flash, isolated instance; same family as the lead.
**Verdict:** The current app is a usable prototype but **not reliable enough to
plan around**. The proposed architecture is directionally sound but **not
implementable as written** until deployment, async identity, missing-data/time
contracts, countdown, and measurable gates are fixed.

Highest-severity findings:

1. **Critical — stale location result.** Reproduced live: after selecting a new
   place and forcing the forecast to HTTP 500, the old 98/100, bearing, timeline
   and score remained under the new place name while the countdown recomputed
   from the new event.
2. **Critical — races.** Shared mutable state; IP, GPS and search have no request
   identity/cancellation; late responses can mix locations and corrupt visit
   history.
3. **Critical — missing data.** Nulls become 0/0.5; all-null yields 22/100; total
   cloud 100/mid 34/high 100 yields 98 with “partial overhead cloud”.
4. **High — time.** One offset for every row; Open-Meteo documents DST being
   ignored for ISO responses; invalid zones silently use device time; parse
   failure falls back to row 0.
5. **High — countdown.** Starts only after weather success, never rolls over,
   shows `00:00` inside a peak window, runs 1 s timers while hidden and can
   announce “0 minutes”.
6. **High — location/privacy.** IP-first without consent; network fixes labelled
   “Exact (GPS)”; IP 429 left an empty first-run page with no chooser.
7. **High — architecture/deploy.** The proposed one-`sequence`/one-`activeRequest`
   pattern can cancel unrelated work or swallow aborts; `deviceContext.now` is
   frozen; `forecast_days=4` is not 72 h plus margin; the `src/` split breaks a
   workflow that copies only `index.html`; the Actions artifact is not what the
   live site serves today.
8. **Accessibility.** axe `list` (serious) and `aria-allowed-role` when search
   results are visible; focus falls to `<body>`; 320 px/200% text overflows to
   610 px (matrix-dependent, not a proven 1.4.4 failure); html-validate’s
   `aria-label`-on-`<ul>` claim is disputed by axe/ARIA.
9. **Security/privacy/attribution.** No SRI/CSP; raw CARTO secret interpolation;
   automatic IP; missing CAMS/GeoNames attribution; photo export/EXIF tests not
   specified.

Reviewer A also corrected two lead claims: `nextEvent` steps by absolute
`+86400000`, not a “device-relative” date (the device-local logic is in
`recordVisit`/`dayStamp`/`eventMin`), and the skip-link focus gap is a
best-practice issue, not a proven WCAG failure without AT evidence.

## 11. Reviewer B report

**Path:** [`reviewer-b.md`](reviewer-b.md) (401 lines).
**Model:** DeepSeek-V4.1-Flash, isolated instance; same family as the lead.
**Verdict:** The current 0–100 score is **not scientifically defensible as a
prediction of observer-visible colour**. It is an unvalidated heuristic with
structural flaws. The proposed architecture is structurally better (total cloud
primary, separate components, null policy, diagnostics, v1 retained) but
under-specified/overconfident on the multiplicative model, the −6°/+6° window,
AOD, confidence labels and the 0–4 scale.

Key numerical reproductions using the current functions:

| Case | Score | Band |
| --- | ---: | --- |
| Bangkok post-hoc 06:00 (total 100, mid 34, high 100, low 1) | 98 | Vivid |
| Bangkok post-hoc 05:00 (total 100, mid 100, high 99, low 9) | 72 | High |
| 100% local low cloud, clear distant corridor | 94 | Vivid |
| All local layers 100%, clear corridor | 67 | Moderate |
| 100% thin high cirrus | 97 | Vivid |
| 100% thick mid altostratus | 96 | Vivid |
| Horizon missing, good canvas | 98 | Vivid |
| Humidity missing, good visibility | 99 | Vivid |
| All null | 22 | Low/Obscured |

Highest-severity findings:

1. **Critical — invalid mid/high average; total cloud unused.** Layer area
   fractions are not averageable, and the 30–70% plateau gives full canvas credit
   to physically different skies.
2. **Critical — observer obstruction can be total while the score is “Vivid”.**
   The local-low penalty is capped at 5 points; a distant clear corridor can
   dominate. The terrain slider never enters the score.
3. **Critical — missing values become fabricated evidence.** Null humidity gives
   full dry-air credit; null canvas becomes “little cloud”; missing horizon can
   yield 98.
4. **High — cloud optical thickness/opacity is unavailable and unmodelled.** A
   thin cirrus shield and a thick altostratus deck score within one point.
5. **High — the 50/100/150 km low-cloud corridor is not a horizon/line of sight.**
   At 150 km a same-height line of sight is ~0.7° below horizontal; a 1 km cloud
   subtends <0.4°.
6. **High — fixed minute offsets and “astronomical” labels are physically wrong.**
   The same peak window corresponds to about −5.0° to −2.8° at Bangkok and
   −1.5° to −1.1° at Reykjavík; “civil twilight ends” at +25 min is wrong at high
   latitudes; Open-Meteo layers are ≤3/3–8/≥8 km, not 2–6/>6.
7. **High — the proposed −6°/+6° colour window is too broad.** At −6° only clouds
   above ~35 km (or noctilucent clouds) are sunlit; use Earth’s-shadow geometry
   per layer height.
8. **High — the multiplicative model double-counts correlated factors.** It is
   not a probability and over-penalizes ordinary good conditions; prefer an
   additive model with caps or a soft obstruction cap.
9. **High — AOD is a weak, coarse (CAMS ~11 km Europe/~45 km global), column-
   integrated predictor.** The 0.10–0.35 “sweet spot” and 15% weight are
   unsupported; demote it and remove “enhancing the colour”.
10. **High — model resolution/lead time/uncertainty are absent.** The standard
    response has no model/run; `best_match` can vary. The 0.25° ensemble at
    Bangkok showed total cloud p10–p90 ≈45–100% at the event hour while the
    deterministic value was 100%.
11. **High — confidence labels are uncalibrated and “insufficient” is a data
    state.** Replace “confidence” with evidence quality plus reasons; no
    probability language.
12. **Medium — “Measured/live”, “Prediction Score”, 0–100 precision and “Skip”
    overstate the data.** The values are hourly model output.
13. **Medium — the 0–4 scale is under-specified.** Separate intensity, extent and
    duration; publish anchors; test inter-rater agreement.
14. **Medium — SunCalc azimuth convention is version-specific; horizon-distance
    formula uses provider elevation as height above terrain; “clouds 100+ km out”
    is not established.**

## 12. Cross-family Reviewer C — architecture and correctness

**Path:** [`reviewer-c.md`](reviewer-c.md) (26 KB).
**Model:** `openai/gpt-oss-120b` via Hugging Face (OpenAI open-weight family).
**Verdict:** The current app is **not reliable enough for planning**. The
proposed request-context/abort/selection-epoch architecture is mostly sound but
must cover every async entry point, clear stale UI before awaiting, and make
`fetchJsonSafe` reject on abort. The scheduler, Open-Meteo contract and no-build
module split are feasible with explicit changes.

Key findings:

- **Critical:** failed forecast leaves old score/timeline/countdown; global state
  races; null scoring fabricates a positive score; countdown depends on weather
  and never rolls over.
- **High:** IP-first location and mislabelled “Exact (GPS)”; no device/location
  timezone warning; scoring ignores total cloud and over-rewards high cloud;
  fixed-minute “peak” windows and “astronomical” labels.
- **Medium:** no 72 h generator; no evidence quality; no diagnostics/observations;
  search `role=status` inside `<ul>`; dark-only theme and 30 px map controls; no
  fetch timeout/abort/cache; Leaflet interval leak; no SRI/CSP; geolocation error
  constants; horizon-distance claim; corrupt saved storage; `window.prompt`; no
  `noscript`; privacy/favicon/duplicate place names.

Reviewer C's line references are approximate (for example it cites `WEIGHTS` near
958 rather than 894 and the search status near 1376 rather than 1789); the
substantive findings match the code and are included after checking.

## 13. Cross-family Reviewer D — meteorological and scientific validity

**Path:** [`reviewer-d.md`](reviewer-d.md) (11 KB).
**Model:** `google/gemma-4-31B-it` via Hugging Face (Google Gemma family).
**Verdict:** The current app is **unreliable for planning** because the score can
label a blocked or optically thick overcast sky as vivid. The proposed
architecture is implementable and scientifically more defensible **if it moves
from “prediction” to “potential”**; the additive-with-caps model is still a
heuristic. Missing-data policy and observer-visibility cap must come first.

Key findings:

- **Critical:** null data fabricates confidence; local obstruction is
  under-penalised (100% local low cloud can still score high).
- **High:** canvas ignores optical thickness and total cover; fixed-minute windows
  are not geometrically valid.
- **Medium:** AOD is misrepresented as a colour predictor; “astronomical” is
  factually wrong; horizon distance uses grid elevation.
- **Challenge:** reject the multiplicative model as default; use an
  obstruction-limited `min(potential, visibility limit)` model; remove
  “Vivid/Measured/Live/Prediction Score”; publish anchors/invariants.
- **Bangkok:** Reviewer D argues it is a model failure, not merely a suspected
  observation problem. The lead reconciliation keeps the classification
  “suspected false positive with incomplete data” while accepting that the
  mechanism is very likely a model failure (total cloud ignored, high cloud
  over-rewarded, opacity unknown). It still cannot be classified conclusively
  without the original inputs.

## 14. Reconciliation

### 14.1 What all reviewers agree on

- The solar timing/bearing foundation is sound; SunCalc’s apparent-horizon event
  at −0.833° is used correctly.
- The current score is not scientifically defensible as a 0–100 prediction of
  visible colour, and “Vivid Burn Expected” is unsupported.
- Total cloud must be primary; the `(mid + high) / 2` average and 30–70 plateau
  must go.
- Observer visibility/obstruction must be a separate component that can cap the
  result; the distant low-cloud corridor is not a horizon.
- Missing data must not become favourable evidence; essential missing data must
  produce “insufficient/provisional”, not a score.
- The countdown must not depend on weather, must not show `00:00`/expired
  guidance, and must roll over.
- IP-first location is wrong; source/accuracy/confirmation/timezone must be shown.
- Async work needs per-domain identity/cancellation and stale guards.
- AOD must be demoted; cloud optical thickness/height are major unknowns.
- Evidence quality must be separate from quality and never presented as
  probability.
- The deployment artifact/source and module split must be fixed before coding.
- No hard-coded Bangkok penalty; the case is a suspected false positive with
  incomplete data.

### 14.2 Disagreements, corrections and resolutions

| Issue | Reviewer position | Lead resolution |
| --- | --- | --- |
| `aria-label` on `#loc-results` | Reviewer A: axe does not flag it; ARIA permits naming a list; html-validate claim unconfirmed. Lead’s html-validate 9.7.1 run did report `aria-label-misuse`. | Treat html-validate as a validator-specific warning, not a confirmed WCAG failure. Remove the label as low-risk hygiene; the confirmed axe violations are the `role=status` `<li>` and broken list semantics. |
| 320 px/200% text overflow | Reviewer A: 610 px overflow; may not be a WCAG 1.4.4 failure; 320/400% reflow passes. | Matrix-dependent, not proven. Qualify the README claim, record 320/200 in the matrix, fix if feasible. Do not call the app “broken at 200%” without AT/zoom testing. |
| Ensemble availability | Reviewer B: 0.25° ensemble available, 24–100% spread; Reviewer A: model metadata absent; pricing page says paid. | Direct test returned 50 members on the free endpoint. Treat ensemble as optional/cached evidence quality, verify terms, do not make it a hard dependency. Standard response has no model/run; use `null`. |
| `deviceContext.now` | Reviewer A: frozen at startup, stale for later logic. | Accepted. Use `startedAt` + a `now()` port; do not use a frozen timestamp for countdown/events. |
| One `sequence`/`activeRequest` | Reviewer A: can cancel unrelated work or swallow aborts; no stale clear. | Accepted. Use per-domain request ids, a selection epoch, one controller per operation, timeouts, no AbortError swallowing, clear/mark stale at request start, and guard cache/visit writes. |
| Selection epoch scope | Reviewer C: bump on mode and terrain changes, not just location. | Accepted. `bumpSelectionEpoch()` runs on location, mode and any terrain/horizon change that affects the schedule or corridor. |
| `forecast_days=4` | Reviewer A: four local days, not 72 h from now; no past-window margin. | Accepted. Use `past_days=1&forecast_days=5` or explicit UTC dates; test 23:59/DST/IDL. Verified 144 hourly rows. |
| Scheduler algorithm | Reviewer C: step day-by-day, call SunCalc per day, keep finite events, dedupe; polar guard. | Accepted as the explicit implementation algorithm; add `Number.isFinite` and explicit “no event” records. |
| `astronomicalTime` | Reviewer A: the proposed field name repeats the mislabel. | Accepted. Rename to `apparentHorizonTime`; keep `astronomicalTwilightTime` for −18°. Reviewer D’s “Astronomical Event” wording is rejected; use “apparent sunrise/sunset”. |
| 15 modules | Reviewer A: over-scoped; only some are pure/testable. | Accepted. Start with five pure modules (`time`, `solar`/`scheduler`, `weather`/`cache`, `scoring`, `app`/`ui` composition) and inject ports; expand only on demonstrated need. |
| Model metadata schema | Reviewer C: omit fields the API never provides rather than include `null`. | Keep the keys with `null` plus an explicit `unavailable`/reason field; omitting keys makes the schema less reproducible. Document that `null` means “not provided”, not “known to be absent”. |
| Cache key | Reviewer C: include bearing bucket and terrain offset. | Accepted. Cache corridor samples by location, model config, bearing bucket and horizon/terrain state; main/AQ by location/time range. |
| `nextEvent` characterization | Reviewer A: steps by absolute `+86400000`, not “device-relative”; device-local logic is in visit history. | Corrected in `current-implementation.md`. |
| Skip link | Reviewer A: body focus is a best-practice gap, not proven 2.4.1. | Agree; add `tabindex="-1"`/focus target as a usability improvement, not a proven failure. |
| Visibility cap threshold | Reviewer D: hard cap at local low ≥80% or visibility <2 km. | Do not hard-code 80%/2 km without validation. Use a configurable soft cap with a documented rationale; test sensitivity around thresholds. D’s obstruction-limited `min(potential, visibility)` is closer to the proposal than a hard zero. |
| Multiplicative model | Reviewer D: reject as default; correlated factors. Reviewer C did not endorse it. | Rejected as default. Use additive with caps or a soft obstruction cap; keep multiplicative only as a sensitivity comparison. |
| Bangkok classification | Reviewer D: “model failure”. Lead: suspected false positive. | Mechanism is very likely a model failure (total cloud ignored, high cloud over-rewarded, opacity unknown), but original inputs/coordinates/opacity are missing. Keep “suspected false positive with incomplete data”; record the model-failure hypothesis. |
| Cross-family review | Reviewer A/B same-family; Reviewer C/D different families. | Cross-family requirement is now satisfied by C (OpenAI open-weight) and D (Google Gemma). None of the reviews is scientific validation. |
| Reviewer C line references | Reviewer C cites approximate lines and sometimes slightly wrong sections. | Substantive findings were checked against code; line refs corrected in the reconciliation, report left as generated with a caveat. |
| −6° cloud-height threshold | Reviewer B’s summary says ~25 km; exact Earth-shadow calculation is ~35 km at −6° (25 km ≈ −5°). | Use ~35 km (or noctilucent ~80 km); treat “~25 km” as an approximation. |
| Horizon-distance claim | Reviewer B/C/D identify provider-elevation and “100+ km” overstatements. | Accepted; added as M11 in `current-implementation.md`; no app change yet. |

### 14.3 Implementation decisions after reconciliation

**Accepted for the design (not implemented):**

- Total cloud as primary; remove the mid/high average and 30–70 plateau.
- Separate illumination, colour, observer visibility; visibility can cap the
  composite; soft cap preferred over hard zero.
- Essential/important/supplementary inputs; `dataStatus: insufficient`; nulls
  never favourable.
- AOD demoted to a minor qualifier/diagnostic; no “sweet spot”/enhancement claim.
- Earth-shadow/cloud-height viewing windows; apparent horizon vs astronomical
  twilight; API layer definitions; local date/timezone.
- Both event types, 72 h planning, 72 h cache, next/best separate, no hiding poor
  events.
- Countdown independent of weather, state machine, adaptive timer, rollover,
  no `00:00`/expired guidance, phase-only announcements.
- Location hierarchy with consent, source/accuracy/confirmation, device vs
  location timezone, mismatch warning.
- Per-domain request identity/cancellation + selection epoch; stale writes
  blocked; clear old results at request start; epoch includes mode/terrain.
- Diagnostics with request URL/hash/offset/timezone/model selection/code version/
  cache age/missing markers; `null` for unavailable model metadata.
- Ordinal observations with anchors, extent/duration, IndexedDB, export/import/
  delete, EXIF stripping, no upload.
- Five pure modules + app/ui; Node test runner, Playwright/axe, CI, deploy smoke.
- Light/dark, forced-colours, focus restoration, table semantics, 44 px map
  controls or qualified claim, 320/200 recorded.
- SRI/CSP/action SHA pins, JSON-safe CARTO key, CAMS/GeoNames attribution.

**Deferred to Phase 3/4:**

- Any new headline composite score or categorical colour band beyond
  “provisional”; calibration and ordinal validation.
- Ensemble as a required input; currently optional and cached.
- Full 72 h UI, observations, diagnostics UI, photo export.
- UI redesign; keep it separate from scoring changes.

**Rejected / not adopted:**

- Multiplicative model as the default (double-counts correlated factors).
- Hard obstruction zero or fixed 80%/2 km threshold without validation; use a
  soft cap and sensitivity tests.
- Hard-coded Bangkok/tropical penalty.
- Keeping `(mid + high) / 2` or total-cloud-ignoring score.
- Claiming same-family or cross-family review is scientific validation.
- Splitting into 15 modules before the critical paths have tests.

### 14.4 Remaining uncertainties

- No empirical calibration data; the proposed evidence-quality rubric and
  viewing windows are hypotheses.
- The original Bangkok response, exact coordinates, model/run, cloud
  height/opacity and photographs are unavailable; the case remains suspected,
  not proven.
- Open-Meteo ensemble terms/availability may change; verify before relying on it.
- Browser/AT testing is Chromium-only; no NVDA/VoiceOver run.
- Exact CAMS/GeoNames attribution obligations are legal interpretations; verify.
- The deployment source (legacy vs Actions) must be resolved by the owner.
- Reviewer C’s approximate line references and Reviewer D’s hard-cap proposal
  need implementation-time verification.

### 14.5 Gate decision

- [x] Repository, live app, workflows, dependencies, commits, issues and PRs
      inspected; SHA recorded.
- [x] Current implementation documented.
- [x] Proposed architecture documented.
- [x] Bangkok validation case created.
- [x] Reviewer A report received.
- [x] Reviewer B report received.
- [x] Cross-family Reviewer C report received (`openai/gpt-oss-120b`).
- [x] Cross-family Reviewer D report received (`google/gemma-4-31B-it`).
- [x] Findings reconciled and decisions documented.
- [ ] Implementation started (intentionally not started).

**Decision: the mandatory Phase 0 review gate is complete. Four reviews were
obtained, including two cross-family reviews; findings are reconciled and the
Phase 1 scope is defined. No application code was modified. Phase 1 should begin
only after owner approval of the reconciled scope and the deployment decision.**
