# Implementation retrospective — Sunclipse reliability work

**Date:** 2026-11-30
**Range:** Phase 0 review through Phase 3 deployment
**Final main commit:** `4cf852b` (merge of PR #7)
**Live:** <https://mgifford.github.io/sunclipse/>

This is a process and engineering retrospective, not a scientific validation
report.

## What worked

### The review gate found real failures

The Phase 0 inspection and independent reviews were not ceremonial. They
identified defects that would have been very hard to find from the UI alone:

- a failed forecast left the previous location’s score and arrival time visible;
- overlapping requests could mix two locations;
- `null` weather values became favourable evidence;
- the countdown could show `00:00` inside the peak window and never rolled over;
- IP-first location and “Exact GPS” labelling;
- Open-Meteo ISO timestamps with one offset for every row (DST risk);
- the scoring model’s layer average and weak obstruction penalty.

### Cross-family review was worth the effort

Local CLIs (Claude, Codex, Gemini, Copilot) were unavailable because of expired
credentials or quota. The Hugging Face Inference Providers route provided genuine
cross-family reviews (`openai/gpt-oss-120b` and `google/gemma-4-31B-it`). They
independently confirmed the critical defects and added scientific pressure that
the same-family reviews would have missed.

Lesson: try the hosted inference route earlier when local model auth fails; do
not treat two instances of the same model family as cross-family review.

### Tests made the phases safe

Deterministic Playwright tests were the difference between “I think this is
fixed” and “this is fixed”:

- all-null and per-field missing data;
- failed forecast clears old results;
- A/B race and delayed IP;
- countdown inside the peak window;
- search live region/axe/focus;
- geolocation granted/denied;
- map failure;
- location chooser and timezone mismatch;
- 72-hour outlook;
- obstruction cap and evidence quality.

The final suite has 19 tests. They run without live weather APIs and without a
real location prompt.

### Phased delivery worked

The sequence was:

1. review and reconciliation, no code changes;
2. correctness/deployment;
3. location/timezone/72-hour outlook;
4. science model.

Each phase was independently testable and deployable. Keeping the scientific
change separate from the correctness change made the score change (78 → 60 in
the live smoke test) understandable rather than mysterious.

### Deployment became deterministic

- Pages source is now GitHub Actions (`build_type: workflow`).
- The artifact contains `index.html` and `vendor/`.
- CI runs HTML validation and Playwright before deploy.
- The deployed URL is smoke-tested after deploy.
- SunCalc is vendored, so solar calculations do not depend on a CDN.
- Leaflet has SRI; the CARTO key is JSON-escaped and rejected when malformed.

## What did not work well

### Cross-family access was attempted too late

Considerable time went into failed CLI authentication before trying the Hugging
Face router. The fallback should have been part of the review packet from the
start.

### Reviewer C’s references were approximate

The `openai/gpt-oss-120b` review was useful but cited some wrong line numbers and
occasionally assumed files that do not exist. A grounding instruction and a
file manifest reduced this, but its findings still needed code verification. A
reviewer that cannot run tools needs very explicit file boundaries.

### The first CI browser setup was brittle

Playwright 1.56 could not install Chromium on the then-current Ubuntu runner
image. Switching to the runner’s installed Chrome channel fixed it. CI browser
strategy should be verified before adding tests, not after a failed run.

### Dependency drift happened mid-stream

Dependabot merged a `minimatch`/`html-validate` update between phases. It was
handled, but it shows that a long-running implementation branch should rebase or
be tested against the current lockfile before each phase.

### The single-file diff became large

Phase 1 changed roughly 600 lines in one file. The tests and review notes made it
reviewable, but the next structural change should split the pure scoring/time/
scheduler functions into testable modules. Keeping one HTML file was the right
short-term deployment choice; it is not the right long-term test boundary.

### The score changed but is still unvalidated

The new model is more conservative and separates evidence quality, but it is
still a heuristic. It has no empirical calibration, no cloud optical thickness,
no true horizon mask and no per-event quality in the 72-hour list. A lower score
is not evidence of a better model.

## Technical lessons worth keeping

- Treat `null`, `undefined`, `NaN`, `0` and “missing” as different states.
- All async work needs per-domain identity, cancellation and a stale guard.
- Clear or visibly mark old results at request start; never leave actionable
  stale guidance.
- A countdown is a state machine, not a decrementing string.
- A live region should announce transitions, not every tick.
- Do not put `role="status"` on an `<li>` inside a `<ul>`.
- Prefer epoch timestamps over local ISO strings plus one offset.
- “Approximate IP” is not “Exact GPS”.
- A soft obstruction cap is more defensible than a hard zero; buildings can hide
  the disc without hiding the illuminated cloud.
- Evidence quality must be separate from quality and must list reasons.
- GitHub Pages caches for 10 minutes; a single-file app avoids mixed-version
  module deployments.
- Pin CI browser strategy and test the deploy artifact, not only the source.

## What to watch over the next day or two

- Does the live location chooser behave as expected on desktop and mobile?
- Does the browser-location accuracy label match the device fix?
- Does the timezone warning appear only for automatic IP locations?
- Are the new scores useful, or too conservative?
- Does the 72-hour list remain correct across midnight and a timezone boundary?
- Any score/evidence combination that looks contradictory?
- Any console errors or failed map/API loads.

Record observations locally if possible. The Bangkok case and any new
false-positive/false-negative examples are useful, but one case cannot validate
the model.

## Recommended next work

1. **Collect observations** for a short period before changing the model again.
2. **Add diagnostics export** so a score can be reproduced from request inputs,
   selected timestamps, factors, evidence quality and algorithm version.
3. **Add per-event quality to the 72-hour list** using cached forecasts; do not
   fetch a new dataset per event.
4. **Replace fixed peak offsets** with Earth-shadow/cloud-height windows.
5. **Split pure scoring/time/scheduler code into modules** and add Node unit
   tests alongside the browser tests.
6. **Run manual screen-reader and cross-browser tests**; automated checks are not
   compliance.
7. **Start an ordinal validation protocol** before calling any score calibrated.

## Personal process note

The strongest pattern in this work was: write down the claim, make it
reproducible, then fix it. The weakest pattern was trying to solve everything in
one pass. The phased approach and the independent-review gate were what kept the
work honest.
