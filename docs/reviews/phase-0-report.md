# Phase 0 review report — Sunclipse

**Report date:** 2026-11-30
**Reviewed commit:** `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f` (`main`)
**Published app:** <https://mgifford.github.io/sunclipse/> (byte-identical to the
reviewed commit at review time)
**Status:** Phase 0 review gate complete. Four reviews obtained, including two
cross-family reviews. **No application code was modified.** Implementation has not
started.

## 1. Executive summary

The current app is a useful prototype with sound solar timing and a strong static
accessibility baseline, but it is **not reliable enough to plan around**:

- a failed request can leave the previous location’s score and timeline visible;
- concurrent IP/GPS/search/weather responses can mix locations;
- missing data is scored as favourable/neutral (all-null produced 22/100);
- the 0–100 score is an unvalidated additive heuristic whose layer average and
  weak obstruction penalty can label a blocked or overcast sky “Vivid Burn
  Expected”;
- the countdown depends on weather success, stops at expiry and can show
  `00:00`;
- IP geolocation is the automatic first path and network fixes are labelled
  “Exact (GPS)”;
- there are no automated tests, diagnostics, confidence/evidence-quality model or
  observation records.

The proposed architecture is directionally sound but was revised after review:
five pure modules first, total cloud primary, observer visibility as a cap, null
policy, per-domain request identity, evidence quality separated from quality,
Earth-shadow viewing windows, diagnostics, and deterministic tests.

## 2. What was inspected

- `index.html` (2,228 lines, one inline style/script), `README.md`,
  `.github/workflows/deploy.yml`, `LICENSE`.
- Git history (last 12 commits), branches, tags, three merged pull requests, no
  open issues, no releases.
- Published page fetched; SHA-256 `03fe9854…f96a9` matches the local file.
- Dependencies: SunCalc 1.9.0, Leaflet 1.9.4, Open-Meteo forecast/geocoding/air
  quality, ipapi.co, RainViewer, CARTO/Esri, GitHub Pages/Actions.
- Live testing with Playwright, axe-core 4.10.2, html-validate 9.7.1, fake clocks,
  route interception and CDP geolocation permissions.

## 3. Original findings

Full details: [`current-implementation.md`](current-implementation.md).

Critical:

1. Failed forecast leaves the previous location’s 98/100, bearing and timeline
   actionable under the new place name.
2. Async responses read shared mutable state; no request identity/cancellation;
   two locations can be mixed; delayed IP overwrites manual selection.
3. Missing weather values are coerced into favourable/neutral factors; all-null
   gives 22/100 with a fabricated causal summary.
4. Countdown starts only after weather success, does not roll over, and shows
   `00:00`/“0 minutes” inside a peak window.

High:

- IP-first location; network fixes labelled “Exact (GPS)”; accuracy not shown.
- One `utc_offset_seconds` for all rows; Open-Meteo documents DST being ignored for
  ISO responses; invalid zones silently use device time.
- Score model: invalid mid/high average, total cloud unused, weak local-low
  penalty, AOD sweet spot/15% weight unsupported.
- Fixed minute “peak” windows and “astronomical” labels for a −0.833° event.
- No scheduler/72 h list, confidence, diagnostics, observations or tests.
- Accessibility: search-results `list`/`aria-allowed-role` violations; focus lost
  after search/removal; dark-only; no forced-colours evidence; map controls 30 px.

## 4. Independent reviews

Four reports were obtained:

| Reviewer | Model / family | Independence |
| --- | --- | --- |
| A | DeepSeek-V4.1-Flash | same-family isolated instance |
| B | DeepSeek-V4.1-Flash | same-family isolated instance |
| C | `openai/gpt-oss-120b` (OpenAI open-weight) | cross-family, no A/B reports |
| D | `google/gemma-4-31B-it` (Google Gemma) | cross-family, no A/B reports |

C and D reviewed the same code/docs/fixtures through Hugging Face Inference
Providers. Locally authenticated Claude/Codex/Gemini/Copilot attempts had expired
credentials or exceeded quota; the Hugging Face route provided the cross-family
access.

Full reports:

- [`reviewer-a.md`](reviewer-a.md) — architecture/correctness.
- [`reviewer-b.md`](reviewer-b.md) — meteorology/science.
- [`reviewer-c.md`](reviewer-c.md) — cross-family architecture/correctness.
- [`reviewer-d.md`](reviewer-d.md) — cross-family meteorology/science.

Reconciliation: [`independent-review.md`](independent-review.md) §14.

### Reviewer A verdict

The current app is a usable prototype but not reliable enough to plan around.
The proposed architecture is directionally sound but not implementable as written
until deployment, async identity, missing-data/time contracts, countdown and
measurable gates are fixed. Reviewer A reproduced the stale 98/100 result live and
confirmed the race/missing-data/axe/focus issues.

### Reviewer B verdict

The current 0–100 score is not scientifically defensible as a prediction of
visible colour. It is an unvalidated heuristic. Reviewer B reproduced with the
current functions: 94/100 with 100% local low cloud and a clear distant corridor;
67/100 with all local layers overcast but a clear corridor; 97 for thin cirrus;
96 for thick altostratus; 98 with the horizon missing; 99 with humidity missing;
22 with all null. The proposed architecture is structurally better but
under-specified on the multiplicative model, −6/+6 window, AOD, evidence quality
and the 0–4 scale.

### Reviewer C verdict (cross-family)

The current app is not reliable enough for planning. The proposed
request-context/abort/selection-epoch architecture is mostly sound, but it must
cover every async entry point, clear stale UI before awaiting, and make safe
fetch wrappers reject on abort. Reviewer C independently reached the same
critical findings (stale result, races, null scoring, countdown), plus deployment,
selection-epoch scope (mode/terrain), cache-key and accessibility issues. Its line
references are approximate and were checked against the code.

### Reviewer D verdict (cross-family)

The current app is unreliable for planning because the score can label a blocked
or optically thick overcast sky as vivid. The proposed architecture is
implementable and scientifically more defensible **if it shifts from
“prediction” to “potential”**. Reviewer D prioritises the missing-data policy and
an observer-visibility cap, rejects the multiplicative model as default, and
calls the Bangkok case a model failure; the lead keeps “suspected false positive
with incomplete data” because the original inputs remain unavailable, while
accepting the model-failure mechanism.

## 5. Agreements

- Solar timing/bearing (SunCalc apparent horizon) is sound.
- The current score and categorical “Vivid Burn Expected” are not scientifically
  defensible.
- Total cloud must be primary; remove the mid/high average and 30–70 plateau.
- Observer visibility must be a separate component that can cap the result.
- Missing essential data must produce “insufficient/provisional”, never a
  favourable score.
- Countdown must not depend on weather, must not show expired/zero guidance, and
  must roll over.
- IP-first location is wrong; source/accuracy/confirmation/timezone must be shown.
- Async work needs per-domain identity/cancellation and stale guards.
- AOD must be demoted; cloud optical thickness/height are major unknowns.
- Evidence quality must be separate from quality and never presented as
  probability.
- Deployment artifact/source and module split must be fixed before coding.
- Bangkok remains a suspected false positive with incomplete data; no city penalty.

## 6. Disagreements and resolutions

See [`independent-review.md`](independent-review.md) §14.2 for the full table.
Key resolutions:

- **`aria-label` on `<ul>`:** html-validate flags it; axe does not and ARIA permits
  naming a list. Treat as validator-specific; remove as hygiene, not a confirmed
  WCAG failure.
- **320 px/200% text overflow:** matrix-dependent; not a proven 1.4.4 failure.
  Record the matrix and qualify the README claim; fix if feasible.
- **Ensemble availability:** pricing says paid, but the free endpoint returned 50
  members during review. Treat as optional/cached evidence quality; verify terms.
- **`deviceContext.now`:** accepted as stale; use `startedAt` + `now()` port.
- **One `sequence`/`activeRequest`:** accepted as insufficient; use per-domain
  ids + selection epoch + timeouts + no AbortError swallowing.
- **`forecast_days=4`:** accepted as four local days, not 72 h plus margin; use
  `past_days=1&forecast_days=5` or explicit UTC dates.
- **`astronomicalTime`:** rename to `apparentHorizonTime`; keep
  `astronomicalTwilightTime` for −18°.
- **15 modules:** reduce to five pure/testable units for Phase 1.
- **Selection epoch:** bump on mode and terrain/horizon changes, not just location
  (Reviewer C). Cache keys include bearing bucket/terrain state.
- **Model metadata:** keep schema keys with `null` + unavailable reason rather
  than omitting them (Reviewer C vs. schema reproducibility).
- **Visibility cap:** Reviewer D proposes a hard 80% local-low/2 km threshold; do
  not hard-code without validation — use a configurable soft cap and sensitivity
  tests.
- **Bangkok classification:** Reviewer D calls it a model failure; keep “suspected
  false positive with incomplete data” because original inputs are missing, while
  recording the model-failure mechanism.
- **−6° cloud threshold:** use ~35 km for the Earth-shadow boundary; Reviewer B’s
  “~25 km” is an approximation.
- **Skip link:** best-practice/AT gap, not a proven 2.4.1 failure.

## 7. Decisions after reconciliation

Accepted for design:

- Total cloud primary; no layer average; observer visibility cap.
- Null/insufficient policy; no favourable missing data; AOD demoted.
- Earth-shadow/cloud-height windows; apparent vs astronomical twilight; API layer
  definitions; local date/timezone.
- Both event types, 72 h planning, cached forecast, next/best separate.
- Countdown independent of weather; state machine; adaptive timer; rollover.
- Location hierarchy with consent/source/accuracy/confirmation/mismatch warning.
- Per-domain request identity + selection epoch (location, mode, terrain/horizon);
  stale writes blocked.
- Diagnostics with request URL/hash/offset/timezone/model selection/code version/
  cache age/missing markers; `null` + reason for unavailable model metadata.
- Ordinal observations with anchors, extent/duration, IndexedDB, export/import/
  delete, EXIF stripping.
- Five pure modules + app/ui; Node test runner, Playwright/axe, CI, deploy smoke.
- Light/dark, forced-colours, focus restoration, table semantics, 44 px map
  controls or qualified claim.
- SRI/CSP/action SHA pins, JSON-safe CARTO key, CAMS/GeoNames attribution.

Deferred: new headline score/calibration, required ensemble, full 72 h UI,
observations UI, photo export, UI redesign.

Rejected: multiplicative default, hard obstruction zero without alternative,
hard-coded Bangkok/tropical penalty, total-cloud-ignoring score, 15 modules before
tests, same-family review presented as cross-family/scientific validation.

## 8. Files created or modified

Created:

- `docs/reviews/current-implementation.md`
- `docs/reviews/proposed-architecture.md`
- `docs/reviews/independent-review.md`
- `docs/reviews/reviewer-a.md`
- `docs/reviews/reviewer-b.md`
- `docs/reviews/reviewer-c.md`
- `docs/reviews/reviewer-d.md`
- `docs/reviews/phase-0-report.md`
- `tests/fixtures/observations/2026-11-30-bangkok/README.md`
- `tests/fixtures/observations/2026-11-30-bangkok/observation.json`

Modified application files: **none**. `README.md` was updated for public-facing
copy/accuracy, not application logic. No commit was created. The working tree
contains untracked documentation/fixture files plus the README change.

## 9. Test evidence

| Check | Result |
| --- | --- |
| Inline JavaScript parse | Pass |
| axe default loaded state | 0 violations; 3 incomplete contrast checks |
| axe search-results state | `list` (serious), `aria-allowed-role` (minor) |
| html-validate 9.7.1 | `aria-label` on `#loc-results` (validator-specific) |
| Default reflow 320/100 | No horizontal scroll |
| 640/200 and 1280/200 | No horizontal scroll |
| 320/200 text | Overflow to 610 px; matrix-dependent, not proven failure |
| Map open | 12 tiles, radar fallback, no exception |
| All-null weather | 22/100 fabricated |
| Failed forecast after success | Previous 98/100 remained |
| Two-location race | Status B, data A |
| Delayed IP after saved place | IP overwrote saved place |
| Peak-window countdown | `00:00`; SR “About 0 minutes” |
| Focus after selection/removal | `<body>` |
| Real Chromium geolocation denial | Wrongly announced “timed out”, retried |
| Bangkok post-hoc context | Total 100/high 100/mid 34; current formula ≈98 |

## 10. Bangkok validation case

[`tests/fixtures/observations/2026-11-30-bangkok/`](../../tests/fixtures/observations/2026-11-30-bangkok/)
contains the supplied observation, explicit nulls for missing data, a post-hoc
same-day forecast context (clearly not the original response), and the
classification **suspected false positive with incomplete supporting
meteorological data**.

Missing: original Open-Meteo/CAMS responses, exact coordinates, model/run, cloud
height/opacity, camera bearing, full photo timestamps, photo publication
authorization. No photographs were imported. The case is not a tuning target and
must not produce a Bangkok-specific penalty.

## 11. Acceptance criteria status

| Criterion | Status |
| --- | --- |
| Independent review documented | Yes (two same-family, two cross-family; not scientific validation) |
| Application establishes/confirms location | Not yet |
| Browser geolocation prioritised | Not yet |
| Location source/accuracy visible | Not yet |
| Delayed responses cannot overwrite | Not yet |
| Timezone handling for remote locations | Not yet |
| Countdown works without weather | Not yet |
| No expired arrival guidance | Not yet |
| Auto next event on window end | Not yet |
| Both sunrise/sunset opportunities | Not yet |
| Poor events not hidden | Not yet |
| Missing data explicit | Not yet |
| Observer obstruction represented | Not yet |
| Evidence quality separate | Not yet |
| Raw inputs exportable | Not yet |
| Scoring models versioned | Not yet |
| Automated regression tests pass | Not yet (none) |
| Accessibility evidence documented | Partial (static baseline) |
| Performance measurements | Partial (request/timer review) |
| Scientific limitations disclosed | Yes (docs) |
| Static Pages deployment remains functional | Currently yes; module split not yet deployed |

## 12. Remaining risks and uncertainties

- Cross-family reviews are still LLM reviews, not scientific validation. Reviewer C’s line references are approximate; Reviewer D’s hard visibility threshold is a hypothesis, not a validated rule.
- The original Bangkok inputs are unavailable; the case is not conclusive.
- No empirical calibration or observation data yet.
- The proposed evidence-quality rubric and viewing windows are hypotheses.
- The deployment source (legacy vs Actions) is ambiguous and must be resolved.
- Browser/AT testing is Chromium-only; no NVDA/VoiceOver run.
- Ensemble availability/terms may change.
- Exact provider attribution/licence obligations need confirmation.
- The app is unchanged; all reliability defects remain in production.

## 13. Recommended next step

1. Owner approval of the reconciled Phase 1 scope: deployment determination,
   missing-data/time contracts, async identity/abort, countdown from solar data,
   diagnostics skeleton, five pure modules and tests.
2. Implement in small commits; keep v1 scoring for offline comparison.
3. Do not ship a new headline score or categorical colour claim until ordinal
   validation exists.

**No application code changes were made. The Phase 0 review gate is complete.**
