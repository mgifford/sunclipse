# Current implementation review — Sunclipse

**Review gate:** Phase 0 (pre-implementation)
**Reviewed commit:** `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f` (`main`, 2026-09-13)
**Review date:** 2026-11-30
**Reviewer:** Lead agent (DeepSeek), with independent same-family Reviewer A/B and cross-family Reviewer C/D reports in `reviewer-a.md`–`reviewer-d.md`, reconciled in `independent-review.md`
**Application:** <https://mgifford.github.io/sunclipse/>
**Repository:** <https://github.com/mgifford/sunclipse>

> This document describes what exists. It does **not** approve it, and it does not
> claim that any proposed change is scientifically validated. No application code
> was modified during this review.

## 1. Evidence base

| Item | Evidence |
| --- | --- |
| Repository HEAD | `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f` |
| Tracked files | `index.html`, `README.md`, `.github/workflows/deploy.yml`, `LICENSE` |
| Source size | `index.html` 90,111 bytes, 2,228 lines; one inline `<style>` and one inline `<script>` |
| Published page | HTTP 200, 90,111 bytes; SHA-256 `03fe98545d9136d098ce0539a86b5907b9df43606a1a3106abab9614838f96a9` |
| Local vs published | Byte-identical SHA-256; the published page is this implementation |
| Published CARTO key | Placeholder `__CARTO_API_KEY__` still present; the optional CARTO basemap is not active |
| Tests | None in the repository; no `package.json`, no test runner, no test fixtures |
| Open issues | 0 (`gh issue list --state all`) |
| Pull requests | 3, all merged: #1 corridor sampling, #2 satellite map, #3 “Also in the sky” |
| Releases | None |
| Workflows | One workflow, `.github/workflows/deploy.yml`; Pages also runs the legacy `pages-build-deployment` workflow |
| Recent commits | `93a77d3` map zoom cap; `9bff093` cloud-overlay robustness; `01629de` dark CARTO + 256 px tiles; `05f4593` CARTO secret injection; `9e944fa` keyless Esri fallback; `b09d40e` licence/README cleanup; earlier commits added timezone display, “Also in the sky”, aerosol, corridor sampling and branding |

The published file is identical to the reviewed commit, so the findings below apply
to the live site as well as to the repository.

### Dependencies and external services

| Dependency/service | Use | Notes |
| --- | --- | --- |
| SunCalc 1.9.0 (jsDelivr) | solar/lunar position and times | pinned version, loaded synchronously in `<head>`, no SRI |
| Leaflet 1.9.4 (cdnjs) | optional satellite map | CSS/JS loaded lazily on first open, no SRI |
| Open-Meteo forecast API | hourly cloud, humidity, visibility, elevation, timezone | main request + three corridor requests + AQ request per prediction |
| Open-Meteo air-quality API | aerosol optical depth | separate host; CAMS ~11 km Europe / ~45 km global; not a colour measurement |
| Open-Meteo geocoding API | place search | user-initiated |
| ipapi.co | automatic approximate location | runs on every page load; sends visitor IP to a third party |
| RainViewer | satellite/radar tiles | only after map open; keyless |
| CARTO / Esri | map base layers | CARTO only if a deploy-time key is injected; Esri keyless fallback |
| GitHub Pages | static hosting | live page byte-identical to reviewed commit |
| GitHub Actions | deploy + legacy Pages build | both paths ran for the reviewed commit; source ambiguity noted below |

No package manager, lockfile, production framework or build step exists. There is
no authentication, database or application server.

### Repository and deployment observations

- The app is a single static HTML file with no build step. This satisfies the
  static-deployment constraint and should be preserved.
- The GitHub Pages API currently reports `build_type: "legacy"` and
  `source.branch: "main"`, while the Actions workflow also runs
  `actions/deploy-pages@v4`. Both the legacy Pages build and the Actions workflow
  ran for `93a77d3`. The published bytes match `main`, so the effective source is
  not in doubt, but the deployment path is ambiguous and should be made explicit.
- The deploy workflow correctly avoids printing the secret, but it injects the
  secret into a JavaScript string with a raw Perl substitution
  (`.github/workflows/deploy.yml:36`). A key containing `"` or `</script>` would
  break the document. The secret is currently empty, so the placeholder is served.
- The workflow pins third-party actions to tags (`@v4`, `@v3`) rather than commit
  SHAs. This is a supply-chain hardening gap, not a functional defect.
- There is no HTML validation, JavaScript test, accessibility test or link check
  in CI. The only gate is “the file was copied”.

## 2. Runtime sequence (as implemented)

1. `onTerrainChange()`, `renderSaved()`, then `loadByIp()` run at startup
   (`index.html:2222-2224`).
2. `loadByIp()` requests `https://ipapi.co/json/` and, on success, calls
   `setLocation()` (`index.html:1713-1732`). This is the primary initialisation
   path. It is not gated by user consent or permission.
3. `setLocation()` stores `lat`, `lon` and `label` in shared state, optionally
   auto-selects sunrise/sunset via `pickDefaultMode()`, and calls
   `runPrediction()` (`index.html:1700-1711`).
4. `runPrediction()` computes the next event with `nextEvent()`, the solar bearing
   with SunCalc, then starts five HTTP requests: one main Open-Meteo forecast,
   three corridor low-cloud forecasts, and one air-quality request
   (`index.html:1567-1663`).
5. The response callback writes `state.tz`, `state.tzOffsetSec`, `state.event`,
   `state.corridor`, `state.lastScore`, etc., then renders score, summary, data,
   timeline, sky and “since last visit”, reveals the terrain and map sections, and
   starts a one-second countdown (`index.html:1595-1657`).
6. `startCountdown()` recalculates from `Date.now()` every 1,000 ms
   (`index.html:1434-1444`). It is only called after a successful weather
   response.
7. `visibilitychange` calls `updateCountdown()` when the tab becomes visible
   (`index.html:2218-2220`). It does not refresh weather or regenerate events.

The central `state` object is mutable and global to the IIFE
(`index.html:958-978`). Async callbacks read and write it without request
identity, generation checks or cancellation.

## 3. What is implemented well

These are genuine strengths and should not be lost in a rewrite.

- **Static, dependency-light delivery.** No framework, no build step, no database,
  no authentication. The optional map lazy-loads Leaflet. This is the right
  sustainability baseline.
- **Solar geometry is fundamentally sound.** SunCalc is used for solar position,
  sunrise/sunset, moon phase/times and twilight. The azimuth conversion from
  SunCalc’s south-based radians to compass degrees is correct
  (`index.html:996-1004`).
- **True sun bearing is used.** The corridor is sampled toward the actual solar
  bearing at the event, not a hard-coded due-west/east
  (`index.html:1529-1542`), and the bearing is displayed in the timeline and data
  card.
- **Corridor weighting is thoughtful.** Fixed 50/100/150 km weights, far end
  weighted most, and missing samples are renormalised
  (`index.html:1512-1524`, `1610-1624`).
- **Timezone-aware display exists.** `timezone=auto` is requested for the main
  forecast, `utc_offset_seconds` is used when matching rows, and `fmtTime()` uses
  `Intl.DateTimeFormat` with `state.tz` (`index.html:1027-1033`, `1497-1507`,
  `1602-1607`). This is a good foundation, not a complete solution.
- **Accessibility baseline is strong.** Semantic landmarks, one `h1`, logical
  `h2`/`h3` structure, visible `:focus-visible`, a skip link, 44 px controls,
  reduced-motion handling, labelled form controls, `aria-describedby` on data
  cards, and text alternatives for the radial score. axe-core 4.10.2 found **zero
  violations in the default loaded state**.
- **Dynamic API content is inserted safely.** API values and user-provided names
  use `textContent`; the only `innerHTML` writes use constant strings or
  numeric/constant values (`index.html:1376-1386`, `1463-1466`, `1997`).
  No XSS path from the weather or geocoding APIs was found.
- **Reflow and zoom hold up.** No horizontal scroll at 320 px/100%,
  640 px/200% or 1280 px/200% in Chromium. This supports the README’s 200% zoom
  claim for the WCAG-relevant cases.
- **Error fallbacks are present.** The map falls back from CARTO to Esri and from
  satellite infrared to rain radar; a failed corridor or air-quality request is
  non-fatal (`index.html:1561-1565`, `2098-2140`).
- **The map genuinely lazy-loads.** Leaflet CSS/JS and RainViewer data are only
  requested after the user opens the map (`index.html:2036-2058`,
  `2173-2189`). In a browser test it loaded 12 tiles and correctly reported that
  satellite clouds were unavailable and rain radar was showing.

## 4. Findings

Severity: **Critical** = wrong/misleading result or data loss; **High** = material
correctness, accessibility or privacy defect; **Medium** = significant usability,
robustness or maintainability gap; **Low** = polish, documentation or defence in
depth.

### Critical

#### C1. A failed forecast leaves the previous location’s result on screen

- **Where:** `index.html:1659-1662` (`catch` in `runPrediction`).
- **Evidence:** The error handler only calls `setAlert()`. It does not clear
  `state.event`, `state.lastScore`, the rendered sections or the running timer.
  Reproduced by loading Bangkok successfully, then intercepting the next
  forecast with HTTP 500: the page still showed **98/100, “Vivid Burn Expected”**
  while the status said “Saved: Failureville” and the alert said the forecast
  failed.
- **Impact:** A user can act on a score and timeline that belong to a different
  place. This is the most serious trust defect in the app.
- **Correction:** Make prediction a state machine
  (`idle/loading/ready/error/stale`). On error, hide or mark all result sections
  stale, stop the countdown, retain the failed location visibly, and offer retry.
  Never leave an actionable arrival time from another location.
- **Regression test:** integration test with a successful A response followed by
  a failing B response; assert B is displayed as failed/insufficient and A’s
  score, timeline and arrival text are not visible.

#### C2. Async responses can overwrite newer selections and mix locations

- **Where:** `index.html:1595-1657` (callback reads global `state`), `1700-1710`
  (`setLocation`), `1713-1732` (IP), `1734-1784` (GPS).
- **Evidence:** The response callback uses `state.event`, `state.bearing`,
  `state.tz` and `state.lat` rather than the request’s own snapshot. Reproduced:
  select Place A (delayed response), then Place B (fast response); final status
  said “Saved: Place B” but the score, cloud values and timezone came from Place A.
  Separately, a delayed `ipapi.co` response overwrote a saved place the user had
  selected.
- **Impact:** Data from two locations can be combined into one displayed result.
  This is a correctness failure, not just a visual race.
- **Correction:** Use immutable request contexts, a monotonically increasing
  `requestId`, one active `AbortController`, and a stale-response guard. Apply the
  same pattern to IP, GPS and place search. A manual selection must cancel or
  supersede automatic detection.
- **Regression test:** the exact A/B sequence above, plus delayed IP after a
  manual saved-place click, plus rapid mode changes and rapid searches.

#### C3. Missing weather values are scored as favourable or neutral

- **Where:** `index.html:1068-1081` (`scoreCanvas`), `1085-1091`
  (`scoreAltitude`), `1094-1099` (`scoreClarity`), `1131-1144`
  (`computeScore`).
- **Evidence:** `null` coerces to `0` in arithmetic and `null < 65` is true. An
  all-null weather response rendered every field as `n/a` but produced
  **22/100, “Low / Obscured (Skip)… There is little cloud to catch any colour.”**
  This directly contradicts `README.md:61` (“Any factor with no data drops out”).
  A high score can likewise be produced with a missing horizon.
- **Impact:** The app can invent confidence from absent data. This is a scientific
  validity and accessibility problem (the summary states causes that were never
  measured).
- **Correction:** Validate every numeric input; preserve `null`/`undefined`/
  invalid distinctions; make factors return `null` when inputs are missing;
  classify essential/important/supplementary inputs; report “insufficient data”
  or a qualified provisional result when essential inputs are absent. Do not
  renormalise away essential missing data. Guard summary language against nulls.
- **Regression test:** all-null response; null humidity only; null cloud only;
  null visibility only; empty arrays; `NaN`; `Infinity`; out-of-range
  percentages; assert no score is fabricated and no favourable claim is made.

#### C4. The countdown depends on weather and does not survive event rollover

- **Where:** `index.html:1657` (start only after successful forecast),
  `1390-1444` (countdown), `1437` (one-second interval), `1400-1405` (“Ended”).
- **Evidence:** If the weather request fails, `startCountdown()` is never called
  and the primary planning feature is absent. When the last phase passes, the
  countdown sets “Ended” and stops; the score/timeline remain the primary content.
  A sunrise whose window ended is not replaced by the next sunset. The visual
  timer updates every second even when the event is many hours away; the SR region
  announces every minute indefinitely.
- **Impact:** The application answers “when is my next opportunity?” only when the
  weather API works, and stops answering after the first event.
- **Correction:** Build the event schedule and countdown from solar/location data
  before any weather request. Use a state machine and auto-rollover to the next
  opportunity when `viewingEnd` passes. Adaptive timer: minute-level when far,
  minute-change within an hour, optional seconds only in the final minute, pause
  when hidden, recalculate immediately on visibility/clock/location/terrain
  changes. Announce phase transitions only.
- **Regression test:** forecast failure still yields a countdown; expiry rolls to
  the next event; no negative/expired arrival; hidden tab resume; forward/backward
  clock changes.

### High

#### H1. Location priority is reversed and accuracy is mislabelled

- **Where:** `index.html:2224` (`loadByIp()` is the initial path), `1713-1732`,
  `1734-1784`.
- **Evidence:** IP geolocation runs automatically on every load. Browser
  geolocation is only available after clicking “Use Precise GPS”. The success
  path always sets the label **“Exact (GPS)”** regardless of
  `position.coords.accuracy` or whether the fix came from Wi-Fi/cell
  (`index.html:1748-1751`). The initial high-accuracy attempt is made first with a
  10 s timeout; network accuracy is only a retry. Most coordinate checks use
  `== null` (good), but the GPS error path uses `state.lat ?` at
  `index.html:1772-1773`, so a legitimate latitude of `0` is reported as
  “Location unavailable”. Reviewer A observed `ipapi.co` returning HTTP 429 in
  the review environment; the page then had no score, no location chooser and no
  fallback, only the error/status text.
- **Impact:** The app labels approximate or network-derived coordinates as exact,
  and prioritises a third-party IP estimate over the user’s device. This conflicts
  with the required hierarchy and is a privacy concern.
- **Correction:** Prefer explicit selection, then already-granted browser
  geolocation, then user-consented geolocation, then permitted IP, then a clearly
  labelled previously confirmed location, then manual search. Display source and
  `accuracyMeters`; never call network location “exact GPS”. Start with
  network-assisted location; offer high accuracy only when needed or requested.
  Handle permission states, insecure context, timeouts, unavailable services,
  approximate Android permission, zero coordinates and invalid coordinates.
- **Regression test:** permission granted/denied/not-yet-requested; approximate
  fix labelled approximate; delayed IP cannot overwrite manual; zero latitude and
  zero longitude accepted; device timezone mismatch warning; explicit remote
  selection not warned.

#### H2. No device-vs-location timezone distinction or mismatch warning

- **Where:** `index.html:970-971` (`tz`, `tzOffsetSec`), `1027-1033`
  (`fmtTime`), `1602-1607` (timezone assignment), `1713-1732` (IP).
- **Evidence:** The code formats event times in the forecast location’s timezone
  when available, which is good. It does not capture or display the device
  timezone, does not distinguish “device time” from “selected location time”, and
  does not warn when an IP-derived location is in a different timezone from the
  device. The primary forecast uses `utc_offset_seconds` with local time strings;
  a DST transition inside the response can misalign rows by an hour. Corridor and
  air-quality responses use GMT strings, while the main response uses local
  strings, so the app depends on two parsing conventions. If `Intl` rejects the
  timezone, `fmtTime()` silently falls back to device time
  (`index.html:1027-1033`).
- **Impact:** Remote planning can silently show times in a timezone the user did
  not expect; around DST transitions the selected hourly row can be wrong.
  Open-Meteo’s own documentation states that with ISO timestamps “daylight saving
  time (DST) changes within the requested range are ignored” and recommends
  `timeformat=unixtime` for DST-aware local times. The current code uses ISO
  timestamps plus a single `utc_offset_seconds`, so its row matching is vulnerable
  exactly where the docs warn.
- **Correction:** Capture the device context at startup (`now`, IANA timezone,
  UTC offset, locale). Store all instants as epoch milliseconds. Request
  Open-Meteo with `timeformat=unixtime` and verify the contract, or normalise
  explicitly with the response offset. Validate IANA identifiers with
  `Intl.DateTimeFormat`. Show the selected location timezone and a mismatch prompt
  for automatic locations. Do not silently fall back to device time for a remote
  location.
- **Regression test:** Bangkok, Ottawa, Kathmandu, Adelaide, Auckland, IDL
  locations, DST spring/fall, no-DST locations, explicit remote selection, and a
  device/location mismatch.

#### H3. The score model is not a defensible estimate of sky quality

- **Where:** `index.html:894` (weights), `1061-1144` (factors and combination),
  `1632-1643` (inputs).
- **Evidence:** `scoreCanvas()` averages mid and high cloud percentages. That is
  not a combined coverage estimate and has no physical basis for overlapping
  layers. `scoreAltitude()` starts at 0.3 and applies only a 0.5 maximum penalty
  for local low cloud, so favourable high cloud can largely cancel a blocked view.
  `cloud_cover` (total) is fetched and displayed but never enters `computeScore()`.
  The additive weighted model can reach 90+ with an obstructed or largely
  overcast sky. Reviewer B reproduced the following with the exact functions:
  **94/100** with 100% local low cloud but a clear distant corridor; **67/100**
  with all local layers at 100% but a clear corridor; **97/100** for 100% thin
  high cirrus; **96/100** for 100% thick mid altostratus; **98/100** with the
  horizon missing; and **99/100** with humidity missing. The 15% AOD factor gives
  full credit for AOD 0.10–0.35 and labels it “enhancing the colour”, although
  AOD is a coarse, column-integrated haze indicator (CAMS ~11 km Europe / ~45 km
  global), not a colour predictor. The README’s 35/30/10/10/15 weighting is
  implemented, but the physical meaning of the factors is not validated.
- **Impact:** The headline number can claim “Vivid Burn Expected” when the
  observer cannot see the illuminated clouds. The Bangkok observation is a
  suspected example.
- **Correction:** Separate illumination potential, colour potential, observer
  visibility and confidence. Use total cloud as the primary total-coverage
  measurement; do not add layer percentages. Treat independent-layer union as an
  exploratory assumption only. Make obstruction able to override apparent colour
  potential. Evaluate additive, multiplicative and obstruction-limited models
  offline against the same cached forecast; version them and keep v1 for
  comparison. Do not choose a model because it lowers Bangkok’s score.
- **Regression test:** clear sky/no canvas; clear horizon with high cloud;
  complete high cloud with clear illumination path; extensive low cloud; extensive
  mid cloud; heavy precipitation; fog; moderate/heavy aerosol; missing aerosol;
  missing humidity; missing essential cloud; conflicting models; invalid values.
  Invariants include “increasing obstruction cannot improve visibility, all else
  equal” and “missing data never becomes favourable evidence”.

#### H4. Peak/colour windows use fixed minute offsets and are labelled
“astronomical”

- **Where:** `index.html:1295-1360` (`timelinePhases`), `1362-1388`
  (`renderTimeline`), `1192`, `1317`, `1346` (“astronomical”).
- **Evidence:** Sunrise/sunset phases are `event ± 10/15/20/25/45` minutes,
  modified by a fixed terrain minute offset. Twilight duration varies strongly
  with latitude and season. Reviewer B calculated that the same fixed peak
  offsets correspond to about −5.0° to −2.8° at Bangkok, −1.5° to −1.1° at
  Reykjavík and −2.6° to −1.7° at Tromsø: the physical illumination state varies
  by roughly a factor of four. “Civil twilight ends” at +25 minutes is also wrong
  at high latitudes (the sun can still be above the horizon). SunCalc’s
  sunrise/sunset is the standard apparent event at −0.833°, not “astronomical
  sunrise/sunset”; the phrase is factually wrong. The data card says “Measured at
  the hour” although the values are hourly model output, and the tagline/README
  say “live cloud data”. The layer labels “Mid cloud (2–6 km)” and “High cloud
  (>6 km)” conflict with Open-Meteo’s definitions (low ≤3 km, mid 3–8 km,
  high ≥8 km). No event date is displayed, so a next-morning sunrise can look
  like today’s.
- **Impact:** The “best colour” window is an arbitrary heuristic presented with
  minute-level precision, and the event label misdescribes the astronomy.
- **Correction:** Define event phases from solar altitude and Earth’s-shadow
  geometry at the cloud height, not fixed minutes. Separate apparent horizon
  (−0.833°), civil twilight (−6°), astronomical twilight (−18°), direct sun and
  illuminated high/mid-cloud windows. Label “astronomical” only for −18°, use
  the API’s layer definitions, say “forecast/model value” rather than
  “measured/live”, include the local date, and present the peak as an estimate
  with uncertainty.
- **Regression test:** high-latitude summer/winter, equator, DST, sunrise vs
  sunset; assert phases are ordered, within the event window, and change with
  latitude/season; no “astronomical” claim for −0.833°.

### Medium

#### M1. No unified scheduler or 72-hour event list

- **Where:** `index.html:1478-1489` (`nextEvent`), `1679-1692`
  (`pickDefaultMode`).
- **Evidence:** Only one event is selected; both types are not generated; the
  horizon is limited to an absolute `+86400000` step (not a local-calendar day),
  with no 72-hour generation; poor upcoming events can be skipped by mode
  auto-selection; there is no best-in-horizon marker and no deduplication.
- **Correction:** Generate both sunrise and sunset events over at least 72 hours,
  dedupe by type+timestamp, compute full viewing windows and bearings, and expose
  next chronological, next of selected type, and best predicted separately. Do
  not hide poor forecasts. Use cached forecast data for all events.
- **Regression test:** date boundaries, IDL, DST, polar day/night, empty horizon,
  overlapping windows, duplicate events, poor next event still displayed.

#### M2. No confidence model

- **Where:** Whole scoring pipeline; `index.html:1131-1144`.
- **Evidence:** The score is presented as a point estimate. Missing corridor
  samples are silently renormalised; no data completeness, forecast lead time,
  spatial/temporal resolution, model disagreement or location accuracy is exposed.
- **Correction:** Separate qualitative confidence from quality; derive it from
  essential-data availability, corridor completeness, forecast age/lead,
  location accuracy, temporal/spatial resolution, model disagreement and known
  limitations. Use it to qualify language. Do not call it a probability without
  calibration.
- **Regression test:** high-quality/low-confidence and low-quality/high-confidence
  cases; missing corridor sample reduces confidence but not necessarily quality;
  confidence labels never claim certainty.

#### M3. No diagnostics or reproducible scoring inputs

- **Where:** No implementation.
- **Evidence:** Raw API responses, selected timestamps, factor values, weights,
  algorithm version and limitations are not retained or exportable. The Bangkok
  case cannot be reconstructed from the app.
- **Correction:** Add a schema-versioned diagnostics object and copy/download
  JSON plus human-readable/Markdown output from the same object; include raw
  inputs, selected timestamps, corridor samples, factors, confidence and
  limitations; distinguish retrieval time from model run time and use `null`
  where unavailable; offer coordinate rounding. Version the algorithm.
- **Regression test:** schema validity, no fabricated fields, JSON/Markdown
  consistency, privacy rounding, historical algorithm version preserved.

#### M4. No observation recording or validation dataset

- **Where:** No implementation; `tests/fixtures/observations/2026-11-30-bangkok/`
  now documents the first case.
- **Evidence:** The app records only a local “visit” snapshot for the “since last
  visit” feature (`index.html:1854-1899`), not user observations, photos, colour
  intensity or horizon visibility.
- **Correction:** Add optional local observations (IndexedDB), ordinal colour
  scale 0–4, cloud/horizon/peak/worth-watching fields, notes, optional photos,
  export/import/delete, no upload without consent, EXIF removal, and documented
  photographic limitations.
- **Regression test:** storage quota/failure, export/import round-trip, deletion,
  photo EXIF stripping, schema migration, no network upload.

#### M5. Accessibility defects in dynamic states

- **Where:** `index.html:619`, `1789-1796`, `1812-1817` (search list);
  `1826-1832`, `1998-2003` (focus); `567`, `624` (skip target).
- **Evidence:** axe reports **`list` (serious)** and **`aria-allowed-role`
  (minor)** when search results are present, because the status message is an
  `<li role="status">` inside a `<ul>`. html-validate 9.7.1 also reports
  `aria-label` misuse on the `<ul>`; axe does not flag it and ARIA permits naming
  a list, so treat that as a validator-specific warning rather than a confirmed
  violation. Activating a result or removing a saved place moves focus to
  `<body>`. The skip link focuses `<body>` because `main` is not focusable; Chrome
  nevertheless sets a sequential-focus starting point, so this is a
  best-practice/AT-announcement gap, not a proven 2.4.1 failure without manual
  testing.
- **Correction:** Move status messages outside the list into a dedicated live
  region; keep `<li>` elements as real list items; remove/replace the list label;
  restore focus to a logical heading or adjacent control after destructive
  actions; add `tabindex="-1"` to `main` and focus it (or target the score
  heading); announce the action.
- **Regression test:** axe on search results/messages, focus assertions after
  result selection/removal, keyboard-only search and saved-place flows.

#### M6. No light scheme, forced-colours testing or accessible table treatment

- **Where:** `index.html:15` (`color-scheme: dark`), `35-54` (dark tokens only),
  `363-366` (reduced motion only).
- **Evidence:** The design is dark-only. No `prefers-color-scheme: light`, no
  `forced-colors` handling, no explicit high-contrast mode. The score is repeated
  in the radial number, badge and summary; there is no table view for the 72-hour
  list (which does not exist yet). Automated testing was Chromium-only. The
  optional map also keeps Leaflet’s default 30×30 px zoom buttons and 13×13 px
  layer checkboxes, so the README’s blanket “44×44 px touch targets” claim is not
  true for the map controls (their labels enlarge the checkbox hit area, but the
  zoom buttons remain 30 px). At 320 px/200% text the page overflows to 610 px
  (the mode fieldset, cards and inputs exceed the viewport); at 320 px/100%,
  640 px/200% and 1280 px/200% it does not. The 320/200 case is outside the usual
  1.4.10 reflow matrix (320 px at 400% zoom) and is not a proven 1.4.4 failure, but
  the README’s broad “survives 200 % zoom” claim should name the matrix it was
  tested at or the layout should be fixed.
- **Correction:** Provide light and dark tokens with contrast verification, test
  forced-colours, keep a text equivalent for the score, avoid repeating the same
  score in adjacent elements, and use a real table or description list for
  multi-event forecasts.
- **Regression test:** axe/contrast in both schemes, forced-colours screenshot,
  reflow at 320/100, 640/200, 1280/200 and 320/200 text with the result recorded
  (not assumed), table semantics, no colour-only state.

#### M7. No request timeout/abort, caching or request budget

- **Where:** `index.html:1552-1565`, `1592-1595`, `1845-1847`,
  `1518-1550`.
- **Evidence:** Every prediction makes five requests (main, three corridor, AQ)
  and repeats all of them on a mode change (`2199`). There is no `AbortController`,
  timeout, retry policy, cache or deduplication. Search has no abort/generation
  guard. A stalled request leaves “Loading…” indefinitely.
- **Correction:** One main request with 72 h of hourly data, one AQ request,
  corridor points batched or bounded, cache keyed by provider/location/model/
  variables with a documented TTL, abort stale requests, and reuse cached data for
  both event types and the 72-hour list. Refresh only on explicit request,
  location change, staleness, or an event outside the cached range. Measure
  requests/bytes/timers.
- **Regression test:** request counts per session, cache hit/miss, abort on
  location change, timeout path, no duplicate forecast requests for algorithm
  comparison.

#### M8. Map failure leaves a blank panel and leaks a polling interval

- **Where:** `index.html:2036-2058` (`ensureLeaflet`), `2173-2189`
  (`onMapToggle`), `2052-2056` (error).
- **Evidence:** Blocking the Leaflet script leaves the 384 px map container
  visible with `aria-expanded="true"` and “Hide satellite cloud map”, plus the
  error alert. The “already loading” branch uses an unbounded `setInterval` that
  is never cleared if loading fails (`2039-2042`).
- **Correction:** On load failure, hide the container, reset `aria-expanded` and
  the toggle label, clear the wait interval, and guard `window.L`. Retry should be
  explicit.
- **Regression test:** abort Leaflet JS/CSS; assert hidden/empty-state, no
  interval growth, toggle reset, accessible error.

#### M9. CDN and credential hardening

- **Where:** `index.html:19` (SunCalc), `2031-2032` (Leaflet),
  `.github/workflows/deploy.yml:36` (key injection).
- **Evidence:** No Subresource Integrity on either third-party script; no CSP;
  Leaflet is loaded dynamically without integrity; the CARTO key is injected raw
  into a JS string. The key is public by design, but a malformed secret can break
  the page. Actions are tag-pinned.
- **Correction:** Add SRI/crossorigin for pinned CDN assets, add a deploy-time CSP
  compatible with inline CSS/JS (hashes/nonces) or document the exception, encode
  the key with `JSON.stringify`, and pin actions to commit SHAs.
- **Regression test:** CSP violation report is clean for normal flows; malformed
  secret cannot break the page; SRI mismatch is detected.

#### M10. Geolocation error handling relies on non-standard instance constants

- **Where:** `index.html:1754-1771`.
- **Evidence:** The code compares `err.code` with `err.PERMISSION_DENIED` and
  `err.POSITION_UNAVAILABLE`. Those constants are defined on the
  `GeolocationPositionError` interface, not on the error object instance. In
  Chromium with geolocation permission set to denied via CDP, the real error
  object had own keys only `["code", "message"]`; `PERMISSION_DENIED` and
  `POSITION_UNAVAILABLE` were `undefined`. The app treated the denial as
  retryable, retried, and finally announced **“The location request timed out”**
  instead of “Precise location is blocked”. It also stayed disabled during the
  unnecessary retry. A synthetic `{ code: 1 }` object reproduces the same result.
- **Impact:** Users who denied permission can receive the wrong recovery
  instruction and an unnecessary second request.
- **Correction:** Compare numeric `code` values (1 = permission denied,
  2 = position unavailable, 3 = timeout), handle unknown codes explicitly, and
  keep the original error message for diagnostics. Do not use truthiness.
- **Regression test:** mock each code and assert the correct message, no retry
  for permission denial, button re-enabled, and focus/announcement preserved.

#### M11. Horizon-distance and “100+ km cloud” claims overstate the physics

- **Where:** `index.html:1281-1288` (`renderSky`), `1608` (`state.elevation`).
- **Evidence:** The code computes `eye = 1.7 + state.elevation` and
  `distKm = 3.57 * sqrt(eye)`. The provider’s `elevation` is the model grid’s
  height above sea level, not the observer’s height above the surrounding terrain.
  At Denver (~1600 m) this gives ~143 km, but the plains are also ~1600 m; the
  visible horizon depends on height above local terrain. The text also says
  “the clouds that catch the colour are often 100+ km out”, which is not
  established: relevant clouds can be overhead or within tens of kilometres.
- **Impact:** The app can give a misleading distance and encourage users to look
  too far toward the horizon; the Bangkok case’s urban obstruction is a reminder
  that local horizon geometry matters more.
- **Correction:** Use height above local terrain if available, or label the
  calculation “geometric horizon over a smooth sea-level surface” with the
  assumption. Remove/qualify the “100+ km” claim. Do not use model grid elevation
  as the observer’s height.
- **Regression test:** Denver/coastal/valley/urban cases; assert the caveat is
  present and the distance is not presented as terrain-aware; compare with a
  terrain-aware horizon calculation where available.

### Low

- **L1. “Since last visit” date math can be wrong.** `recordVisit()` stores
  device-local `getHours()`/`getMinutes()` (`index.html:1882`) and
  `renderSinceLast()` uses `Math.round((Date.now() - prev.at) / 86400000)`
  (`index.html:1909`). A visit yesterday at 01:00 viewed today at 23:00 is
  reported as “2 days ago”; DST/device timezone changes distort the comparison.
- **L2. Saved-place data is unvalidated.** `renderSaved()` assumes every stored
  object has `name`/`lat`/`lon` (`index.html:1979-2008`). Corrupt localStorage or
  a schema change can break the list.
- **L3. `window.prompt` for naming a place** (`index.html:2015`) is blocking,
  unstyleable and may be unavailable in embedded contexts. A native `<dialog>` or
  inline form is preferable.
- **L4. No `<noscript>` fallback.** With JavaScript disabled the page displays
  “Loading atmospheric data…” forever. A static explanation and links are cheap.
- **L5. Privacy disclosure and attribution are incomplete.** IP geolocation runs
  automatically; coordinates go to ipapi.co, Open-Meteo, RainViewer (after map
  open), CARTO/Esri (after map open). The footer credits providers but there is no
  privacy note, retention statement or consent for automatic IP lookup. “No
  tracking” in the README is true for analytics but not for third-party requests.
  Open-Meteo’s air-quality docs also reference CAMS ENSEMBLE attribution, and the
  geocoding API is based on GeoNames; neither is credited. Confirm the exact
  licence obligations and add them to the footer, README and diagnostics.
- **L6. Favicon 404.** The only console error in a normal page load.
- **L7. Duplicate names.** `labelFor()` joins `name, admin1, country`
  (`index.html:1798-1800`); “Bangkok, Bangkok, Thailand” is possible. The IP
  label builds the same way (`1719-1720`). Deduplicate when the region equals the
  city.
- **L8. Error messages expose raw `err.message`** (`index.html:1660-1661`), which
  can be “Failed to fetch” or an HTTP status string. Provide a user-facing cause
  and a retry action while preserving technical detail in diagnostics.

## 5. Requirement-by-requirement status

Status vocabulary: **Implemented** = meets the requirement in the current code;
**Partial** = some capability exists but material parts are missing; **Missing** =
no implementation; **Incorrect** = implemented in a way that conflicts with the
requirement or is scientifically misleading; **Obsolete** = not applicable to this
codebase.

| Prompt section | Current behaviour | Status |
| --- | --- | --- |
| 5. Location hierarchy | IP first (`2224`); GPS on click; no permissions/accuracy/source distinction; “Exact (GPS)” label | **Incorrect** |
| 5. Device time context | Device timezone not captured; only location tz after forecast | **Missing** |
| 6. Race prevention | Shared mutable state; no request id/abort/stale guard | **Missing** |
| 7. Unified scheduler | One event via `nextEvent`; auto mode via `pickDefaultMode`; no 72 h list | **Missing** |
| 8. Expired recommendations | No negative countdown, but shows “Ended” and stale event; no rollover | **Partial/Incorrect** |
| 9. Countdown | Absolute recalculation each second; starts only after weather; 1 s wakeups; SR every minute | **Partial** |
| 10. Timezone/forecast alignment | Location tz display; string parsing with offset; DST risk; no unixtime | **Partial** |
| 11. Scoring assumptions | Additive weighted model; mid/high average; total unused; weak low-cloud penalty | **Incorrect** |
| 12. Missing-data handling | Null coerced to favourable/neutral; essential factors not classified | **Incorrect** |
| 13. Corridor sampling | 50/100/150 km low-cloud only; weighted; no batching/geometry/full window | **Partial** |
| 14. Atmospheric retrieval | cloud total/low/mid/high, humidity, visibility, AOD; missing precip/weather_code/radiation/ensemble | **Partial** |
| 15. Confidence | None | **Missing** |
| 16. Peak colour | Fixed minute offsets; mislabelled “astronomical” | **Incorrect** |
| 17. Terrain/urban obstruction | 0/10/20-minute slider; no horizon angle/direction; phases not all shifted consistently | **Partial/Incorrect** |
| 18. 72-hour forecast | None | **Missing** |
| 19. Diagnostics | None | **Missing** |
| 20. Observation recording | Only “visit” snapshots; no observations/photos/scale | **Missing** |
| 21. Accessibility | Strong static baseline; dynamic search ARIA/focus defects; dark-only; no forced-colours evidence; repetitive score | **Partial** |
| 22. Sustainability/performance | Lazy map; five requests per prediction; 1 s timer; no cache; no measurement | **Partial** |
| 23. Regression tests | None | **Missing** |
| 24. Phases | None started; this is Phase 0 | **Missing** |
| 25. Empirical validation | None; no observation records/calibration | **Missing** |
| 26. Acceptance criteria | Not met | **Not met** |

## 6. Baseline test evidence

These tests were run locally against the reviewed commit. They are evidence about
the current build, not proof that the proposed changes will pass.

| Test | Result |
| --- | --- |
| Inline JavaScript parse (`new Function`) | Pass |
| axe-core 4.10.2, default loaded state | 0 violations; 3 incomplete colour-contrast checks (SVG radial text and emoji) |
| axe-core 4.10.2, search results visible | 2 violations: `list` (serious), `aria-allowed-role` (minor) |
| html-validate 9.7.1 | 1 error: `aria-label` on `#loc-results` |
| Reflow 320 px / 100% | No horizontal scroll |
| Reflow 640 px / 200% | No horizontal scroll |
| Reflow 1280 px / 200% | No horizontal scroll |
| Reflow 320 px / 200% text | Horizontal overflow to 610 px; not a proven WCAG failure, claim needs qualification |
| Map open | Leaflet loaded, 12 tiles, rain-radar fallback worked, no map exception |
| Missing-data simulation | 22/100 fabricated score with all fields `n/a` |
| Failed-forecast simulation | Previous 98/100 remained visible |
| Two-location race | Status B, data A |
| Delayed IP after saved-place selection | IP result overwrote the saved place |
| Countdown inside peak window | `00:00 until Peak Cloud Burn`; SR “About 0 minutes” |
| Focus after search result / saved-place removal | `document.activeElement` = `<body>` |
| Real Chromium geolocation denial | Error object had only `code`/`message`; app announced “timed out”, not “blocked”, and retried |

## 7. Bangkok observation

The first validation case is recorded in
`tests/fixtures/observations/2026-11-30-bangkok/`. The supplied observation is
classified **suspected false positive with incomplete supporting meteorological
data**:

- Location: Bangkok, Thailand; `Asia/Bangkok`.
- Reported score: 98/100, “Vivid Burn Expected”; sunward horizon low cloud 6%.
- Reported arrival 05:31; peak 06:06–06:16; astronomical sunrise 06:26;
  bearing 112° ESE; terrain-adjusted sunrise 06:51.
- Reported photographs around the viewing period, including 06:05, show extensive
  cloud, diffuse blue illumination, no substantial warm colour, and urban
  horizon obstruction.
- The original API responses, exact coordinates, camera bearing, cloud altitude,
  optical thickness and full photo timestamps are unavailable.
- The photographs are not present in this repository, and their inclusion is not
  authorized here. No EXIF data was imported or published.
- The reported values are preserved exactly as supplied. The 05:31 arrival and
  06:51 terrain-adjusted sunrise are both consistent with the current fixed
  offsets plus a terrain slider value of 10, but the slider setting was not
  recorded. That inference is documented as an inference, not confirmed metadata.

A live re-run at 2026-11-30 06:27 Asia/Bangkok (after sunrise, so the app selected
the next sunset) produced 96/100 with a 9% horizon. That is **not** a reproduction
of the 98/100 morning observation: the time, mode and forecast were different.

A **post-hoc** same-day Open-Meteo retrieval at about 06:40 local (approximate
coordinates, not the original response) returned total cloud 100%, low cloud
1–9%, mid cloud 34–100%, high cloud 99–100%, RH 73%, visibility 19.7 km and
AOD 0.17–0.21 around 05:00–07:00. Applying the current additive formula to the
06:00 values with a 9% horizon yields approximately 98/100. This is consistent
with the reported score and with the suspected false-positive mechanism: a
near-total high-cloud layer is treated as an ideal canvas while total cloud
coverage is ignored. It is **not** proof that these were the original inputs, and
it does not justify a Bangkok-specific penalty. The original response remains
unavailable.

The case must not be used to hardcode a Bangkok penalty.

## 8. Risks to the next phase

1. **Scientific overreach.** The current UI states “Vivid Burn Expected” as if it
   were a calibrated forecast. Rewriting the model without validation could
   replace one unvalidated claim with another. Confidence must be separated from
   quality, and the language must be qualified until calibration exists.
2. **Scope coupling.** A UI redesign, location rewrite, scheduler, scoring model
   and observation store in one change would make regression analysis impossible.
   Phase the work and keep v1 scoring available for offline comparison.
3. **Data availability.** Open-Meteo hourly cloud variables are model output, not
   observations. Cloud optical thickness, layer overlap and exact model run
   metadata are not available in the current API use. The design must say so.
4. **Accessibility regression.** The current static accessibility baseline is
   good. New event tables, confidence labels, diagnostics and observations need
   the same discipline; automated checks alone are insufficient.
5. **Privacy drift.** Observation recording and diagnostics can capture precise
   coordinates and photos. Defaults must be local-only, explicit, rounded and
   deletable.

## 9. Review gate status

- [x] Full repository inspected.
- [x] Published application fetched and compared.
- [x] Dependencies, workflows, commits, issues and PRs inspected.
- [x] Reviewed SHA recorded.
- [x] Current implementation documented.
- [x] Proposed architecture documented (`proposed-architecture.md`).
- [x] Bangkok validation case created.
- [x] Independent review packet prepared (`independent-review.md`).
- [x] Independent Reviewer A report received (`reviewer-a.md`).
- [x] Independent Reviewer B report received (`reviewer-b.md`).
- [x] Findings reconciled; implementation decisions documented in
      `independent-review.md` §14.
- [x] Cross-family reviews obtained: Reviewer C (`openai/gpt-oss-120b`, OpenAI
      open-weight) and Reviewer D (`google/gemma-4-31B-it`, Google Gemma).
- [ ] Implementation approved/started (intentionally not started).

**No application code changes were made. The Phase 0 review gate is complete.
Implementation should begin only after the owner approves the reconciled Phase 1
scope and the deployment decision.**
