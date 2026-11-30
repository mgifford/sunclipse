# Proposed architecture — Sunclipse reliability and planning overhaul

**Status:** Rev 2 after Reviewer A/B/C/D feedback. Not approved, not implemented,
and not scientifically validated.
**Baseline:** commit `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f`.
**Related documents:** `current-implementation.md`, `independent-review.md`,
`tests/fixtures/observations/2026-11-30-bangkok/`.

This proposal keeps the static GitHub Pages deployment, the no-build constraint,
the Fuller vocabulary and the existing accessibility strengths. It replaces the
parts of the current implementation that can produce unreliable or misleading
planning guidance. It deliberately does **not** claim that the proposed scoring
model is scientifically correct; Reviewer B is asked to challenge it.

## 1. Constraints and non-goals

Must preserve:

- Static hosting on GitHub Pages, no mandatory server, database or authentication.
- One page, no framework, no production build unless a demonstrated need appears.
- Native ES modules, no production dependencies beyond the existing solar/map
  libraries.
- Minimal API use; no continuous background polling.
- Accessible by default; WCAG 2.2 AA target with recorded evidence.
- Privacy-conscious defaults.
- Fuller’s “sunsight” and “sunclipse” alongside “sunrise” and “sunset”.

Explicit non-goals for the first implementation pass:

- A calibrated probability model. No probabilities until empirical calibration
  exists.
- A claim of scientific validation based on software tests.
- A complete visual redesign in the same change as scoring changes.
- A commercial weather provider or a server-side proxy.
- A mandatory account, telemetry or analytics.
- A separate weather request per candidate algorithm.

## 2. Target structure

The exact module split should follow demonstrated need. The following is the
proposed starting point:

```text
index.html                 shell, landmarks, templates, module entry
package.json               scripts + Playwright dev dependency (no production build)
src/
  app.js                   composition root and application state machine
  config.js                constants, thresholds, cache policy, algorithm registry
  time.js                  device context, epoch helpers, timezone validation/format
  location.js              permission/geolocation/IP/search/confirmation
  solar.js                 SunCalc wrapper, solar altitude/bearing helpers
  scheduler.js             event generation, viewing windows, next-opportunity
  countdown.js             remainingTime, viewing state machine, adaptive timer
  weather.js               Open-Meteo requests, cache, abort, parsing, provenance
  atmosphere.js            derived cloud/visibility/illumination inputs
  scoring.js               versioned v1 + experimental v2, pure functions
  evidence-quality.js      evidence-quality rubric and language mapping (not probability)
  diagnostics.js           schema, JSON/Markdown export, privacy rounding
  observations.js          IndexedDB observation records and import/export
  storage.js               localStorage settings/places, schema migrations
  ui.js                    DOM rendering, announcements, focus management
tests/
  unit/                    Node test runner, pure modules, fixtures
  integration/             mocked fetch, race/error/cache tests
  browser/                 Playwright keyboard/a11y/visual/reflow tests
  fixtures/
    weather/               synthetic Open-Meteo/AQ responses
    observations/
      2026-11-30-bangkok/  first validation case
docs/
  methodology.md
  limitations.md
  privacy.md
  validation.md
  reviews/
```

`index.html` loads only `src/app.js` with `<script type="module">`. SunCalc remains
a pinned vendor script or a locally vendored copy; Leaflet remains lazy-loaded.
No bundler. If module loading on the target browsers or GitHub Pages subpath
handling causes a concrete problem, that is a reason to revisit the split, not to
introduce a framework.

**Do not create all modules at once.** Reviewer A’s scope correction is accepted:
Phase 1 should implement only five pure/testable units (`time`, `solar`/
`scheduler`, `weather`/cache, `scoring`, and the `app`/`ui` composition root)
with injected ports. Add location, observations, diagnostics and the rest only
when their tests exist and a demonstrated need remains. The tree is a target
shape, not a work package list.

## 3. Core data model

All times are absolute UTC epoch milliseconds. All displayed times are derived
with `Intl.DateTimeFormat` and an explicit IANA timezone. No `getHours()` or
`getDate()` is used for event logic.

```js
// Created once at startup; requires no permission.
const deviceContext = Object.freeze({
  startedAt: Date.now(),        // snapshot, not a live "now"
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  utcOffsetMinutesAtStart: -new Date().getTimezoneOffset(),
  locale: navigator.language
});

// Read the clock through a port; do not use a frozen `now` for later logic.
const now = () => Date.now();

// Explicit, confirmed, approximate or fallback.
const locationRecord = Object.freeze({
  id: "stable-user-or-derived-id",
  label: "Bangkok, Thailand",
  latitude: 13.7563,
  longitude: 100.5018,
  accuracyMeters: 120,          // null when unknown
  source: "browser-geolocation", // explicit | browser-geolocation | ip
                                 // saved-confirmed | manual-search
  confirmed: true,
  timezone: "Asia/Bangkok",      // null until verified
  timezoneSource: "provider",    // provider | device | user
  acquiredAt: 0,
  isRemoteSelection: false,
  sunriseHorizonDegrees: null,   // east-facing obstruction
  sunsetHorizonDegrees: null     // west-facing obstruction
});

const event = Object.freeze({
  id: "2026-11-30-sunrise-asia-bangkok",
  type: "sunrise",              // sunrise | sunset
  apparentHorizonTime: 0,       // SunCalc apparent horizon event, UTC ms
  astronomicalTwilightTime: 0,  // -18 degrees, if available
  recommendedArrival: 0,
  viewingStart: 0,
  estimatedPeakStart: 0,
  estimatedPeakEnd: 0,
  viewingEnd: 0,
  localVisibilityTime: 0,       // sun crosses the user's east/west horizon angle
  horizonAngleUsed: null,
  sunAltitudeAtEvent: null,
  bearingDegrees: 112,
  timezone: "Asia/Bangkok",
  windowMethod: "solar-altitude-earth-shadow-v1",
  directSunVisible: true
});

const prediction = Object.freeze({
  eventId: "...",
  algorithmVersion: "v2-experimental",
  qualityScore: null,           // null when insufficient data
  illuminationPotential: null,
  colourPotential: null,
  observerVisibility: null,
  dataStatus: "sufficient",     // sufficient | provisional | insufficient
  evidenceQuality: "lower",     // higher | moderate | lower (not a probability)
  evidenceReasons: [],
  limitations: [],
  evidence: [],
  inputs: {},
  factors: {},
  penalties: {},
  diagnosticsId: "..."
});
```

State should be a small, explicit store, not a loose global. At minimum:
`deviceContext`, `location`, `events`, `activeEventId`, `prediction`, `request`,
`ui`. Async work receives an immutable snapshot; it must not read mutable globals
after an `await`.

## 4. Location architecture

### 4.1 Priority order

The startup flow must not call IP geolocation first. Proposed order:

1. **Explicit selection** from this session or a user-confirmed saved place.
2. **Browser geolocation when permission is already granted** (Permissions API
   where available; graceful fallback when unavailable).
3. **Browser geolocation requested with user consent** via an explicit control.
4. **IP-derived approximate location when permitted**, clearly labelled and
   subject to confirmation.
5. **Previously confirmed location**, clearly labelled as a fallback, never
   silently treated as “current”.
6. **Manual place search**, always available.

No arbitrary default city. No coordinate inference from timezone. If nothing is
reliable, show a location chooser; do not guess.

### 4.2 Device context and mismatch detection

Capture `deviceContext` immediately. Compare the device IANA timezone with the
selected location timezone:

- Automatic IP result in a different timezone than the device: show a confirmation
  prompt (“This looks like Montréal, Canada, but your device is in Asia/Bangkok.
  Is this your viewing location?”).
- User explicitly searched a remote location: do not warn. Mark
  `isRemoteSelection: true`.
- No timezone from the provider: say so; do not silently format in device time.

### 4.3 Browser geolocation

Start with network-assisted positioning, not high accuracy:

```js
navigator.geolocation.getCurrentPosition(onSuccess, onError, {
  enableHighAccuracy: false,
  timeout: 8000,
  maximumAge: 300000
});
```

If accuracy is insufficient for the current use, or the user explicitly asks for a
precise fix, request high accuracy in a separate, clearly explained step. Handle:

- granted, denied, prompt, unsupported;
- insecure context;
- timeout;
- position unavailable;
- approximate Android permission;
- desktop without GPS;
- VPN/roaming (the best you can do is a mismatch warning; do not pretend to detect
  a VPN);
- zero latitude/longitude;
- non-finite or out-of-range coordinates.

Use `Number.isFinite` and explicit range checks, never truthiness. `0` is valid.
The record always carries `accuracyMeters` and `source`; the UI never says “exact
GPS” for a network fix.

### 4.4 Location presentation

Compact summary:

```text
Bangkok, Thailand
Location: Browser geolocation
Estimated accuracy: 120 m
Local timezone: Asia/Bangkok
Change location
```

After confirmation, collapse the management controls to a summary plus “Change
location”. Distinguish:

- **Current location** (device/confirmed).
- **Selected viewing location** (may be remote).
- **Saved locations** (user-curated, not automatically current).

Deduplicate redundant place names (`Bangkok, Bangkok, Thailand` → `Bangkok,
Thailand`) without discarding useful region/country context.

## 5. Asynchronous state and race prevention

Every asynchronous operation gets an identity and a cancellation path. One
controller per operation; an automatic IP lookup is cancelled by any explicit
selection.

Do **not** use one module-level `sequence` for every operation. A search
keystroke must not invalidate a weather render, and a weather request must not be
able to overwrite a newer location. Use per-domain request ids plus one selection
epoch shared by location-dependent work.

```js
let weatherRequestId = 0;
let weatherController = null;
let selectionEpoch = 0;

function isCurrentWeather(epoch, requestId, controller) {
  return !controller.signal.aborted &&
    epoch === selectionEpoch &&
    requestId === weatherRequestId;
}

export async function runPrediction(context) {
  weatherController?.abort();

  const controller = new AbortController();
  const requestId = ++weatherRequestId;
  const epoch = selectionEpoch;
  weatherController = controller;

  // Clear or visibly mark the old result before awaiting anything.
  markPredictionStale(context);

  const snapshot = Object.freeze({
    ...context,
    requestId,
    selectionEpoch: epoch,
    algorithmVersion: context.algorithmVersion
  });

  try {
    const weather = await fetchWeatherWithTimeout(
      snapshot,
      controller.signal
    );
    if (!isCurrentWeather(epoch, requestId, controller)) return;

    const prediction = calculatePrediction(snapshot, weather);
    if (!isCurrentWeather(epoch, requestId, controller)) return;

    renderPrediction(prediction, snapshot);
  } catch (error) {
    if (isAbortError(error) || !isCurrentWeather(epoch, requestId, controller)) {
      return;
    }
    renderWeatherError(error, snapshot);
  } finally {
    if (weatherController === controller) weatherController = null;
  }
}
```

`bumpSelectionEpoch()` runs on every deliberate location, event-type, mode or
terrain/horizon change that affects the schedule or corridor; it aborts the
current weather controller, aborts any in-flight IP/GPS lookup, and clears the old
result. IP, GPS and search each have their own ids and controllers;
a late IP/GPS/search callback is ignored if its id/epoch is stale. `fetchJsonSafe`
must rethrow `AbortError` (or check `signal.aborted`) rather than converting it to
`null`; otherwise `Promise.all` can resolve a stale request. Use
`AbortSignal.timeout` or a timer that aborts, distinguish timeout from user abort,
and never treat an aborted request as a successful empty response.

Requirements:

- A delayed IP response must never overwrite a manual selection.
- A delayed geolocation response must never overwrite a newer deliberate selection.
- A failed newer request must not restore an older successful result as if it were
  current; the UI enters `error`/`stale` for the failed location.
- The request context includes location id, coordinates, timezone, event id/type,
  event timestamps, viewing window, bearing, model configuration, algorithm
  version and selection epoch.
- On location change, abort in-flight requests and clear the old result state
  before starting the new one; do not leave actionable old times.
- Cache and visit-history writes are guarded by the same epoch/id; an aborted or
  stale request writes nothing.
- Render exactly once, for the current epoch, and never from a swallowed abort.

## 6. Solar event scheduler

### 6.1 Event generation

Use SunCalc as the solar source but generate a horizon of events, not one
`nextEvent()`:

- Both sunrise and sunset.
- At least 72 hours, with a margin for date boundaries and polar cases (e.g.
  now − 1 day through now + 4 days).
- Step through candidate solar days (day-by-day, or in 12-hour steps for margin),
  call SunCalc for each candidate instant, keep only finite events, and
  deduplicate by type + event timestamp (rounded to a small tolerance). Do not
  assume `+24h` is one local calendar day. Reviewer C’s explicit algorithm is
  accepted as the starting implementation.
- For each event compute:
  - apparent horizon timestamp (−0.833°);
  - astronomical twilight timestamp (−18°), if available;
  - bearing;
  - solar altitude curve during the viewing window;
  - user-horizon crossing (direct sun visibility);
  - viewing start/end and estimated peak window;
  - timezone and local date.

Guard every SunCalc return with `Number.isFinite(time)`. Polar day/night: return an
explicit “no event of this type” record with a reason; do not invent an event. Do
not silently drop a row. Date-line cases: rely on absolute timestamps and the
location timezone, not the device date.

### 6.2 Viewing windows

Fixed minute offsets are replaced by solar-altitude and Earth’s-shadow geometry.
A single −6°/+6° “colour window” is **not** adopted: −6° is civil twilight (sky
brightness), +6° is golden hour (direct sun), and cloud illumination is governed by
the Earth’s shadow at the cloud height (about −2.9° to −3.5° for 8–12 km high
cloud; −1.8° to −2.9° for 3–8 km mid cloud, using
`acos(R/(R+h))`). Proposed phases:

- direct sun visible (horizon crossing to golden hour);
- illuminated high-cloud window (0° to about −3.5°, height-dependent);
- illuminated mid-cloud window (0° to about −2.9°, height-dependent);
- twilight/afterglow (to −6°);
- astronomical twilight (to −18°).

Cloud height is unknown; the window is a range with an explicit height assumption,
not a point. The event object keeps `apparentHorizonTime` and
`astronomicalTwilightTime` distinct from `recommendedArrival`/`viewing*` and from
`localVisibilityTime`. Peak colour is an estimate from solar geometry plus cloud
layers, not a claim of observed colour. The UI labels it “estimated” and shows the
uncertainty. Do not claim that a −6° sun illuminates ordinary high cloud; only
clouds above roughly 35 km (or noctilucent clouds near 80 km) remain sunlit at −6°; 25 km corresponds to about −5°.

### 6.3 Next opportunity selection

Maintain separate concepts:

- next chronological viewing opportunity (active window first, then soonest);
- next astronomical event;
- next event of a manually selected type;
- highest predicted quality in the horizon.

Never replace a poor next event with a later good one. Never hide a poor forecast.
An expired window must roll to the next opportunity automatically, with a brief
transition announcement and no focus move.

```js
export function selectNextOpportunity(events, now = Date.now()) {
  return events
    .filter(e =>
      Number.isFinite(e.viewingStart) &&
      Number.isFinite(e.viewingEnd) &&
      e.viewingEnd > now
    )
    .sort((a, b) => {
      const aActive = a.viewingStart <= now;
      const bActive = b.viewingStart <= now;
      if (aActive !== bActive) return aActive ? -1 : 1;
      // Two active windows: prefer the one that lasts longer.
      return aActive
        ? b.viewingEnd - a.viewingEnd
        : a.viewingStart - b.viewingStart;
    })[0] ?? null;
}
```

This proposed selector needs a defined overlap policy. Prefer the active window
with the **latest end**, then the soonest upcoming start; if two windows overlap,
show both rather than hiding one. Reject non-finite `viewingStart`/`viewingEnd`,
validate the ordering invariants, and return `unavailable` rather than a
half-built event. SunCalc returns `Invalid Date` for polar day/night: emit an
explicit “no event of this type” record with a reason; do not silently drop the
row or invent a time.

## 7. Countdown and viewing state

The countdown must exist before weather data and must not depend on it. It is
driven by the scheduler and `Date.now()`.

```js
export function getViewingState(event, now = Date.now()) {
  if (!event) return "unavailable";
  // Validate finite timestamps and the required ordering before use.
  if (!isValidEvent(event)) return "unavailable";
  if (now >= event.viewingEnd) return "expired";
  if (now < event.recommendedArrival) return "upcoming";
  if (now < event.estimatedPeakStart) return "go-now";
  if (now < event.estimatedPeakEnd) return "peak-window";
  return "remaining-twilight";
}
```

Presentation:

| State | Guidance |
| --- | --- |
| upcoming | “Recommended arrival in 25 minutes” |
| go-now | “Go now. Estimated peak begins in 12 minutes” |
| peak-window | “Estimated peak viewing window underway” |
| remaining-twilight | “Estimated peak has passed. Some colour may remain” |
| expired | Advance automatically; do not show expired guidance |
| unavailable | Explain that no event exists in the horizon |

No negative countdown, no “35 minutes ago”, no “00:00” inside an active window,
and no expired primary recommendation. Enforce
`viewingStart <= recommendedArrival <= estimatedPeakStart <= estimatedPeakEnd <=
viewingEnd` before rendering; if the data violate it, show “event data
inconsistent” rather than guessing.

### Adaptive timer

- > 1 hour: update once per minute.
- ≤ 1 hour: update when the displayed minute changes.
- final minute: optional seconds, only if the user is looking.
- hidden tab: suspend visual updates.
- visible again: recalculate immediately.
- device clock change, location change, timezone change, terrain change, event
  rollover: cancel and recalculate.
- no network request from the timer.

The visual timer may tick; the live region announces only meaningful phase
transitions (e.g. “Peak window started”, “This window has passed; next opportunity
is this evening”). The countdown is not a per-second live region.

## 8. Weather retrieval and caching

### 8.1 Request shape

Prefer absolute timestamps. Verify the Open-Meteo contract before coding; the
proposal is to request `timeformat=unixtime` (or explicitly normalise the returned
local strings) and keep all internal values as epoch milliseconds.

Main request (one per location/model configuration, cached):

- `past_days=1&forecast_days=5` (or explicit UTC `start_date`/`end_date`) to cover the 72-hour horizon plus the viewing window and date-boundary margin. Do not assume `forecast_days=4` is 72 h from an arbitrary start.
- timezone: GMT/UTC for machine data; display timezone comes from the location
  record, not the weather response.
- hourly variables: `cloud_cover`, `cloud_cover_low`, `cloud_cover_mid`,
  `cloud_cover_high`, `precipitation`, `weather_code`, `visibility`,
  `relative_humidity_2m`, `direct_radiation`, `diffuse_radiation`.
- model: explicit only if a documented model is selected; otherwise record
  `modelSelection: "best_match"`, `model: null` and `modelRunAt: null`. `best_match`
  is a selection, not a model, and can vary by variable/location. Do **not**
  invent a model run time.

**Contract checks performed during the review (2026-11-30):**

- `timeformat=unixtime` returns seconds since 1970 UTC; the current ISO response
  warns that DST changes inside the range are ignored. With `unixtime`, hourly
  epochs are already UTC: **do not subtract `utc_offset_seconds` again**. Daily
  values may need the offset to reproduce local dates; verify before using daily
  rows.
- `forecast_days=4` returned 96 hourly rows for Bangkok; that is four local calendar days, not “72 h from now plus margin”. `past_days=1&forecast_days=5` returned 144 hourly rows (2026-11-28T00:00Z through 2026-12-03T23:00Z), giving the required margin. The design uses that (or explicit start/end dates) and tests the worst-case 23:59 start.
- Multiple coordinates returned a JSON array of per-location objects, snapped to
  the model grid (for example 13.743409, 100.495865); batching is technically
  possible, but the provider may still count it as multiple API calls.
- The forecast response exposed `latitude`, `longitude`, `elevation`,
  `generationtime_ms`, `hourly`, `hourly_units`, `timezone`,
  `timezone_abbreviation` and `utc_offset_seconds`, but **no model identifier or
  model run time**. Diagnostics must use `null` for unavailable model metadata.
- The free tier documents 600 calls/minute and 10,000 calls/day; requests over 10
  variables or 2 weeks may count as multiple calls. A cache is still required,
  but the request budget should be measured rather than assumed.
- The pricing page lists the Ensemble API as unavailable on the free tier
  (Professional or higher), but a direct test on 2026-11-30 returned HTTP 200 with
  50 `ecmwf_ifs025` members and a mean for Bangkok, about 11 KB for two days. The
  pricing table may be stale or may describe commercial entitlements. Treat the
  ensemble as an **optional, cached evidence-quality signal**, not a hard
  dependency; verify the current terms and do not assume an SLA. A 0.25° ensemble
  spread is indicative, not a calibrated probability.

Air quality request: `aerosol_optical_depth`, same time base, cached.

Corridor requests: candidate distances 10/25/50/100/150/250 km, but do not request
all of them blindly. Start with a bounded set justified by model resolution and
the viewing geometry. Use Open-Meteo multi-location support if it is verified and
materially reduces HTTP overhead; otherwise keep a small, documented set. Do not
claim that batching reduces the provider’s computational cost. Cache corridor
samples by location, model configuration and bearing bucket, and reuse them when
the sunrise and sunset bearings are materially the same. Fetch new corridor
points only when the event bearing or the cached time range requires it.

### 8.2 Cache

A documented cache keyed by provider + rounded coordinates + model + variables +
time range + bearing bucket/horizon state, with a TTL and an explicit “data age”
display. A terrain/horizon change that alters the corridor or schedule must not
reuse an incompatible corridor cache entry. Refresh on:

- user request;
- location change;
- stale cache;
- selected event outside the cached range.

Reuse the cached forecast for both sunrise and sunset and for the 72-hour list.
Do not fetch a separate full dataset for each event. Do not fetch duplicates to
compare algorithms; compare offline from the same captured inputs.

### 8.3 Sampling and uncertainty

Select samples across the full viewing window, not only the hour nearest the
astronomical event. Interpolation between hourly values is an estimate and must be
labelled; do not present it as an independent observation. Record the selected
timestamps and values in diagnostics. Surface forecast lead time, resolution and
missing data in evidence quality.

## 9. Atmospheric derivation and scoring

### 9.1 Separate assessments

```js
{
  dataStatus: "sufficient",     // sufficient | provisional | insufficient
  illuminationPotential: null,  // 0..1 or null
  colourPotential: null,        // 0..1 or null
  observerVisibility: null,     // 0..1 or null; can cap the composite
  evidenceQuality: "lower",     // higher | moderate | lower; separate from quality
  evidenceReasons: [],
  qualityBand: null,            // ordinal/provisional, not a 0-100 claim
  qualityScore: null,           // internal comparison only; not a headline
  limitations: [],
  evidence: []
}
```

Quality and evidence quality are separate. A poor forecast can have higher
evidence quality; an excellent forecast can have lower evidence quality. No
numeric probability without calibration. “Insufficient data” is a data state, not
a confidence level.

### 9.2 Cloud and visibility

- Use reported `cloud_cover` as the primary total coverage value. It is the
  model’s total area fraction, not the mean of the layers.
- Do not add or average low + mid + high percentages. Present the three layers as
  a vertical profile with Open-Meteo’s definitions (low ≤3 km including fog, mid
  3–8 km, high ≥8 km).
- If an approximate combined coverage is needed for sensitivity analysis, use an
  independent-layer union only as an explicit assumption:
  `100 * (1 - Π(1 - layer/100))`, with a warning. Cloud layers are correlated;
  the result is not observed total coverage and must not enter the headline score.
- Low cloud, precipitation, fog/weather code, visibility and mid cloud can obstruct
  the observer. A low ceiling can prevent seeing illuminated high cloud. The
  observer-visibility component can cap the composite; do not let a distant clear
  corridor override a blocked local sky.
- 100% total cloud is not automatically disqualifying: a complete high layer can
  be lit from below. It is also not automatically excellent; optical thickness is
  unknown. Treat overcast as a distinct state with height/opacity uncertainty.
- AOD is a coarse, column-integrated haze indicator at 550 nm (CAMS ~11 km Europe /
  ~45 km global), not a colour predictor. It does not identify aerosol type, size,
  absorption or vertical distribution. Demote it to a minor qualifier/diagnostic;
  remove the “sweet spot” and “enhancing the colour” claims. Do not let AOD
  compensate for obstruction.

### 9.3 Candidate quality models

The existing additive model is v1 and must remain available for offline
comparison. Candidate v2 assessments:

1. **Additive with explicit caps and an obstruction penalty** — recommended
   starting point because it is transparent and closest to v1.
2. **Obstruction-limited / soft cap** — visibility sets a ceiling or a soft
   maximum; illumination/colour cannot exceed it, but a hard zero is avoided
   because buildings can block the sun disc without blocking the illuminated sky.
3. **Weighted geometric** with documented exponents — possible, but arbitrary
   unless justified.
4. **Multiplicative** `illumination × colour × visibility` — **not recommended as
   the default**. The factors are correlated and not independent; the product
   double-counts cloud information, mixes quality with uncertainty, and collapses
   on one uncertain factor. Use it only as a sensitivity comparison, if at all.

All return `null` if required inputs are invalid. All are pure functions of the
same captured inputs. The algorithm version is embedded in every prediction and
diagnostic. Compare candidates offline against the same cached inputs and ordinal
observations. Do not choose a model because it lowers one city’s score.

### 9.4 Missing data policy

Classify inputs:

- **Essential:** total cloud and the layer information required for the claim;
  event geometry; location; valid time.
- **Important but optional:** humidity, visibility, aerosol; can qualify but not
  fabricate.
- **Supplementary:** radiation, weather code, model comparison.

If essential inputs are absent, set `dataStatus: "insufficient"` and do not emit a
quality score. Do not redistribute an essential factor’s weight to the others and
call the result a score. A missing factor must never increase the score. Zero,
null, undefined, invalid, missing, stale, estimated and measured remain distinct
in diagnostics and UI. `null < 65` must never be true in a scoring path.

### 9.5 Viewing-window and peak estimation

Replace fixed offsets and the single −6°/+6° window with solar-altitude and
Earth’s-shadow geometry at an assumed cloud height. Separate:

- apparent horizon (−0.833°) and astronomical twilight (−18°);
- direct sun visible;
- illuminated high-cloud window (about 0° to −3.5° for 8–12 km);
- illuminated mid-cloud window (about 0° to −2.9° for 3–8 km);
- twilight/afterglow (to −6°).

Cloud height is unknown; present a range and an explicit height assumption. Keep
the astronomical event, heuristic viewing window, meteorological colour potential
and observed peak separate. No minute-level precision claim without evidence.

### 9.6 Terrain and urban obstruction

Replace the 0/10/20-minute slider with an optional horizon elevation angle (east
and west separately), with a simple preset for people who do not know the angle.
Compute the solar-altitude crossing for direct sun visibility. Keep the
astronomical event distinct. Buildings/trees may block the disc without blocking
the illuminated sky; do not shift every twilight/colour phase by the same amount.
The visibility component should use the local horizon, local low/mid cloud,
precipitation, weather code and visibility; the distant corridor is not a
substitute for the local horizon.

## 10. Evidence quality (not “confidence”)

Use “evidence quality” in the UI, with a published rubric and explicit reasons.
Suggested levels: higher / moderate / lower, plus a separate `dataStatus:
insufficient`. Do not present levels as probabilities or “chance of a good
sunset.” Inputs that are actually measurable:

- essential-data completeness;
- corridor completeness and agreement;
- forecast retrieval time and lead time (event − retrieval);
- location source and accuracy;
- model selection and known spatial/temporal resolution;
- ensemble spread, if fetched (optional and cached);
- unknown cloud optical thickness/height;
- user horizon uncertainty;
- known limitations.

“Forecast age” in the sense of model run age is **not** available from the
standard response; record it as unknown. “Model disagreement” requires an
ensemble or second model; the 0.25° ensemble endpoint returned data during review,
but treat it as optional and verify terms. The rubric must be reproducible:
each level maps to explicit criteria, and the UI lists the reasons. Calibrate the
rubric against observed errors before calling it meaningful.

Example language:

```text
High colour potential (provisional)
Evidence quality: lower
Why: total cloud is near 100%; cloud optical thickness and local low cloud are
uncertain. The forecast cannot confirm a vivid colour display.
```

Remove “Vivid Burn Expected”, “Worth heading out”, “Measured”, “live” and
“Prediction Score” as categorical/measurement claims until validation supports
them. If a numeric index is kept for continuity, label it “heuristic index v1”
and do not show 1-point precision; the UI should lead with the provisional band
and reasons.

## 11. Diagnostics

A schema-versioned object generated from the same data used for rendering:

```js
{
  schemaVersion: "1.0",
  algorithmVersion: "v2-experimental",
  codeCommit: "<git sha>",
  generatedAt: "2026-11-30T00:00:00.000Z",
  location: {
    latitude, longitude, accuracyMeters, source, timezone,
    timezoneSource, confirmed, isRemoteSelection
  },
  event: {
    type, apparentHorizonTime, astronomicalTwilightTime,
    viewingStart, viewingEnd, bearingDegrees, horizonAngleUsed
  },
  forecast: {
    provider: "Open-Meteo",
    requestUrl: "<exact URL without secrets>",
    responseHash: "<sha256 of normalized raw response>",
    retrievedAt: null,
    modelSelection: "best_match", // a request choice, not a model
    model: null,                  // null unless an explicit model was requested
    modelRunAt: null,             // null if unavailable; never invent
    utcOffsetSeconds: null,
    timezone: null,
    selectedTimestamps: [],
    localConditions: {},
    corridorSamples: [],
    cacheAgeSeconds: null,
    missingFields: []
  },
  scoring: {
    inputs, factors, weights, penalties,
    dataStatus, qualityBand, qualityScore, evidenceQuality
  },
  limitations: []
}
```

Requirements:

- Copy and download JSON; human-readable explanation; optional Markdown report.
- JSON and Markdown generated from the same object.
- Raw inputs sufficient to reproduce the calculation, including request URL,
  response hash, offset/timezone, model selection and code commit.
- Distinguish retrieval time from model initialisation time; use `null` for
  unknown model metadata.
- Distinguish `null` from `0` and “missing” from “measured/estimated”.
- Privacy option rounds/removes precise coordinates, with a warning before exact
  export; define clipboard/download fallbacks for insecure contexts.
- The Bangkok 98/100 case must be reconstructible if the inputs are available;
  where they are not, the report must say so.

## 12. Observation recording

Optional local-only observations:

- predicted event id/version;
- actual observation time;
- ordinal colour intensity: 0 none, 1 faint, 2 moderate, 3 strong, 4 exceptional,
  with published anchors/reference images and a separate estimate of colour
  **extent** (fraction of sky) and duration;
- viewing direction (sunward/antisolar);
- visible cloud coverage (observer estimate);
- horizon visibility/obstruction;
- actual peak time if known;
- worth watching (yes/no/unsure), kept separate from sky quality;
- notes;
- optional photos.

The 0–4 scale is ordinal and subjective; “exceptional” is a value judgment. Do not
average it as an interval scale or map it to 0–100 without calibration. Report
weighted kappa for inter-rater agreement.

Store in IndexedDB, not localStorage. Export/import/delete; no account; no upload
without explicit authorization. Photos are re-encoded locally to strip EXIF before
export; camera bearing/exposure/white balance/field of view are recorded as
unknown unless the user supplies them. Do not infer full sky coverage or cloud
altitude from a photo. Do not convert the ordinal scale into a 0–100 prediction
without calibration.

### Validation methodology (proposed)

For every observation record:

- event id, algorithm version, model configuration and evidence quality;
- predicted quality/colour potential (and whether it was provisional);
- observed ordinal colour (0–4), cloud coverage, horizon visibility, peak time;
- forecast lead time, location accuracy, missing-data flags and model source;
- whether the event was worth watching.

Proposed metrics:

- **high-quality false positive:** predicted high/vivid (or above a documented
  threshold) but observed colour ≤ 1;
- **high-quality false negative:** predicted low/obscure but observed colour ≥ 3;
- error/ordinal distance for all events;
- rates stratified by location, season, sunrise/sunset, lead time, cloud regime
  and evidence-quality category.

Do not use probability-calibration metrics unless the model emits calibrated
probabilities. Do not tune on the same observations used to report performance.
Keep a separate development/evaluation split when enough data exist. Report counts
and uncertainty, not just percentages. Publish the methodology, limitations,
exclusions and conflicts. One city, one event or one photograph is not a
calibration dataset. The Bangkok case is a suspected false positive with
incomplete data; it can generate hypotheses and tests, not a Bangkok penalty.

## 13. Accessibility and UI

Targets: WCAG 2.2 AA, with evidence, not a claim.

- Semantic landmarks, one `h1`, logical headings.
- Location controls with labels, source, accuracy, timezone and a confirmation
  step. Collapse after confirmation.
- Countdown prominently displayed immediately after location confirmation, before
  weather data arrives; static accessible label and phase-transition
  announcements; no per-second live region.
- Score with a text equivalent; reduce duplicate adjacent score displays; compact
  radial gauge on mobile.
- Event list/table for 72 hours with captions/headers, local date, countdown,
  window, bearing, quality band and evidence quality.
- Light and dark schemes (`prefers-color-scheme` plus explicit tokens), verified
  contrast, forced-colours support.
- Visible focus, logical tab order, focus restoration after search/removal,
  focusable skip target.
- No colour-only communication.
- Meaningful errors with recovery actions.
- Reduced motion; no unnecessary animation. Provide a way to pause/reduce
  automatic countdown/status updates, and suspend them in hidden tabs.
- Reflow and text-resize matrix: 320 px/100%, 640 px/200%, 1280 px/200% and
  320 px/200% text. Record the result for each; do not claim “survives 200% zoom”
  without naming the matrix. The current 320/200 case overflows and needs a fix or
  an explicit limitation.
- Interactive map controls must meet the 44 px target claim or the claim must be
  qualified; Leaflet’s default 30 px zoom buttons are below it.
- Search results must not put `role="status"` on an `<li>`; keep the status in a
  separate live region. Naming a `<ul>` with `aria-label` is disputed by
  validators (axe did not flag it); remove it if unnecessary rather than relying
  on validator behaviour.
- The skip target must be focusable (`tabindex="-1"` on `main` or focus the score
  heading); Chrome’s sequential-focus starting point is not a substitute for an
  announced focus target.
- Test with axe, keyboard, forced colors and at least one real screen reader;
  record what was and was not tested. Automated checks alone are not compliance.

## 14. Storage and privacy

- `localStorage`: small settings, saved places, last confirmed location (with
  explicit fallback labelling).
- IndexedDB: observations, optional photos.
- Schema version and migration path; graceful quota/failure handling.
- No analytics, no telemetry, no account.
- Third-party requests: ipapi.co (only when permitted/fallback), Open-Meteo
  forecast/geocoding/air quality, RainViewer and CARTO/Esri (only when the map is
  opened). Document exactly when each is contacted and what is sent.
- IP lookup must not run automatically before the user has a chance to choose;
  provide a privacy note and consent path.
- Diagnostic export rounds coordinates by default; exact export warns.
- Photos and observations never leave the browser without explicit user action.

## 15. Performance and sustainability

- One cached main forecast + one AQ request per location/model/time window.
- Corridor requests bounded, batched where verified, cached and deduplicated.
- No polling; refresh only on explicit request, location change, staleness, or an
  event outside the cached range.
- Adaptive countdown timer; no 1 s wakeups for events hours away; suspend in
  hidden tabs.
- Lazy map; no satellite requests until opened.
- Vendor scripts pinned; measure bytes and request counts.
- Document a performance budget and compare before/after with reproducible
  measurements. Reference the W3C Web Sustainability Guidelines.

## 16. Deployment changes required by the module split

The current workflow copies only `index.html` into `_site`
(`.github/workflows/deploy.yml:33-36`). If `index.html` starts importing
`src/app.js`, the workflow must publish `src/` (and any vendored SunCalc file)
too, or the published app will 404 its own modules.

Proposed deployment:

- Keep the static Pages deployment and no build step.
- Copy `index.html`, `src/`, and `vendor/` (if used) into `_site`; exclude
  `tests/`, `docs/`, `node_modules/` and review artifacts. Add an artifact
  manifest check so a missing module fails the build.
- Keep the CARTO key substitution, but JSON-encode and HTML-safe-escape the value;
  reject keys containing `"`, newline or `</script>` rather than breaking the
  inline script.
- Make the Pages source unambiguous: either use GitHub Actions as the Pages
  source and remove the legacy branch build, or stop running the Actions deploy
  job and document branch deployment. Do not run both deployments for the same
  commit without explaining which one is authoritative. The reviewed live site
  is byte-identical to the raw file and still contains the placeholder, while the
  Actions run also completed; the current effective source is the legacy build.
- Add a CI job that runs HTML validation, unit tests, integration tests and
  browser accessibility checks before the deploy job.
- Add a post-deploy smoke test against the real URL: every module 200, app
  renders, no 404, no console exception, score/chooser present.
- Verify module MIME types and relative paths on the published subpath.
- Document that native ES modules require HTTP(S); the old “upload index.html
  and open it” / `file://` path no longer works.
- Add SRI/crossorigin for pinned CDN scripts, pin Actions to commit SHAs, and
  document the CSP limitation on GitHub Pages; prefer a local vendored SunCalc
  and a separate public config file if it enables a stricter CSP.
- Add CAMS/Open-Meteo/GeoNames attribution to the footer, README and diagnostics.
- Keep a rollback to the last known-good commit.

## 17. Testing strategy

Use the native Node test runner for pure modules; Playwright as a dev dependency
for browser tests. No live APIs in unit tests. Start with five pure modules where
the bugs are (`time`, `solar`/`scheduler`, `weather`/cache, `scoring`,
`app`/`ui` composition) and inject ports (`now`, `fetch`, `geolocation`,
`storage`, `clipboard`) rather than growing to 15 modules. Add `package.json`,
a `test`/`test:ci` script, fixtures and CI before the UI rewrite. Native ES
modules require HTTP(S), so the deploy and README must change accordingly.

### Unit

- scoring: all cloud/flash/aerosol/humidity/visibility cases, nulls/NaN/Infinity,
  zero, out-of-range, missing essential data, invariants (obstruction cannot
  improve visibility; identical inputs/version → identical output; lower evidence
  quality cannot be described as high certainty; cloud non-monotonicity is
  allowed but tested explicitly).
- scheduler: 72 h generation, dedupe, DST, IDL, polar, overlapping windows,
  ordered timestamps, expired selection, poor next event retained.
- countdown: all states, rollover, clock forward/back, sleep/resume, hidden tab,
  no expired recommendation.
- time: Bangkok, Ottawa, Kathmandu, Adelaide, Auckland, IDL, DST, no-DST, polar.
- location: granted/denied/prompt, approximate fix, timeout, zero coords, invalid
  coords, delayed IP/geolocation, rapid switching, device/location mismatch.
- evidence quality, diagnostics schema/privacy, observations export/import/delete.
- invariants: no render without `selectionEpoch === current` and
  `requestId === currentWeatherRequestId`; missing data never raises the score;
  total overcast is not described as “partial”; event timestamps are ordered;
  `viewingStart <= recommendedArrival <= estimatedPeakStart <= estimatedPeakEnd
  <= viewingEnd`; no `00:00` inside an active window; one event has one IANA zone.

### Integration

- mocked fetch: race A/B, failed newer request, cache hits, abort, timeout,
  corridor partial failure, missing AQ, malformed JSON.
- race matrix: A slow/B fast, A resolves after B, B fails after A, abort A on B,
  late IP after manual, late GPS after search, two searches out of order, rapid
  mode toggles, abort during `Promise.all`, A success → B fail → A success again.
- no stale A data after B; no auto-IP overwrite; aborted/stale requests write no
  cache or visit record; `fetchJsonSafe` does not swallow abort.
- request counts: at most one main + one AQ per location/configuration; mode
  change does not repeat identical main/AQ; cache hit does not fetch.

### Browser (Playwright)

- keyboard search and saved-place flows; focus restoration; skip link.
- axe on default, search results, error, map open, diagnostics, light/dark.
- reflow/text matrix 320/100, 640/200, 1280/200 and 320/200 text; record each; forced colours; reduced motion.
- countdown phase transitions and announcements; no per-second SR spam.
- no horizontal scroll; map failure state; focus never `<body>` after an explicit
  action; live-region mutation count at most one per transition; 320/200 result
  recorded rather than assumed.

### Bangkok validation

- Keep the real observation separate from synthetic fixtures.
- Build synthetic cases representing plausible failure modes: extensive low
  cloud masking high cloud; overcast but thin high layer; urban horizon
  obstruction; forecast disagreement; missing low-cloud data.
- Do not claim the synthetic inputs reproduce the original forecast.
- Add the 2026-11-30 Bangkok case to the validation record, not as a hard-coded
  penalty.

### CI

- HTML validation, unit tests, integration tests, axe/Playwright, link check, artifact check, deployed-URL smoke test.
- Run before deploy; do not deploy a failing build.
- Record browser/version and test evidence.

## 18. Phasing

Keep changes separable so regression analysis remains possible.

- **Phase 0 (this gate):** inspect, document, independent review, reconcile,
  acceptance criteria.
- **Phase 1 (critical correctness):** settle the deploy artifact and Pages source;
  missing-data/time contracts; per-domain race/abort/request context; structured
  error state; countdown independent of weather; diagnostics skeleton; five pure
  modules and tests; keep v1.
- **Phase 2 (location/scheduling):** hierarchy, consent, accuracy/source,
  device/location timezone, scheduler, 72 h, rollover, expired-state removal.
- **Phase 3 (science):** total-cloud/visibility model, corridor physics, evidence
  quality, Earth-shadow viewing windows, candidate algorithms compared offline.
- **Phase 4 (planning/validation):** 72 h UI, best-in-horizon, observations,
  export/import, calibration methodology.
- **Phase 5 (QA):** accessibility, performance, privacy, cross-browser, docs,
  final independent review.

Do not combine a full UI redesign with scoring changes.

## 19. Open questions for independent review

These questions were put to Reviewer A and Reviewer B. Their answers are in
`reviewer-a.md`, `reviewer-b.md`, `reviewer-c.md` and `reviewer-d.md`; the
reconciled decisions are in
`independent-review.md` §14. The questions remain useful as acceptance-review
prompts.

Reviewer A (architecture/correctness):

1. Is the request-context/abort pattern sufficient, or are there remaining
   interleavings across location, search, weather and countdown?
2. Is the event generator’s date stepping robust across DST, IDL and polar cases?
3. Is `unixtime` the right Open-Meteo contract? What exactly does the API return,
   and how should model/run metadata be represented without fabrication?
4. Does the countdown state machine handle overlapping windows, clock changes and
   rollover correctly?
5. Are the proposed modules testable in Node without DOM shims?
6. What accessibility regressions are likely in the 72 h table, diagnostics and
   observation flows?
7. Is the cache/request budget realistic for GitHub Pages and Open-Meteo limits?
8. Are there security/privacy gaps in local photo storage and diagnostics export?

Reviewer B (meteorology/science):

1. Is `cloud_cover` the right primary total, and how should overlap/optically
   thick layers be treated when only coverage percentages are available?
2. Does the multiplicative model over-penalise or double-count correlated factors?
3. Can high cloud be illuminated when total cloud is 100%? Under what geometry and
   optical conditions?
4. What solar-altitude thresholds are defensible for colour windows, and how do
   they vary with latitude/season/cloud altitude?
5. How should observer visibility be modelled from low/mid cloud, precipitation,
   weather code and visibility?
6. Is AOD a useful colour predictor at the available resolution, and what are its
   limitations?
7. What forecast resolution/lead-time/ensemble evidence is needed for a meaningful
   evidence-quality rubric?
8. How should the Bangkok suspected false positive be used without overfitting?
9. What empirical validation design (ordinal colour, false positive/negative,
   by season/location) is feasible for a volunteer-run static app?
10. Which proposed claims must be removed or qualified because the available data
    cannot support them?

## 20. Acceptance criteria for the architecture

- No async response can overwrite a newer selection; aborted/stale requests write
  no result, cache or visit record.
- A failed forecast cannot leave an actionable old result.
- Missing essential data cannot become a favourable score; total cloud is primary
  and the layer average is gone.
- Observer visibility can cap the composite; distant low cloud cannot override a
  blocked local sky.
- The countdown works without weather, never shows `00:00`/expired guidance, and
  rolls over to the next opportunity.
- Both sunrise and sunset, 72 h, next and best are available without hiding poor
  forecasts.
- Location source, accuracy, confirmation and timezone are visible; IP is not the
  automatic first path.
- Evidence quality is separate from quality, has a published rubric/reasons, and
  is never presented as a probability.
- “Vivid Burn Expected”, “Measured”, “live”, “astronomical” (for −0.833°) and
  1-point score precision are removed or qualified.
- Diagnostics reproduce the request, inputs and algorithm version with `null` for
  unavailable model metadata.
- Observations are local-only, ordinal with anchors, exportable and deletable.
- Accessibility evidence covers search/error/light/dark/forced-colours, focus and
  the reflow/text matrix; it is not just one axe run.
- The Pages artifact contains every runtime file, the source is unambiguous, and a
  post-deploy smoke test passes.
- Scientific claims are qualified; software tests and same-family LLM agreement
  are not called scientific validation.
- A cross-family review is obtained or the limitation is explicitly accepted
  before implementation is accepted.

## 21. Known uncertainties

- The scoring model is a hypothesis. The Bangkok case is one suspected false
  positive with incomplete evidence, not a calibration dataset.
- Open-Meteo hourly values are model output, not observations; cloud optical
  thickness and layer overlap are not directly available.
- Fixed thresholds for “peak colour” are heuristic until validated.
- Photos cannot establish full sky coverage, cloud altitude or camera bearing
  without metadata.
- Model run metadata may not be available from the API; diagnostics must use
  `null` rather than invent it.
- The current published site is byte-identical to the reviewed commit, but the
  deployment path (legacy Pages vs Actions) should be made explicit before relying
  on deploy-time secret injection.
