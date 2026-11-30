# Phase 1 implementation — reliability and deployment

**Branch:** `phase-1/reliability`
**Base commit:** `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f`
**Status:** Merged in PR #4 and deployed. Retained as the Phase 1 historical record.
**Scope:** critical correctness, small accessibility fixes, deterministic browser
tests, CI and Pages deployment guardrails. Scientific model redesign is deferred
to Phase 3.

## What changed

### Prediction state and races

- Added a per-location/mode `locationEpoch`, per-domain weather request id and
  `AbortController` for forecast requests.
- A new prediction clears the old score/data and hides result sections before
  awaiting the network; the solar timeline and countdown appear immediately.
- A failed or stale forecast can no longer leave the previous location’s score,
  bearing or arrival time visible.
- Delayed IP/GPS/search responses are ignored after a newer selection.
- Search has its own request id and abort controller.
- Saved-place validation drops malformed records; search labels are deduplicated.

### Missing data

- Every scoring factor returns `null` for invalid/missing inputs.
- `computeScore` returns `null` when essential cloud, humidity or visibility
  fields are absent. Aerosol remains optional.
- The UI renders **“Insufficient data”**, a full track and an explanatory summary
  instead of inventing a score. All-null weather no longer produces 22/100.
- `README.md` no longer claims every missing factor simply drops out.

### Countdown and event rollover

- Countdown starts from solar geometry before the weather request, so it survives
  a forecast failure.
- Inside a ranged phase (the estimated colour peak), the countdown counts to the
  end of the range instead of showing `00:00`.
- An expired window automatically selects the next sunrise/sunset, switches the
  mode radio, and starts a new prediction.
- Countdown updates are adaptive (minute-level far out, 15 s within an hour,
  1 s in the final minute) and are cleared while the tab is hidden.
- Screen-reader announcements occur on phase changes, not every minute.

### Time and data alignment

- Open-Meteo requests now use `timeformat=unixtime`; hourly rows are read as epoch
  seconds, avoiding the single-offset DST weakness in ISO responses.
- Timeline includes the local date and the selected location timezone.
- SunCalc is vendored at `vendor/suncalc.js`; the app no longer depends on a CDN
  for solar calculations.
- Open-Meteo `AbortError` is rethrown from the safe wrapper instead of becoming a
  successful `null`.

### Wording and small fixes

- “Vivid Burn Expected” and “High Quality” become provisional colour-potential
  labels; “Measured” becomes “Forecast”; “astronomical sunrise/sunset” for the
  −0.833° event becomes “apparent horizon”; “Peak Cloud Burn” and “Give Up” become
  “Estimated Colour Peak” and “Viewing Cutoff”.
- Horizon distance uses a constant eye height and is labelled as a smooth
  sea-level geometric estimate; the “clouds are often 100+ km out” claim is gone.
- Search results no longer put `role="status"` inside the `<ul>`; a separate live
  region announces results, and focus returns to `main` after selection.
- `main` has `tabindex="-1"`; skip-link focus is testable.
- Terrain readout no longer duplicates the slider’s live announcement.
- Failed weather shows a retry control; `role="alert"` is used for errors.
- Map failure hides the map, resets the toggle, clears the loading interval and
  uses the error state. Leaflet zoom buttons are 44×44 px.
- Leaflet CSS/JS now have SRI hashes.
- Added a favicon, theme colour, `<noscript>` message, and saved-place focus
  restoration.

### Tests and deployment

- `package.json`, `package-lock.json`, Playwright config and 13 browser regression
  tests covering:
  - all-null and per-field missing data;
  - failed forecast clears old results and keeps the countdown;
  - delayed A response cannot overwrite B;
  - countdown inside the peak window;
  - search live region, axe and focus restoration;
  - delayed IP cannot overwrite a saved place;
  - denied geolocation reports “blocked” with no retry;
  - failed Leaflet load hides/reset the map;
  - skip-link focus;
  - expired window rollover;
  - default axe/console smoke.
- `.github/workflows/ci.yml` runs HTML validation and Playwright on pull requests.
- `.github/workflows/deploy.yml` runs tests, publishes `index.html` + `vendor/` (+
  `src/` if present), injects the CARTO key JSON-safely, deploys, and smoke-tests
  the live URL.

## Verification

- `npm test`: **13 passed**.
- `npm run validate:html`: no errors.
- Manual Chrome smoke test against live Open-Meteo: no console/page errors, score
  78/100, location label deduplicated, timeline includes date/timezone.
- Map smoke test: Leaflet loaded with SRI, attribution present, zoom controls
  44×44 px, no axe violations.
- Live API smoke test was run against a local static server; it was not deployed.

## Deployment prerequisite

The repository owner must set **Settings → Pages → Source → GitHub Actions**.
The reviewed live site was still served by the legacy branch build at review time;
running both paths is ambiguous. Do not merge to `main` until the owner is ready
for the Actions workflow to publish.

## Known remaining issues (deferred)

- The underlying additive score and total-cloud/obstruction semantics are still
  the Phase 0 model. Phase 3 must replace them with a validated, documented model.
- Location hierarchy is still IP-first; browser geolocation remains a button.
- Device-vs-location timezone mismatch is not yet presented.
- No 72-hour event list, diagnostics export, observation recording or light theme.
- The forecast still uses one hourly row nearest the event, not the full viewing
  window.
- No real screen-reader or cross-browser test has been run; tests use Chromium.
- The app remains a heuristic; no scientific validation is claimed.
