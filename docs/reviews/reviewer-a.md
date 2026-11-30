# Independent review A — architecture and correctness

**Review gate:** Phase 0 (pre-implementation)
**Reviewed commit:** `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f`
**Review date:** 2026-11-30
**Reviewer:** Reviewer A (DeepSeek-V4.1-Flash), independent instance
**Scope:** asynchronous state, races, location/permissions, timezone and forecast
alignment, solar scheduling, countdown/lifecycle, request efficiency/caching/abort,
accessibility, security/privacy, regression-test design.
**Code changes:** none. This is the only file written.

> This review does not approve the current implementation or the proposed
> architecture. It does not claim scientific validation. Meteorological model
> choices are Reviewer B's remit; this report only tests whether the software
> claims and data flow are technically defensible.

## 1. Verdict

**The current implementation is not reliable enough to plan around.** It is a
useful prototype with a genuinely good static accessibility baseline, correct solar
geometry, careful corridor intent and safe text insertion, but three independent
correctness failures can produce actionable guidance that does not match the
selected place: a failed request leaves the previous location's score and timeline
visible; overlapping requests have no identity or cancellation; and missing or
total-overcast data can be turned into a high score. I reproduced the first live:
after selecting a new place and forcing the forecast request to return HTTP 500,
the page showed the new place name with the old place's **98/100 "Vivid Burn
Expected"**, old direction and old timeline, while the countdown had already
recomputed against the new event. The countdown is also absent when weather fails,
does not roll over after the event, can display `00:00` inside a peak window, and
can announce "About 0 minutes" to screen readers. Timezone handling uses one
`utc_offset_seconds` for every row of a response and silently falls back to device
time if the IANA zone is rejected. These are planning errors, not polish.

**The proposed architecture is directionally sound but not implementable as
written.** Pure modules, an explicit event model, request contexts, a separate
confidence field, diagnostics and deterministic tests are the right direction.
However, the proposed async pattern is under-specified: the sample uses one
module-level `sequence` and one `activeRequest`, then prescribes the same pattern
for IP, GPS and search. If they share the counter, an unrelated search can
invalidate a weather render; if they do not, the weather guard does not cover
selection changes. An aborted request can still resolve through a "safe" fetch
wrapper and render unless the guard is checked at every step, and the sample never
clears the previous result when a new request starts. `deviceContext.now` is
frozen at startup and will be stale. The proposed `forecast_days=4` is not "72 h
plus margin" from an arbitrary start; there is no `past_days` for a window that
begins before local midnight, and `unixtime` must not have the response offset
subtracted twice. Most seriously, the proposed `src/` split breaks the current
deploy workflow, which copies only `index.html` into the Pages artifact, and the
Actions artifact is **not** what the live site is serving today.

**What must change before any code is written:** (1) settle the deployment
artifact and Pages source, and make a smoke test part of CI; (2) replace the
request pattern with per-domain request identity, a selection epoch, explicit
timeouts, and an AbortError policy that cannot be swallowed; (3) write the
missing-data and time contracts (epoch/`unixtime`, IANA validation, essential vs
optional inputs) as testable rules; (4) rebuild the countdown and schedule from
solar data before any weather request; (5) cut the module split to the minimum
needed for testing and make every acceptance criterion measurable. Phase 1 should
not start until those five points are reflected in the design document and in
failing tests.

## 2. Method and evidence

Read in full: `docs/reviews/current-implementation.md`,
`docs/reviews/proposed-architecture.md`, `docs/reviews/independent-review.md`,
`tests/fixtures/observations/2026-11-30-bangkok/{README.md,observation.json}`,
`index.html` (all 2,228 lines), `README.md`, `.github/workflows/deploy.yml`.
Inspected the live page and HTTP headers; ran Playwright checks against the live
page; ran axe-core 4.10.2 on the live page with search results present and in the
loaded data state; checked the Open-Meteo contract with the documentation and live
requests; read the SunCalc 1.9.0 source. I did not read Reviewer B's report.

Live checks were run in a shared Playwright browser; its clock read
`2026-11-30 06:22 Asia/Bangkok`, about 19 minutes behind the GitHub HTTP `Date`
header. Exact countdown values below are therefore illustrative; the structural
findings do not depend on them.

## 3. Findings (highest severity first)

### F1 — Critical — A failed fetch leaves an actionable result from another place, and the countdown can contradict the visible timeline

**Where:** `index.html:1567-1663` (`runPrediction`), `1659-1662` (catch),
`1577` (event set before the fetch), `1657` (timer started only on success),
`1390-1444` (`updateCountdown`), `2218-2220` (visibility handler).

**Evidence:** `runPrediction` writes `state.event` at `1577` and starts the fetch at
`1591`; on success it renders and calls `startCountdown()` at `1657`. On failure the
catch only calls `setAlert()`; it never hides the score, timeline, data or map
sections, never stops the timer, and never clears `state.event`, `state.tz` or
`state.lastScore`. The running timer then recomputes `timelinePhases()` from the
**new** `state.event` while the DOM still contains the **old** timeline.

I reproduced this on the live page: loaded Bangkok, Thailand (98/100, 112° ESE,
timeline 05:41/06:26), intercepted `**/v1/forecast**` with HTTP 500, then selected
"Bangkok, East Java, Indonesia". Result: status "Location: Bangkok, East Java,
Indonesia"; alert "Weather request failed (500)"; score still **98** and "Vivid
Burn Expected"; direction still **112° ESE**; timeline still the old Bangkok
sunrise; countdown **10:26:47 until Target Arrival**, which belongs to the new
location's sunset. The old destination and the new destination were different
islands. The same defect occurs while a new request is still loading: the old
result remains fully actionable under the new place name.

**Impact:** The user can plan around a time, bearing and score for a different
location. This is the most serious trust defect in the app and directly violates
the brief's "never present expired or wrong-location guidance as actionable".

**Proposed correction:** Make prediction a state machine
(`idle | loading | ready | error | stale`) keyed by a request context. On any
location change or new prediction, immediately mark all result sections stale (or
hide them and show "Updating for <new place>"); stop the countdown; retain the
failed location name visibly; on failure show an error/insufficient state with a
retry action. Never leave an actionable score, bearing or arrival time from a
different context. `state.event` must belong to the same context as the rendered
result, or not be rendered at all.

**Regression test:** integration test with a successful A response, then a failing
B response; assert B's name is shown as failed, A's score/badge/timeline/bearing
are absent, the timer is stopped (or in a consistent error state), and retry
works. Add A success → B slow success → assert no A data rendered under B while
loading, and no A data after B renders. Add A success → B fail → A success again
(no resurrection of stale A as if it were B).

**Remaining uncertainty:** none about the code path; the exact visual treatment is
a product decision. The live reproduction used a live forecast, not the original
Bangkok observation.

### F2 — Critical — No request identity, cancellation or stale guard; concurrent operations mix locations and corrupt visit history

**Where:** `index.html:958-978` (shared mutable `state`), `1595-1658` (callback
reads globals), `1700-1711` (`setLocation`), `1713-1732` (IP), `1734-1784` (GPS),
`1838-1848` (search), `2195-2201` (mode change), `1875-1899` (`recordVisit`).

**Evidence:** The success callback uses `state.event` (`1607`, `1618`, `1629`),
`state.tz` (`1603`), `state.tzOffsetSec` (`1604`), `state.bearing` (`1586`,
`1598`) and `state.lat` (`1568`) rather than a snapshot taken at call time.
`loadByIp` has no request identity: a delayed `ipapi.co` response calls
`setLocation()` unconditionally (`1715-1722`). `loadByGps` likewise has no
generation check (`1746-1751`), and a second attempt's callback can land after a
manual selection. Search (`1843-1847`) has no abort or generation check, so an
older query can replace a newer result list. A mode change re-fetches all five
requests (`2200`) without cancelling the previous prediction. `recordVisit(lat,
lon, score)` (`1653`) uses the current `state.mode` and `state.event`, so a late
response can write a visit record for one location with another location's event
and score.

The shared `state` is the root cause; there is no `AbortController`, no request
ID, no location epoch and no "apply only if still current" check anywhere.

**Impact:** Data from two locations can be combined into one displayed result,
including a score computed from one place's weather and another place's event
hour. This is a correctness failure, not just a transient visual race. It also
poisons the "since last visit" baseline and any future diagnostics built on the
same state.

**Proposed correction:** Every operation gets an identity and a cancellation path:
an immutable request context containing location id/coordinates/source/timezone,
event id/type/timestamp/window/bearing, model configuration and algorithm version;
a monotonic request id per domain; a location/selection epoch; one
`AbortController` per operation; and a guard immediately before every state write
and every render. A manual selection must abort IP and GPS lookups. A late IP or
GPS callback must be ignored, not applied. Search must have its own generation
counter. Do not write cache or visit history from an aborted or stale request.

**Regression test:** deterministic mocked-fetch matrix:
A slow then B fast; A slow then B; B fails after A succeeds; A resolves after B
(no A render); abort A when B starts; late IP after manual selection; late GPS
after search; two rapid searches out of order; rapid mode toggles; failed newer
request must not restore an older success. Assert final state has exactly one
location/event context and no mixed fields.

**Remaining uncertainty:** none about the absence of guards; the exact
interleavings need deterministic tests because live timing is not reproducible.

### F3 — Critical — Missing values and total-overcast data can be scored as favourable; the UI then states a cause that was not measured

**Where:** `index.html:1068-1081` (`scoreCanvas`), `1085-1091`
(`scoreAltitude`), `1094-1099` (`scoreClarity`), `1131-1144` (`computeScore`),
`1168-1188` (`renderSummary`), `1626-1643` (inputs), `README.md:61`.

**Evidence:** `scoreCanvas` uses `(mid + high) / 2` and treats `null` as `0`;
`null` at 0% returns `0.10`, not "missing". `scoreAltitude` starts at `0.3`, adds
nothing for missing mid/high and applies no penalty for missing `localLow`.
`scoreClarity` evaluates `null < 65` as **true** and gives 0.5 for missing
humidity; missing visibility gives 0. `computeScore` only special-cases
`horizonLow === null`; it renormalises the remaining weights and returns a number
even when essential inputs are absent. For an all-null payload the arithmetic is:
canvas 0.10×0.30 + altitude 0.30×0.10 + clarity 0.50×0.10 = 0.11 over 0.50 =
**22/100** — the same figure the lead's fixture reports. The summary then invents
a cause: with null mid/high it falls through to "There is little cloud to catch
any colour" (`1183-1184`), which was never measured. `README.md:61` says "Any
factor with no data drops out", but only the horizon and aerosol do.

I also observed a live, non-null case that shows the same mechanism: at
~06:22 Asia/Bangkok the live page showed **total cloud 100%**, mid 34%, high
100%, local low 1%, horizon 6%, and produced **98/100 "Vivid Burn Expected"**
with the summary "partial overhead cloud should catch the colour". Total cover was
100%; "partial" was true only of the mid-layer average. This is not the original
Bangkok observation and is not proof of a model error, but it is a direct
counterexample to the UI's causal claim.

**Impact:** The app can invent confidence from absent data and can call a
near-total-overcast sky "partial overhead cloud". The score is the headline
recommendation and is repeated in the accessible radial title, badge and summary.

**Proposed correction:** Classify inputs as essential / important / supplementary.
Make each factor return `null` when its required inputs are absent; never
renormalise away an essential factor; return `null` (and "insufficient data") when
essential data is missing. Use reported `cloud_cover` as the primary total; do not
add layer percentages. Guard all summary branches against `null`/`NaN` and state
only what was measured. Version the algorithm and keep v1 for offline comparison.
Do not choose a model because it lowers one city's score (that is Reviewer B's
process).

**Regression test:** fixture table with all-null, null humidity only, null cloud
only, null visibility only, empty arrays, `NaN`, `Infinity`, strings, negative and
>100 percentages, and total-100%/high-100% but mid-34%; assert no fabricated
score, no favourable claim, and no unmeasured causal sentence. Assert
`README.md:61` is true in tests for every factor.

**Remaining uncertainty:** the right physical model is Reviewer B's; the
"insufficient data" threshold is a product decision. The live 98/100 case used a
same-day forecast, not the original observation.

### F4 — High — Forecast timestamps are aligned with one offset for the whole response and fall back silently to device time

**Where:** `index.html:1027-1033` (`fmtTime`), `1491-1507`
(`nearestHourIndex`), `1602-1607` (`state.tz`/`tzOffsetSec`),
`state.tz` not cleared in `setLocation` (`1700-1711`).

**Evidence:** The main request uses `timezone=auto` (`1523-1525`), so Open-Meteo
returns local ISO strings and a single `utc_offset_seconds`. `nearestHourIndex`
subtracts that same offset from every row (`1502`). Open-Meteo's own documentation
states that the offset is resolved at request time and **"Daylight saving time
(DST) changes within the requested range are ignored"**, and recommends
`timeformat=unixtime` with conversion using the returned timezone for DST-aware
local times. A response spanning a DST transition therefore selects the wrong
hourly row by one hour after the transition. If the API ever returns times with
seconds or a different shape, `Date.parse(... + ":00Z")` yields `NaN` for every
row and `bestIdx` silently stays `0` (`1497-1506`) — the app uses the first row
(midnight) instead of failing. `fmtTime` catches an invalid `timeZone` and
silently formats in the **device** timezone (`1032`), while the timeline note
claims the location's timezone (`1365-1369`), so a rejected/absent IANA zone is
presented as location time. `state.tz`/`state.tzOffsetSec` are not reset when the
location changes.

**Impact:** Around DST the app can show or score the wrong hour; with an invalid
zone it can label device time as location time. Both are material for remote
planning.

**Proposed correction:** Store all instants as epoch milliseconds. Request
`timeformat=unixtime` and use the epoch values directly (do not subtract
`utc_offset_seconds` again for hourly rows; use the returned IANA zone for local
formatting and for daily boundaries). If ISO strings are kept, compute each row's
offset via `Intl.DateTimeFormat` with the location's IANA zone, not one fixed
offset. Validate the IANA identifier with `Intl.DateTimeFormat` before display;
on failure, show UTC with an explicit warning rather than silently using device
time. Reset timezone state on every location change. Fail closed on a parse
failure, not to row 0.

**Regression test:** synthetic response with local strings across a DST
spring-forward and fall-back (America/Toronto, Europe/Berlin, Australia/Adelaide);
a `unixtime` fixture; a malformed time array; an invalid/`null` timezone; a remote
location whose device zone differs. Assert the selected epoch, the formatted local
time, and that no device-time fallback is silent.

**Remaining uncertainty:** exact Open-Meteo behavior for daily values under
`unixtime` (the docs say to apply `utc_offset_seconds` for daily dates) is not
needed if the app uses only hourly rows; verify before using daily rows.

### F5 — High — The countdown depends on weather, stops at expiry, and shows `00:00`/“0 minutes” inside an active window

**Where:** `index.html:1657` (start only after success), `1390-1428`
(`updateCountdown`), `1408` (`Math.max(0, …)`), `1434-1438` (1 s interval),
`2218-2220` (visibility only), `1707` and `2198` (`lastSrMinute` resets).

**Evidence:** `startCountdown()` is called only from the success callback, so a
failed forecast means no countdown at all — the primary planning feature. When
the last phase passes, `updateCountdown` writes "Ended", announces it and stops
(`1400-1405`); it never selects the next sunrise/sunset, so after a sunset the
score and timeline remain primary. The loop chooses the first phase whose
`endTime || time` is greater than now; while now is inside a phase's time range but
before its `endTime`, `next.time` is in the past and `Math.max(0, …)` yields
**00:00** (`1395-1408`). The screen-reader announcement uses
`Math.ceil(diff/60000)`, which yields "About 0 minutes until Peak Cloud Burn"
(`1420-1426`). The timer runs every second even when the event is hours away, and
`visibilitychange` only recalculates; it does not suspend the interval or refresh
an expired event. `lastSrMinute` is reset on mode change and only on auto-mode
location changes (`1707`), so an explicit-mode location change can suppress the
first announcement.

**Impact:** The app answers "when is my next opportunity?" only when the weather
API works, stops answering after the first event, and gives a false precise
`00:00`/“0 minutes” during the most important window — confusing for sighted and
screen-reader users.

**Proposed correction:** Build the event schedule and countdown from solar/location
data before any weather request. Use an explicit viewing state machine
(`upcoming | go-now | peak-window | remaining-twilight | expired | unavailable`)
with invariants `recommendedArrival <= estimatedPeakStart <= estimatedPeakEnd <=
viewingEnd`. Roll over to the next opportunity when the window ends; never show a
negative or zero countdown without a state label. Use an adaptive timer
(minute-level far out, minute-change within an hour, optional seconds only in the
last minute), suspend visual updates when hidden, recalculate immediately on
visibility/clock/location/terrain/event changes, and announce only phase
transitions. Reset announcement state on every new event/location.

**Regression test:** fake clock at every boundary (arrival, peak start, peak end,
cutoff, expiry); rollover to the next event; hidden/resume; forward/back clock
jumps; overlapping windows; no-weather path; assert no `00:00`, no "0 minutes",
no negative, and at most one announcement per transition.

**Remaining uncertainty:** the exact phase names/labels are a product decision;
the invariants and no-zero rule are not.

### F6 — High — Location priority is IP-first, accuracy is mislabelled “Exact (GPS)”, and initialisation has no fallback when IP fails

**Where:** `index.html:2222-2224` (`loadByIp()` on startup), `1713-1732` (IP),
`1734-1784` (GPS), `1749` ("Exact (GPS)"), `1746-1751` (no accuracy/source
model), `1717`/`1751` (zero and arbitrary coordinates accepted).

**Evidence:** IP geolocation is the only automatic initialisation path, is called
on every load (`2224`) and is not gated by consent. Browser geolocation is only
available after clicking "Use Precise GPS" (`2207`). The success path always sets
the label "Exact (GPS)" (`1749`) regardless of `coords.accuracy` or whether the
fix came from Wi-Fi/cell; `accuracyMeters` is never read or shown. The first
attempt is high accuracy (`enableHighAccuracy: true`, 10 s) and the network fix is
only a retry after failure (`1745-1783`), which is the opposite of the brief's
priority and of battery/privacy best practice. `typeof data.latitude === "number"`
accepts `0` (valid) but also accepts out-of-range/NaN if a provider returns them;
there is no finite/range check. A delayed IP or GPS callback overwrites a manual
selection (F2). In the review environment `ipapi.co` returned HTTP 429; the live
page showed "Location unavailable — search or use GPS" with no score, no
chooser and no fallback location. Ad blockers/privacy browsers produce the same
empty first-run experience.

**Impact:** The app labels approximate or network-derived coordinates as exact,
prioritises a third-party estimate over the user's device, and can fail to
initialise at all. It also sends the user's IP to a third party on every load
without consent.

**Proposed correction:** Use the brief's order: explicit selection/saved-confirmed
→ browser geolocation when permission is already granted → user-consented
geolocation → permitted IP with a clear label → previously confirmed fallback →
manual search. Do not block first paint on IP; show a location chooser immediately.
Model `source`, `accuracyMeters`, `confirmed`, `acquiredAt`,
`isRemoteSelection` and display them. Use non-high-accuracy first, request high
accuracy only when needed or on request. Handle permission states, insecure
context, timeout, unavailable, approximate Android, desktop without GPS, zero
coordinates and non-finite/out-of-range coordinates; never call a network fix
"exact GPS". Add a privacy note and a consent path for IP.

**Regression test:** mocked permissions granted/denied/prompt/unsupported; GPS
accuracy 5 m / 120 m / null; zero/±90/±180/NaN/Infinity coordinates; insecure
context; timeout; late IP after manual; late GPS after search; IP 429; no
location at all. Assert source/accuracy labels, priority and chooser behaviour.

**Remaining uncertainty:** provider-specific rate limits and accuracy semantics;
the code-level mislabelling is certain.

### F7 — High — The proposed request-context/abort pattern is not sufficient; it can cancel unrelated renders and swallow aborts

**Where:** `docs/reviews/proposed-architecture.md` §5, especially the sample at
lines 243-273, the "one activeRequest/sequence" model, and the requirements at
285-293; `deviceContext.now` at 91-96; `prediction` example at 130-145.

**Evidence:** The sample uses one module-level `activeRequest` and one `sequence`
for the whole application. If search, IP and weather all increment the same
counter, a search keystroke can make an in-flight **weather** response fail the
`requestId !== sequence` guard and silently discard a valid render; if they do
not share it, the guard does not protect weather from IP/GPS selection. The sample
aborts the previous request but does **not** clear the previous rendered result, so
the UI still shows an actionable old score while the new one loads. It checks
`requestId !== sequence` after `fetchWeather`, but a "safe" per-resource wrapper
that catches all errors (like the current `fetchJsonSafe`,
`index.html:1561-1565`) will convert `AbortError` into `null` and let
`Promise.all` resolve, so only the sequence guard prevents a stale render — and
that guard is absent if the abort came from an operation that did not increment
the same sequence. There is no network timeout anywhere in the proposal; it only
mentions a geolocation timeout. `deviceContext.now` is frozen once at startup
(`92`), so any later use of it as "now" is stale; `utcOffsetMinutes` (`95`) is a
snapshot and is wrong for a future event across DST. `activeRequest` is never
cleared on completion, so it retains an already-finished controller.

**Impact:** The architecture's central correctness claim ("No async response can
overwrite a newer selection") is not established by the proposed pattern. It can
either let a stale response through or cancel a valid one for the wrong reason.

**Proposed correction:** Separate identities per domain (`weatherRequestId`,
`ipRequestId`, `gpsRequestId`, `searchRequestId`) plus a `selectionEpoch` that
increments on every deliberate location change. Pass an immutable context to
`fetchWeather`, and render only if `context.selectionEpoch === currentEpoch &&
context.requestId === weatherRequestId`. Abort IP/GPS when a manual selection is
made; abort weather when the selection changes. Never swallow `AbortError` in
"safe" wrappers — rethrow it or check `signal.aborted` before returning. Use one
controller per operation plus an explicit timeout (e.g., `AbortSignal.any` where
supported, or a timer that aborts) and distinguish timeout from user abort. Clear
`activeRequest` on completion. Replace `deviceContext.now` with a `now()` port;
store an IANA zone, not a fixed offset, for future events. Clear/mark the old
result at request start.

**Regression test:** unit-test the controller with a fake clock: search
concurrent with weather (must not cancel weather); weather request A aborted by
selection B (no A render); timeout vs abort; `fetchJsonSafe` abort propagation;
late IP/GPS; stale completion after a new selection. Assert `render` called
exactly once, for the current epoch.

**Remaining uncertainty:** the exact module boundaries are a design choice; the
collision and AbortError risks are concrete.

### F8 — High — The proposed `src/` split cannot be deployed by the current workflow, and the Actions artifact is not the live site

**Where:** `.github/workflows/deploy.yml:33-36` (only `index.html` copied),
`index.html:28` (CARTO placeholder), `README.md:95-99` and `101-115` (deploy
instructions), `proposed-architecture.md` §2 (`src/` layout) and §17.

**Evidence:** The build step creates `_site` and writes **only**
`_site/index.html`:
`perl -pe 's/__CARTO_API_KEY__/$ENV{KEY}/g' index.html > _site/index.html`.
If the proposal adds `src/app.js`, `src/time.js`, etc., the Actions artifact will
404 every module. The README tells the owner to set Pages Source to **GitHub
Actions** to use the CARTO secret (`README.md:108-111`), which is exactly when this
breakage matters.

The current live site is byte-identical to the raw `index.html` (SHA-256
`03fe9854…f96a9`) and still contains the literal `__CARTO_API_KEY__`
(`grep` of the live file). The Actions run for this SHA completed successfully
(build and deploy jobs), but the live file cannot be the Actions artifact: with
an empty `CARTO_API` secret the Perl substitution would replace the placeholder
with an empty string, not leave it. `gh api repos/mgifford/sunclipse/pages`
reports `build_type: legacy`, `source: main`, and the live `last-modified` is 15 s
after the Actions deploy completed. So the effective source today is the legacy
Pages build, not the workflow's `_site`. The CARTO injection path is therefore
documented but not in effect; if it were switched on, the multi-file split would
break, and if both builds run, the winner depends on timing.

The secret is injected raw into a JavaScript string. `KEY="$CARTO_API" perl -pe
's/__CARTO_API_KEY__/$ENV{KEY}/g'` handles `&`/`/` safely, but a secret containing
`"`, a newline or `</script>` breaks the inline script or injects markup. The
workflow also pins actions to tags (`@v4`, `@v3`) rather than commit SHAs.

**Impact:** A Phase 1 module split can deploy a non-functional site; the CARTO
feature can silently never work; a malformed secret can break or inject into the
page; the deployment path is nondeterministic.

**Proposed correction:** Assemble the complete runtime tree (`index.html`, `src/`,
vendored SunCalc if used, any assets) into `_site`, not just `index.html`. Choose
one Pages source and make it explicit in the README and workflow; if Actions is the
source, disable/ignore the legacy build and add a post-deploy smoke test of the
real URL (modules 200, app renders, no 404). Encode the key safely (e.g., a
separate public config file, or `JSON.stringify` plus `</script>` escaping) and
validate it at build time. Pin actions to SHAs. Add a deploy gate that runs the
tests and fails on any missing artifact file.

**Regression test:** build the artifact and assert every runtime file exists;
serve `_site` under `/sunclipse/` and run a Playwright smoke test; inject test
secrets containing `"`, `</script>`, newline, `&`, `/`, empty; assert the page
still parses and the key is correctly encoded (or explicitly rejected). Assert CI
fails if the workflow's Pages source is legacy while it claims Actions.

**Remaining uncertainty:** the unauthenticated Pages API returned 404; the
`gh api` result and live bytes are the evidence. I could not inspect the uploaded
artifact directly.

### F9 — High — Categorical quality claims, "Measured" model output and fixed-minute "astronomical" phases are presented as facts

**Where:** `index.html:1121-1127` (categories), `1170-1186` (summary),
`1192` ("Measured at the hour of astronomical …"), `1295-1360`
(`timelinePhases`), `1317` and `1346` ("astronomical sunrise/sunset"),
`753` ("Measured at the hour of the event"), `README.md:63-64`.

**Evidence:** The score is a point estimate from an additive heuristic with no
confidence and no algorithm version. It is labelled "Vivid Burn Expected" at
≥90 and the summary says "Worth heading out" (`1170-1173`). The data note says
"Measured at the hour of astronomical sunsight" (`1192`) although the values are
Open-Meteo **model output**, and the event is SunCalc's apparent horizon at
−0.833°, not the astronomical (−18°) definition; the timeline repeats
"astronomical sunrise/sunset" (`1317`, `1346`). The phase times are fixed offsets
(±10/15/20/25/45 min) modified by a fixed terrain minute value (`1304-1356`), so
the "Peak Cloud Burn" window is an arbitrary heuristic presented with minute-level
precision. No event date is shown, so a next-morning sunrise can look like today's.

**Impact:** The UI makes a categorical claim the data cannot support and
misdescribes both the source (model vs measurement) and the astronomy. This is a
trust and accessibility problem: the claim is repeated in the radial title and
summary, which screen readers announce.

**Proposed correction:** Until calibration exists, use "High colour potential
(provisional)"-style language with a confidence qualifier and reasons. Say
"forecast/model output", not "measured". Replace fixed offsets with documented
solar-altitude thresholds (civil twilight, apparent horizon, a low-sun colour
window) and label them estimates; show the local date and timezone with every
event. Reserve "astronomical" for the −18° definition. Keep the astronomical
event, heuristic viewing window, meteorological colour potential and observed peak
separate (as the proposal intends) and do not claim minute-level certainty without
evidence.

**Regression test:** snapshot/language tests for every band and confidence level;
assert no "Vivid Burn Expected"/"Worth heading out"/"measured" for
uncalibrated/provisional states; assert "astronomical" appears only with an actual
−18° calculation; assert dates are present; high-latitude/equator/DST phase tests
assert ordering and variation.

**Remaining uncertainty:** the exact wording and model are Reviewer B's; the
factual mislabels are code-level.

### F10 — Medium — Five requests per prediction, duplicate work on mode change, no timeout/cache, and no request budget against provider limits

**Where:** `index.html:1518-1550` (URLs), `1592-1595` (`Promise.all`),
`1552-1565` (fetch helpers), `2200` (mode re-fetch), `1845-1847` (search),
`1715` (IP).

**Evidence:** Every prediction issues one main forecast, three corridor
forecasts and one air-quality request (`1591-1594`). A mode change re-runs all
five (`2200`) even though the main and AQ requests are identical for the same
location; only the corridor bearing differs. There is no `AbortController`, no
timeout, no retry policy, no cache and no deduplication. `fetchJsonSafe` has no
timeout, so a stalled "non-essential" corridor request blocks the whole
`Promise.all` indefinitely — the comment calls it non-fatal, but the composition
makes it fatal to latency. Search has no abort; IP has no abort. Open-Meteo's free
tier is limited to **10,000 calls/day, 5,000/hour and 600/minute**, non-commercial
only, CC-BY 4.0; five calls per prediction caps a deployment at ~2,000
predictions/day from one IP/application, before retries and mode toggles. The
provider supports comma-separated multiple coordinates (verified live), which
could reduce corridor HTTP overhead if it is materially useful. The AQ API uses
CAMS: 11 km European / 45 km global, so a "corridor" of AOD points is not
supported by the data resolution.

**Impact:** Unnecessary latency and quota use; a stalled non-essential request
can leave "Loading…" forever; the design has no measured budget.

**Proposed correction:** One main request with enough hourly data for the whole
horizon, one AQ request, and a bounded corridor set (or one multi-location
request if verified); cache by provider + rounded coordinates + model selection +
variables + time range with a versioned TTL; abort stale requests; use explicit
timeouts; count requests/bytes/timers; reuse the forecast for both event types and
the 72 h list; never fetch duplicate data to compare algorithms. Document the
Open-Meteo/CAMS limits and attribution.

**Regression test:** request-count assertions per session; mode change should not
repeat identical main/AQ requests; stalled corridor must not block the essential
result beyond the timeout; cache hit/miss/expiry; abort does not populate cache;
429/500/timeout paths; multi-location response parsing.

**Remaining uncertainty:** whether multi-location batching reduces provider
compute (the docs only promise HTTP output shape); the proposal correctly says not
to claim that. Exact ipapi limits were not verified; a 429 was observed.

### F11 — Medium — The 72 h/`unixtime`/model-metadata parts of the proposal need contract corrections and event invariants

**Where:** `proposed-architecture.md` §6.1 (299-317), §6.2 (319-334), §6.3
(349-360), §7 (369-378), §8.1 (412-433), §11 (566-600).

**Evidence:**
- `forecast_days=4` (`418`) is four local calendar days starting at 00:00 today,
  not "72 h from now plus margins". At 23:00 local it leaves only ~73 h to the end
  of day 4; at 00:30 a viewing window that began before midnight is not covered
  without `past_days`. Use `forecast_days=5` (or `start_date`/`end_date` in UTC)
  plus `past_days=1` if a window can start before local midnight, and test the
  worst-case start.
- `timeformat=unixtime` (`412`) returns epoch **seconds** in UTC. Daily values
  need `utc_offset_seconds` applied to reproduce local dates. Do not subtract the
  offset again from hourly epochs; convert/format with the returned IANA zone.
- `model: "best_match"` (`424-425`) is a **selection**, not a model. Open-Meteo's
  standard response has no model run time; `best_match` can change per
  variable/location. Record `modelSelection: "best_match"`, `model: null`,
  `modelRunAt: null`; never invent a run time. If a specific model is needed,
  select it explicitly and document the variables it supports.
- `astronomicalTime` (`117`) is defined as the apparent horizon event, which is
  exactly the mislabel F9 criticises. Rename it (`apparentHorizonTime` /
  `sunriseSunsetTime`) and keep `astronomical` for −18°.
- `localVisibilityTime` (`123`) is a single value, but §9.6 (531-539) requires
  separate east/west horizon angles. Store `horizonAngleUsed` and
  `sunAltitudeAtEvent`; a location record needs east and west angles.
- `selectNextOpportunity` (350-360) sorts active windows by earliest start; with
  overlapping windows it can pick a nearly expired window over one that just
  started. Define the overlap policy (e.g., active with the latest end, or
  "active first, then soonest start") and test it. `getViewingState` (369-378)
  assumes `recommendedArrival <= estimatedPeakStart`; enforce that invariant or
  the state machine returns "upcoming"/"go-now" in impossible orders.
- The event generator steps by absolute time and dedupes by type+timestamp; that
  is right, but SunCalc returns `Invalid Date` for polar day/night. Guard
  `Number.isFinite(time)` and return an explicit "no event of this type" record
  rather than dropping the row silently.

**Impact:** These are implementation-blocking ambiguities; each can produce wrong
rows, missing horizons or fabricated metadata.

**Regression test:** fixed-now scheduler tests for 23:59, 00:01, DST 23/25 h days,
IDL and polar cases; `unixtime` fixture; daily-offset fixture; `best_match`
response with no model metadata; overlapping window fixtures; event invariant
assertions; dedupe/ordering/id stability.

**Remaining uncertainty:** exact provider support per model/variable (verify for
the chosen model); Reviewer B owns the physical thresholds.

### F12 — Medium — Dynamic accessibility is not AA-ready: confirmed axe violations, lost focus, and a reflow claim that only holds for one matrix point

**Where:** `index.html:619` (`<ul aria-label>`), `1789-1796` and `1812-1817`
(`role=status` on `<li>`), `1826-1831` and `1998-2003` (focused element removed),
`567`/`624` (skip target), `744` (`aria-live` on terrain readout), `693-696` vs
`1365-1369` (timezone note), `702-706` (timer/SR).

**Evidence:** I ran axe-core 4.10.2 on the live page with search results visible:
two violations — **`list` (serious)** on `#loc-results` ("List element has direct
children that are not allowed: [role=status]") and **`aria-allowed-role` (minor)**
on the visually-hidden result-count `<li role="status">`. In the loaded data state
there were **0 violations** and three incomplete colour-contrast checks
(`#save-btn > span`, `#radial-number`, `.radial-unit`), matching the lead's
baseline. Activating a search result removes the focused button and leaves
`document.activeElement === BODY` (confirmed live); the same happens when
`renderSaved()` replaces the list after a remove (`1998-2003`). The skip link
scrolls to `main` but leaves focus on `BODY` because `main` has no
`tabindex="-1"` (confirmed); Chrome still sets a sequential-focus starting point,
so this is a best-practice gap rather than a proven 2.4.1 failure — I would not
call it "broken" without an AT test. At 320 CSS px / 100% the page has no
horizontal scroll (confirmed), but at 320 px / **200% text** `scrollWidth` is 610
px (model/inputs overflow by ~290 px); the README's broad "survives 200 % zoom"
claim needs qualification or a fix. The terrain readout is `aria-live` and is
rebuilt on every slider `input` (`1463-1466`), duplicating the slider's own
`aria-valuetext` and risking announcement spam while dragging. The initial
timeline note says "device's local timezone" while the loaded note says the
location's (`693-696`, `1365-1369`), so the pre-fetch copy is wrong.

I did **not** reproduce the lead's html-validate "aria-label on #loc-results"
error; axe does not flag it, and ARIA permits naming a `list`. Treat that
validator claim as unconfirmed rather than a required fix.

**Impact:** Screen-reader and keyboard users can lose their place after the two
most common location actions; the search results state is not AA-clean; the
reflow claim is overstated for small screens with large text.

**Proposed correction:** Move status messages outside the `<ul>` into a dedicated
live region, keep `<li>` elements as real list items (or use a `<div>` result
container with buttons), and remove the list `aria-label` if the validator rule is
confirmed. Restore focus to a logical heading/next control after result selection
and saved-place removal; announce the action. Add `tabindex="-1"` to `main` (or
focus the score heading) and test the skip link with a screen reader. Remove
`aria-live` from the terrain readout or debounce it; rely on `aria-valuetext`.
Fix the initial timezone note. Add a light theme, forced-colours testing and a
proper table/list pattern for the 72 h list (the proposal's §13 is a good start).

**Regression test:** axe on default/loading/error/search/72h/diagnostics/
observations/light/dark/forced-colours; focus assertions after selection/removal/
dialog; skip link; mutation-count assertions on live regions (≤1 per phase/
minute); reflow matrix 320/100, 640/200, 1280/200 **and** 320/200 text with a
documented pass/fail; keyboard-only full flow; manual NVDA/VoiceOver script.

**Remaining uncertainty:** html-validate claim unconfirmed; real screen-reader
behaviour of the fragment/skip and live-region timing needs manual testing.

### F13 — Medium — Security, privacy and attribution gaps

**Where:** `index.html:19` (SunCalc CDN), `2031-2032` (Leaflet CDN),
`28` + `.github/workflows/deploy.yml:36` (CARTO key), `1713-1732` (automatic IP),
footer `871-885`, README `66-76`, `119-121`.

**Evidence:** No Subresource Integrity or `crossorigin` on either third-party
script; no CSP (and GitHub Pages offers no repository-level custom header
configuration — the live response has no CSP/HSTS/X-Content-Type-Options). The
CARTO secret is injected raw into an inline JS string (F8). IP geolocation runs
automatically before any choice and sends the user's IP to `ipapi.co`; coordinates
go to Open-Meteo and, after opening the map, the map viewport goes to
RainViewer/CARTO/Esri. There is no privacy note, consent or retention statement;
the README's "No tracking" is true for analytics but not for these third-party
requests. The AQ docs require a clear attribution to the **CAMS ENSEMBLE data
provider** as well as Open-Meteo; the footer credits only Open-Meteo. The
geocoding API's data is based on GeoNames and its docs include an attribution
requirement; the app does not credit GeoNames. The proposed observations/photos
plan has no export container (JSON+base64 photos or a ZIP dependency) and needs
explicit EXIF/orientation/downscale tests.

**Impact:** Supply-chain compromise of a CDN script can read the public key and
the page's data; a malformed secret can break/inject; users are not told who
receives their IP/coordinates; the app may not meet CC-BY/CAMS/GeoNames
attribution terms.

**Proposed correction:** Add SRI/crossorigin for pinned CDN assets (and a local
vendored fallback where practical), a meta CSP compatible with the inline
styles/scripts (document the GitHub Pages header limitation), pin Actions to
SHAs, encode/validate the secret, and prefer a separate public config file if it
allows a stricter CSP. Add a concise privacy/third-party section and an IP consent
path. Add CAMS, Open-Meteo (CC-BY 4.0) and GeoNames attribution in the footer,
README and diagnostics exports. Define the photo export format and test EXIF
stripping with a GPS-tagged fixture; never persist the original.

**Regression test:** CSP violation report clean for normal flows; SRI mismatch
detected; secret injection fuzz cases; no `ipapi.co` request before consent;
diagnostics coordinate rounding; exported photo bytes contain no EXIF GPS;
attribution strings present.

**Remaining uncertainty:** exact licence obligations for each provider are legal
questions, not code; the CAMS attribution requirement is explicit in the AQ docs.

### F14 — Medium — Persistence and visit-history logic is device-local, unvalidated and race-prone

**Where:** `index.html:1856-1909` (`dayStamp`, `recordVisit`, `renderSinceLast`),
`1960-2026` (saved places), `2015` (`window.prompt`).

**Evidence:** `recordVisit` stores `state.event.getHours()/getMinutes()` (`1882`),
which are device-local, not location-local; `dayStamp` (`1856-1858`) is device
date; `renderSinceLast` uses `Math.round((Date.now() - prev.at)/86400000)`
(`1909`), so 25 h and 47 h both become "1"/"2 days ago" inconsistently and DST/
device-zone changes distort the comparison. The event label is formatted in the
location zone, so the stored minutes and the label can disagree for a remote
location. `renderSaved` assumes every record has `name`/`lat`/`lon` (`1979-1990`);
corrupt storage or a schema change can render "undefined" or call `toFixed` on a
non-number (`1860`). `window.prompt` (`2015`) is blocking and may be unavailable
in embedded contexts. Saved-place removal re-renders the list and loses focus
(F12). The proposed IndexedDB observation store needs quota/eviction/versioning/
import-validation handling; Safari/ITP and private mode can evict data.

**Impact:** The "since last visit" feature can state a wrong interval and a wrong
shift; corrupt storage can break the saved list; observations can be silently
lost.

**Proposed correction:** Store event instants as epoch ms and derive the
location-local date/time with the location IANA zone; compute day differences on
local calendar dates, not `Math.round` on elapsed ms. Validate every stored record
(schema version, finite lat/lon, string name); drop/quarantine invalid entries.
Replace `prompt` with a native `<dialog>`/inline form and manage focus. For
IndexedDB, version the schema, handle quota/blocked/eviction, validate imports,
and document that data is not durable.

**Regression test:** fixed clock/zone cases (25 h, 47 h, DST, remote location);
corrupt localStorage/IndexedDB (wrong types, missing fields, huge values);
export/import round-trip; quota failure; deletion; focus after removal/dialog.

**Remaining uncertainty:** browser eviction policy details; the device-local
storage is definite.

### F15 — Medium — The module split and test strategy are over-scoped and not yet testable without DOM shims

**Where:** `proposed-architecture.md` §2 (44-75), §16 (675-724), §17 (726-744);
`README.md:93-99`; no `package.json` / test runner in the repo.

**Evidence:** The proposal lists 15 modules for a 2,228-line single file and says
the split should "follow demonstrated need", but the phase plan still couples a
location rewrite, scheduler, scoring, UI table, observations and diagnostics.
Only pure modules are testable with the Node runner; `app.js`, `ui.js` and most of
`location.js`/`observations.js` need DOM, `navigator.geolocation`,
IndexedDB and `window` ports. The proposal does not specify dependency injection
(`now`, `fetch`, `geolocation`, `storage`, `clipboard`) or how Node tests avoid
brittle globals. It also does not address that native ES modules do not load from
`file://`, so the README's "upload index.html and open it" and "works at any
subfolder" promises change; the deploy workflow needs the whole `src/` tree (F8).
The test matrix is good in intent but lacks the specific race/timezone/countdown/
abort/cache/deploy invariants in this report. CI is not implemented; there is no
`package.json`, no Playwright config and no baseline artifact.

**Impact:** Phase 1 risks becoming a rewrite with no executable baseline, and
"testable in Node" is not true for the modules that hold the bugs.

**Proposed correction:** Start with four or five pure modules where the bugs are:
`time`, `solar`/`scheduler`, `weather`/cache, `scoring`, plus an `app` composition
root and a thin `ui`; inject ports and keep DOM out of pure modules. Add a
`package.json` with the native test runner and Playwright as dev dependencies;
commit fixtures and a `test:ci` script; add CI gates (unit, integration,
Playwright/axe, html-validate, link check, deploy smoke) before deploy. Explicitly
document that module builds require HTTP(S) and update the deploy/README. Do not
split the UI or add observations until the critical paths have tests.

**Regression test:** Node tests import every pure module under `TZ=UTC` and a
fixed locale; a browser test imports the real `src/app.js` under a Pages-like
subpath; assert no `window`/`document` in pure modules; CI fails on a missing
fixture or a deploy artifact without all files.

**Remaining uncertainty:** the final module count is a judgement call; the
testability and deploy constraints are concrete.

## 4. Challenges to the brief and proposed architecture

1. **"Prioritise browser geolocation over automatic IP geolocation" is incomplete
   and, read literally, not implementable.** Browsers do not allow silent
   geolocation. The implementable order is: explicit selection / confirmed saved
   place → geolocation already granted (Permissions API where available) →
   user-initiated geolocation with an explanation → IP only with consent →
   labelled fallback → manual search. Do not prompt on load; do not use IP as the
   only initialisation path. The current app fails all of these.
2. **"Separate confidence from quality" is right, but the proposed confidence
   inputs are not all measurable.** There is no model run time, no ensemble, and
   `best_match` may change per variable/location. "Spatial/temporal resolution"
   and "model disagreement" cannot be computed from one standard response without
   inventing data. Define a conservative rubric from what is available
   (essential-data completeness, corridor completeness, forecast age/lead,
   location accuracy, known limitations) and mark the rest unknown. Do not call
   the levels probabilities.
3. **"72-hour event list" is feasible, but `forecast_days=4` is not the right
   contract.** Use `past_days=1` + `forecast_days=5` (or explicit UTC
   `start_date`/`end_date`) and test the 23:59/DST/IDL/polar cases. A 4-day
   response starts at local midnight today and leaves no margin at the end of
   day 3; a window starting before midnight is not covered.
4. **"Never present expired arrival guidance" needs an overlap policy.** The
   proposed `selectNextOpportunity` prefers active windows by earliest start; it
   can choose a window that ends in one minute over one that starts now. Define
   "active with the latest end, then soonest start", or expose both "next" and
   "best" explicitly. "Never hide a poor forecast" conflicts with auto-selecting
   a "best in horizon"; keep them separate and never auto-replace the next event.
5. **"No continuous background polling" is fine, but the countdown is a timer,
   not a network poll.** The design must suspend visual updates in hidden tabs,
   recalculate on `visibilitychange`/`pageshow`/clock change, and refresh only on
   explicit/stale/out-of-range triggers. The current `visibilitychange` only
   updates the countdown.
6. **"Static Pages, no build" and the multi-file ES module split are in tension
   with the current deployment.** The workflow copies only `index.html`; the
   README tells users to switch Pages to Actions for CARTO; modules do not load
   from `file://`. Either keep a single file, or update the artifact assembly,
   README, and add a subpath smoke test. Do not claim both without resolving this.
7. **"No production dependencies beyond solar/map" is compatible with the
   current plan only if photo export avoids a ZIP library.** JSON+base64 photos
   double memory and need a size cap; a ZIP needs a dependency or a build step.
   Define the export container, EXIF/orientation/downscale tests, and quota/eviction
   behaviour before promising observations.
8. **"Diagnostics reproduce the inputs/algorithm version" is not satisfied by the
   proposed schema.** It lacks the exact request URL, response hash,
   `utc_offset_seconds`, selected timezone, `modelSelection`, code commit/build
   version, cache age, and missing-field markers. It also needs to distinguish
   `null` from `0` and "model run time unknown". Add these; otherwise "reproduce"
   is unverifiable. Clipboard/download also needs a secure-context/permission
   fallback.
9. **"WCAG 2.2 AA with recorded evidence" is not a measurable acceptance
   criterion as written.** Specify the states to scan, the keyboard/focus flows,
   the reflow matrix, forced-colours and light/dark, at least one screen-reader
   script, and known exceptions. The current "0 axe violations" in one state is
   not evidence of AA; the search-results state already has a serious `list`
   violation.
10. **The review gate is not cross-family.** Two independent instances of the
    same model family do not meet the requester's "preferably different model
    family" preference. Record the limitation and seek a cross-family review
    before implementation is accepted; do not represent this as independent
    scientific validation.
11. **Some lead claims need correction.** `nextEvent` (`1478-1489`) steps by
    absolute `+86400000`, not a "device-relative" date; the device-local logic is
    in `recordVisit`/`dayStamp`/`eventMin`. The skip link leaving focus on `BODY`
    is a best-practice gap (Chrome still sets the sequential-focus starting
    point), not a proven WCAG failure without AT evidence. The `aria-label` on
    `<ul>` was not flagged by axe and is permitted by ARIA; the html-validate
    claim is unconfirmed. The "no XSS path" conclusion holds for API content, but
    not for the deploy-time secret injection, which can break or inject into the
    inline script.

## 5. Test plan

### 5.1 Harness and determinism

- Native Node test runner for pure modules; Playwright for browser tests. Add
  `package.json` with `test`, `test:unit`, `test:integration`, `test:browser`,
  `test:ci`; pin Playwright.
- Run unit tests with `TZ=UTC` and a fixed locale; inject `now`, `fetch`,
  `geolocation`, `storage`, `clipboard`, `document` ports. No live APIs in unit or
  integration tests.
- Browser contexts: fixed `timezoneId` and locale; `page.clock` for countdown/
  request timing; route interceptors for every API; one real-Pages smoke test.
- Fixtures are labelled `synthetic` or `observed`; the Bangkok JSON is
  observation-only and must never be loaded as a scoring fixture or used to
  hard-code a penalty.

### 5.2 Unit fixtures and invariants

**Fixtures:**
- `weather/open-meteo-local-dst.json`: local ISO strings + one
  `utc_offset_seconds` across a spring-forward and fall-back; assert the app
  selects by epoch, not by subtracting one offset.
- `weather/open-meteo-unixtime.json`: epoch seconds; assert no double offset.
- `weather/open-meteo-null-and-range.json`: all-null, null per variable, empty
  arrays, `NaN`, `Infinity`, strings, −1, 101, missing `hourly.time`.
- `weather/open-meteo-total-overcast.json`: total 100, mid 34, high 100, low 1,
  horizon 6 — the live 98/100 counterexample; assert the post-fix model does not
  claim "partial" or fabricate a favourable result.
- `solar/suncalc-golden.json`: known times for Bangkok, Toronto (DST dates),
  Tromsø (polar day/night), Kiritimati (IDL), Kathmandu (+05:45), Adelaide
  (+10:30/+09:30); include `Invalid Date` cases.
- `location/permissions.json`: granted/denied/prompt/unsupported, approximate
  accuracy, null accuracy, zero/±90/±180/NaN/Infinity.
- `observations/bangkok-observation.json`: schema/validation only.

**Invariants:**
- No render without `context.selectionEpoch === currentEpoch` and
  `context.requestId === currentWeatherRequestId`.
- Missing essential input ⇒ `qualityScore === null` / "insufficient"; a missing
  factor can never increase the score; total overcast cannot be described as
  "partial" without measured layer evidence.
- Identical inputs + algorithm version ⇒ identical output; increasing obstruction
  cannot improve visibility, all else equal.
- Event epochs are the source of truth; formatting never changes the instant; one
  event has one explicit IANA zone.
- `viewingStart <= recommendedArrival <= estimatedPeakStart <= estimatedPeakEnd
  <= viewingEnd`; no expired/negative guidance; no `00:00` inside an active
  window.
- One active request per domain; aborted/stale requests write no state, cache or
  visit record.
- Request counts: at most one main + one AQ per location/configuration; no
  duplicate main/AQ on mode change; cache hit does not fetch.
- Every dynamic state has a name/role/status; focus never falls to `<body>` after
  an explicit action; live regions announce at most one message per transition.

### 5.3 Integration (mocked fetch)

- Race matrix: A slow/B fast; A resolves after B; B fails after A; abort A on B;
  late IP after manual; late GPS after search; two searches out of order; rapid
  mode toggles; abort during `Promise.all` with corridor pending; A success → B
  fail → A success again (no stale restoration).
- Failure matrix: 500, 429, timeout, network error, malformed JSON, missing
  `hourly.time`, empty arrays, partial corridor, AQ failure, all-null.
- Cache: hit/miss/expiry, key changes on coordinates/model/variables/time range,
  abort does not populate, stale cache is labelled.
- Request/byte/timer budget assertions.

### 5.4 Browser (Playwright)

- **Accessibility:** axe on default, loading, error, search-results, 72 h,
  diagnostics, observations, light, dark, forced-colours; assert zero violations
  (documented incomplete colour-contrast checks are not violations) and that the
  search-results state has no `list`/`aria-allowed-role` violation.
- **Keyboard/focus:** skip link; search submit/results; saved-place removal;
  dialog open/close; map toggle; table navigation; assert focus goes to a logical
  heading/control, never `<body>`, and the skip target is focusable.
- **Live regions:** MutationObserver count over a simulated 10 minutes; at most
  one announcement per phase/transition, never per second; no "0 minutes".
- **Reflow/text:** 320/100, 640/200, 1280/200, and 320/200% text; record
  horizontal scroll and any exception; no loss of function.
- **Countdown/lifecycle:** fake clock at all boundaries; hidden/resume; clock
  forward/back; rollover; expired → no actionable guidance.
- **Map failure:** abort Leaflet; assert container hidden, `aria-expanded=false`,
  toggle label reset, no interval growth, accessible error.
- **Deployment smoke:** build `_site`, serve under `/sunclipse/`, assert all
  modules 200 and the app renders on the deployed URL; secret fuzz cases.

### 5.5 Manual and CI

- One real screen reader (NVDA or VoiceOver) script covering the location chooser,
  score, timeline, countdown transitions, search results, saved places and map
  failure; record what was and was not tested.
- Forced-colours and 200% zoom visual check; keyboard-only end-to-end.
- CI: html-validate, unit, integration, browser/axe, link check, artifact check,
  deploy smoke; fail the deploy on any failure. Record browser/OS/AT versions.

## 6. Remaining uncertainties and references

### Uncertainties

- The original Bangkok Open-Meteo/CAMS responses and exact observer coordinates
  are unavailable. The post-hoc same-day context (retrieved ~06:40 local,
  approximate coordinates) and my separate live check are supporting context, not
  proof of the original inputs or of a general model failure. No scientific
  validation is claimed.
- My live check ran in a shared browser whose clock was ~19 minutes behind the
  HTTP `Date` header; exact countdown values are illustrative. The stale-result,
  axe, focus and reflow findings are structural.
- I could not inspect the uploaded Pages artifact directly (unauthenticated API
  returns 404); the live bytes plus the `gh api` `build_type: legacy` and the
  workflow timing are the deployment evidence.
- Open-Meteo model availability per variable/region (especially `visibility`) was
  verified for one Bangkok sample only; verify for the chosen explicit model.
- Exact ipapi.co limits/terms were not verified; a 429 was observed. CAMS/GeoNames
  attribution obligations are legal interpretations, not code.
- The 320 px/200% text overflow may or may not be a WCAG 1.4.4 failure; it needs
  a manual/AT judgement. The 320 px/400% reflow case passes.
- No cross-browser (Safari/Firefox) or real-AT testing was performed; the review
  is Chromium-based for browser checks.
- The proposed modules do not exist, so no implementation test was possible.

### References

- Open-Meteo Weather Forecast API docs (timezone, `timeformat`, `utc_offset_seconds`,
  `past_days`, `forecast_days`, multiple coordinates, variables):
  <https://open-meteo.com/en/docs>
- Open-Meteo terms/limits (10,000/day, 5,000/hour, 600/minute; non-commercial;
  CC-BY 4.0): <https://open-meteo.com/en/terms>
- Open-Meteo Air Quality API (AOD; CAMS 11 km/45 km; default 5 days/up to 7;
  CAMS ENSEMBLE attribution): <https://open-meteo.com/en/docs/air-quality-api>
- Open-Meteo Geocoding API (GeoNames attribution; `timezone` field; `count`):
  <https://open-meteo.com/en/docs/geocoding-api>
- SunCalc source and docs (apparent horizon −0.833°; `Invalid Date` for polar
  events; azimuth from south):
  <https://github.com/mourner/suncalc> and
  <https://cdn.jsdelivr.net/npm/suncalc@1.9.0/suncalc.js>
- MDN Geolocation API: <https://developer.mozilla.org/en-US/docs/Web/API/Geolocation_API>
- MDN Permissions API: <https://developer.mozilla.org/en-US/docs/Web/API/Permissions_API>
- MDN AbortController: <https://developer.mozilla.org/en-US/docs/Web/API/AbortController>
- MDN `AbortSignal.timeout`: <https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static>
- MDN `Intl.DateTimeFormat` /
  `resolvedOptions().timeZone`:
  <https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat>
- MDN Page Visibility API: <https://developer.mozilla.org/en-US/docs/Web/API/Page_Visibility_API>
- MDN IndexedDB: <https://developer.mozilla.org/en-US/docs/Web/API/IndexedDB_API>
- MDN Clipboard API: <https://developer.mozilla.org/en-US/docs/Web/API/Clipboard_API>
- WCAG 2.2 (1.4.4, 1.4.10, 1.4.11, 2.4.1, 2.4.3, 2.4.7, 3.2.2, 4.1.3):
  <https://www.w3.org/TR/WCAG22/>
- WAI-ARIA Authoring Practices: <https://www.w3.org/WAI/ARIA/apg/>
- ARIA in HTML (`li` allowed roles): <https://www.w3.org/TR/html-aria/>
- axe-core `list` rule: <https://dequeuniversity.com/rules/axe/4.10/list>
- Playwright clock: <https://playwright.dev/docs/clock>
- Node test runner: <https://nodejs.org/api/test.html>
- GitHub Pages docs: <https://docs.github.com/en/pages>
- GitHub Actions security hardening (pin actions to SHA):
  <https://docs.github.com/en/actions/security-for-github-actions/security-guides/security-hardening-for-github-actions>
- MDN `forced-colors`: <https://developer.mozilla.org/en-US/docs/Web/CSS/@media/forced-colors>
- W3C Understanding Reflow: <https://www.w3.org/WAI/WCAG22/Understanding/reflow.html>

## 7. Independence statement

I am **DeepSeek-V4.1-Flash**, an independent reviewer instance but the **same
model family** as the lead reviewer. I did not read Reviewer B's report, did not
use it, and had no access to it. I have no conflict of interest in the project. I
read the reviewed commit, the review documents, the fixture, the source, the
workflow and the live app; I did not modify application code. This review is
therefore independent in process but **not cross-family**; the requester's
"preferably different model family" preference is not met, and that limitation
should be recorded with the Phase 0 gate. Nothing here is a claim of scientific
validation.

## 8. Top 5 before implementation

1. **Make deployment deterministic and complete.** Fix the artifact to include
   every runtime file, choose one Pages source (legacy vs Actions), encode/validate
   the CARTO secret, pin actions, and add a deployed-URL smoke test. The proposed
   `src/` split cannot ship under the current workflow.
2. **Replace the async pattern before adding features.** Per-domain request ids
   plus a selection epoch, one controller per operation, explicit timeouts, no
   AbortError swallowing, immutable request context, clear/mark stale at request
   start, and a guard before every render/cache/visit write. Write the race matrix
   first.
3. **Write the missing-data and time contracts as tests.** Essential vs optional
   inputs; null/NaN/range validation; total cloud as primary; `unixtime`/epoch
   handling without double offset; IANA validation; no silent device-time
   fallback. A missing or overcast sky must never become a favourable claim.
4. **Rebuild the schedule and countdown from solar data.** Both events, 72 h with
   correct `forecast_days`/`past_days`, DST/IDL/polar, rollover, adaptive timer,
   no `00:00`/"0 minutes", phase-only announcements, hidden-tab suspension.
5. **Cut scope and make the gates measurable.** Five pure modules (time, solar/
   scheduler, weather/cache, scoring, app/ui) with injected ports; Node +
   Playwright/axe CI; explicit state/focus/reflow/forced-colours evidence;
   privacy consent and CAMS/GeoNames/Open-Meteo attribution; diagnostics with
   request URL/hash/offset/model selection. Do not start Phase 1 until the
   acceptance criteria are testable and the cross-family review limitation is
   addressed or explicitly accepted.
