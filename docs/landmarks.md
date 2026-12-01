# Automatic landmark guidance — methodology and limitations

**Status:** implemented and deployed as an optional enhancement.
**Scope:** `index.html`, `src/landmarks.js`, tests, README and this document.
**Date:** 2026-12-01
**Scientific status:** mapped-data guidance, not a visibility prediction.

This document explains what the landmark guidance does, what it does not do,
how it is tested, and what it costs. It is the public methodology required by
the feature request. The independent reviews and the reconciliation are in
`docs/reviews/`.

## 1. What the user sees

The existing compass sentence remains the primary guidance:

> Look ESE (112°).

When OSM geometry is available, that sentence is supplemented with at most three
named landmarks. Examples from the real Bangkok validation point:

> Look ESE (112°). “The Prelude, One Bangkok” is across the Sun's direction,
> about 800 m away.

> Facing the Sun, “Site Office One Bangkok” is about 930 m to your left.
> Facing the Sun, “Forum” is about 790 m to your right.

> Mapped buildings may hide the Sun around sunsight from ground level; from an
> upper floor they appear lower. Colour can still develop above them.

No floor selector, observer-elevation control or other input is added. The
optional viewing-direction map is behind a button and has a visible textual
equivalent. If the geographic module, Overpass or the elevation service is
unavailable, the compass sentence and the rest of the forecast are unchanged.

The atmospheric score is **not** reduced because a place is urban. The score is
about cloud and light; the landmark card is separate and says so.

## 2. Data flow and timing

```
location + event
   |
   +--> solar bearing/altitude (SunCalc, local, immediate)
   |      |
   |      +--> “Where to look” renders the compass sentence
   |
   +--> weather forecast (existing; never waits for geography)
   |
   +--> optional geography
          |
          +--> localStorage cache (location + radius + coverage arcs)
          |      |
          |      +--> hit: derive alignment locally, render
          |      |
          |      +--> miss: one bounded Overpass request
          |               |
          |               +--> parse, simplify, cache, analyse
          |               +--> failure: compass fallback + cooldown
          |
          +--> one Open-Meteo Elevation request (≤ 51 points)
                 |
                 +--> surface-elevation transects, or no terrain sentence
```

- The geographic lookup starts after the first paint, in
  `requestIdleCallback` (2 s timeout), after a user gesture. It is never awaited
  by the weather pipeline.
- A browser location that arrives automatically (an already-granted permission
  on page load) does **not** trigger a geographic request until the user
  interacts with the page.
- There is no geographic request from the countdown, the map open, a score
  render, or a terrain-slider move. A request happens only on a location/event
  change with a cache miss, or an explicit retry after a failure.
- A location/event change aborts the in-flight geographic request and ignores
  stale results through the existing `locationEpoch` guard.

## 3. Overpass API: query, limits and failure handling

Endpoint: `https://overpass-api.de/api/interpreter` (POST,
`application/x-www-form-urlencoded`). The browser sends its normal `Referer`,
which identifies the page; a browser cannot set a custom `User-Agent`.
CORS was verified with a browser `User-Agent` and an `Origin` header: the
response carried `access-control-allow-origin: *`.

### 3.1 Bounded query

```overpass
[out:json][timeout:15];
(
  way["building"](poly:"<wedge>");
  relation["building"](poly:"<wedge>");
  way["building:part"](poly:"<wedge>");
);
out body geom 900;
```

- The wedge has the observer at its apex, a 1.5 km radius and a ±18° half-width.
  Arc vertices are generated every 5°; the observer point is included, so the
  query is a sector, not a triangle with an unfetched near-field crescent.
- `out body geom` is required for relation member roles and multipolygon
  assembly. `out tags geom` does not guarantee member roles.
- The 900-element limit bounds the response. The client also aborts at 18 s and
  refuses a payload over 2 MB.
- A truncated response is detected from a non-empty `remark`, from
  `elements.length >= 900`, or from the byte cap. Truncation sets
  `partial: true`, which forbids a credible gap and any “no mapped building”
  statement.
- There is **no retry loop**. A failure sets a 10-minute cooldown for that
  location. A failure with no cached geometry returns the compass fallback.
- A per-browser daily budget of three Overpass requests is stored locally; the
  cache means normal use needs one request per location per seven days.
- Only one geographic request is in flight per page.

### 3.2 Public-instance reality

The OSM wiki states that on the main Overpass instance a website’s usage counts
towards the sum of all its users: under 100 queries and 10 MB/day for regular
use. During preparation, a full-circle `around:1500` count near Lumphini Park
returned 5,276 building elements and took 46.6 s; the next request was refused
with `502 at capacity`. That is why this feature does **not** use a full circle,
does not query 5 km or 10 km radii, and treats the live public instance as a
best-effort enhancement rather than a dependency.

A high-traffic deployment should self-host Overpass or use a paid instance, or
precompute extracts. This is documented rather than hidden. The feature is
designed to be useful at low volume and to fail closed (compass only) at high
volume.

### 3.3 Measured query validation

- A 300 m wedge with the exact `out body geom` syntax returned HTTP 200 on an
  alternate public Overpass instance and parsed correctly through
  `src/landmarks.js`.
- The full 1.5 km wedge could not be measured on 2026-12-01 because the main
  instance returned TLS errors / 502s and the alternate instance closed the
  connection on the larger query. The geometry used for the Bangkok validation
  was retrieved from the official OSM API (`/api/0.6/map`), not invented.

## 4. Building footprints and heights

### 4.1 Parsing

- Ways with `building=*` and `building:part=*`, and `type=multipolygon`
  relations with a building tag, are parsed.
- Outer and inner member ways are assembled into closed rings by endpoint
  matching. Split outer ways are joined; an unclosed ring is retained with
  `incomplete: true` and cannot support a named landmark or a gap claim.
- `type=building` relations are ignored for geometry; they are not
  multipolygons and their role model differs.
- Member ways of a successfully assembled building relation are deduplicated so
  the same ring does not appear twice.
- `building:part` prisms are parsed as separate features. A parent building’s
  own ring is not inflated to the maximum part height. Parts inherit the parent
  height only when they have no height of their own.
- `location=underground`, `tunnel=yes`, `bridge=yes` and negative `layer` are
  excluded.
- Rings are simplified with Ramer–Douglas–Peucker at 0.75 m and capped at 40
  points for the cache. This is well below the 90 m elevation grid and far below
  the angular resolution of a 1.5 km view.

### 4.2 Height model

Priority:

1. `height` (metres; `ft`/`feet`/`'` converted; comma decimal accepted);
2. `building:levels × 3.0 m`, marked `heightSource: "levels"` (the 2.8–4.0 m
   range is documented, not hidden);
3. a parent height for a part with no height;
4. otherwise **unknown**, never zero.

`min_height`/`building:min_level` is treated as a base offset, not subtracted
from the top. A structure whose base is clearly above eye level is flagged
`elevated` and is excluded from gap-edge claims.

An unknown height is a distinct state:

- the footprint still counts as a possible obstruction (it can block the Sun);
- no top angle is invented;
- a clear gap cannot be claimed while an unknown-height footprint overlaps it;
- the card says “no recorded height”, not “not in the way”.

## 5. Geometry and solar alignment

Local tangent plane, metres:

- east = `(lon − lon0) × 111320 × cos(lat0)`;
- north = `(lat − lat0) × 110540`.

Distances for display use the great-circle or local-plane distance, whichever is
appropriate; the error at 1.5 km is metres, below the OSM/position uncertainty.

For each footprint:

1. **Angular silhouette.** The ring’s vertex bearings are sorted and the largest
   gap identifies the outside; the complement is the interval it subtends. A
   ring containing the observer returns a full circle. Inner rings (courtyards)
   are not subtracted from the silhouette: a closed courtyard is still reached
   through the building facade. An open passage is represented by separate outer
   rings.
2. **Ray intersection.** A ray at the event bearing is intersected with all
   outer and inner edges. Intersections are sorted, midpoints are tested with
   point-in-polygon (holes respected), and the first filled interval is the
   distance to the footprint. This handles concavity, holes and overlapping
   footprints.
3. **Left/right.** The signed bearing difference between the nearest footprint
   point and the event bearing. Negative is left, positive is right, when facing
   the Sun.
4. **Apparent top.** `atan((height − 1.7 m) / distance)` in degrees, explicitly a
   ground-level estimate. From an upper floor buildings subtend a smaller angle;
   the card says so.
5. **Uncertainty.** `atan(accuracy / distance)` is the first-order angular
   uncertainty. A side claim requires an effective accuracy ≤ 250 m and
   `distance ≥ 5 × accuracy`; otherwise the app says “in the direction of”. A
   coarse fix (IP, place search, unknown) never gets a side or gap claim.
6. **Observer inside a footprint.** Point-in-feature (holes respected) is
   checked separately; the card then says the selected point is inside a mapped
   building and assumes an outdoor viewpoint, instead of claiming that building
   blocks the Sun.

### 5.1 Solar trajectory

SunCalc’s `getPosition` is sampled every 5 minutes from just before the first
timeline phase to just after the last, plus the event itself. At Bangkok the
app’s window spans about 4.4° of azimuth; at Reykjavík it is much wider. The
analysis uses the whole sweep, not the event instant:

- minimum/maximum bearings and altitude;
- whether a footprint overlaps any sampled bearing;
- the apparent Sun top at the event (`altitude + 0.833°`, i.e. refraction plus
  the solar radius) for obstruction comparisons;
- circular intervals, so 350°→010° works without a discontinuity.

The displayed compass bearing is still the single event bearing.

## 6. Landmark selection and gap rules

Ranking is deterministic and documented in code. It rewards closeness to the
solar sweep, apparent height, angular width and complete data, and penalises
incomplete/in-construction footprints. Named landmarks are capped at three:
one primary plus at most two supporting landmarks, preferably one on each side.

Rules, in order:

1. **Credible gap.** Prefer “between A and B” when all of these hold:
   - data is complete (not partial/stale/truncated);
   - both gap edges are height-known footprints;
   - no unknown-height footprint overlaps the gap;
   - the gap is at least 1.5° wide;
   - at least one sampled Sun position has its bearing inside the gap and its
     apparent top above both edge tops by 0.5°.
   Otherwise the card says the map shows a gap but trees, walls, unmapped or
   height-unknown buildings may still block it. It never says the Sun will
   appear.
2. **Across the Sun.** A named footprint the event ray hits, with a known or
   unknown height.
3. **Near the line.** A named footprint within about 6° of the event bearing.
4. **Nearby reference.** The nearest named footprint within the ±18° wedge.
5. **Compass only.** If nothing named survives, or the data is unavailable, the
   compass sentence is the whole guidance.

Unnamed footprints are always used for obstruction and gap caution. They are
never named or put in quotation marks.

Obstruction wording distinguishes four states:

- **known height, top above the sampled Sun:** “may hide the Sun around
  sunsight/sunclipse from ground level”;
- **known height, top below the Sun:** “mapped buildings cross the direction, but
  their tops are below the Sun”;
- **unknown height on the ray:** “no recorded height; they may hide the Sun”;
- **no footprint on the ray, complete data:** “no mapped building footprint in
  this sample crosses the direction”, with trees, walls and unmapped structures
  explicitly excluded.

No obstruction clock time is given. The timeline’s “Local Rise/Dip” is labelled
as a fixed-offset terrain-slider estimate, not a building measurement.

## 7. Terrain: mountains, hills, peaks, islands and headlands

### 7.1 What is used

One Open-Meteo Elevation request carries ≤ 51 points: the observer, then five
rays across the actual solar azimuth window × ten distances from 0.3 km to
8 km. Open-Meteo’s elevation endpoint is backed by Copernicus DEM GLO-90.

The apparent angle uses:

```
drop  = d² / (2 × R_eff),  R_eff = 6,371 km × 7/6
angle = atan2((h_surface − (h_observer + 1.7 m) − drop), d)
```

This is standard curvature plus standard refraction. The observer is assumed at
mapped ground level + 1.7 m; no floor or eye-height input is added. From an
upper floor the terrain angle is lower, and the card says so.

Terrain text appears only when the maximum apparent rise is at least 0.5°.
Below that, the 90 m surface model cannot support a useful claim, so the app
stays silent (Bangkok gets no terrain sentence). The model is described as
**surface elevation**, because GLO-90 is a digital surface model that includes
buildings and vegetation, not bare terrain. It cannot resolve a local horizon
mask.

### 7.2 Named terrain: investigated, not shipped

- **Mountains/hills:** the DEM transects already capture broad ridges. Named
  association would require a second spatial query for `natural=peak|hill` plus
  a DEM-to-name match. A name alone does not establish visibility, and the 90 m
  model cannot resolve a sharp summit from a nearby sub-ridge.
- **Named peaks:** not shipped. The cost and the false-association risk are not
  justified for an optional feature. If a ridge is present, the card says the
  surface rises by about X° and may obscure the Sun; it does not name it.
- **Islands/headlands:** not shipped as named landmarks for the same reason.
  Their elevation is included in the DEM transects when they lie on a ray, so a
  real rise is still described.
- This is a documented limitation, not a claim that OSM names are useless. It
  follows the review finding that OSM names and POIs alone are insufficient to
  establish terrain visibility.

## 8. Prediction integration

- `assessSky`, the score, the bands, the evidence-quality list, the astronomical
  event and the viewing timeline times are unchanged.
- Urban geography does not lower the atmospheric score.
- Direct-solar visibility is a separate, data-qualified statement in the
  “Where to look” card. It is not a probability.
- The guidance broadens when obstruction is plausible: colour can still develop
  above the obstruction, and golden light can occur after the disc is hidden.
- The card states that the score is about cloud and light and the landmark
  guidance is separate.

## 9. Privacy

- The point sent to Overpass is rounded to 4 decimal places (~11 m) for a
  browser fix and 3 decimal places (~110 m) for a coarse IP/search fix. This is
  precision control, **not anonymisation**: a determined observer can still
  narrow a home location. The wedge polygon necessarily reveals the viewing
  direction; the bearing is computed locally and is not sent as a separate
  field.
- The same rounded point is sent to `api.open-meteo.com/v1/elevation`. Both
  services see the user’s IP address, as any HTTP request does.
- No geographic request is made before the user has interacted with the page,
  and none while the tab is hidden. The lookup is best-effort and can be
  abandoned by changing location or mode.
- The optional map loads Leaflet and OSM tiles only when opened; the tile
  request reveals the viewed area and the IP address.
- Building geometry is cached in `localStorage` under `sunclipse.geo.v1` for up
  to seven days; surface elevation under `sunclipse.geo.dem.v1` for up to 30
  days; the request budget under `sunclipse.geo.budget.v1`. Clearing site data
  removes all three. No coordinates are uploaded to the app’s own servers;
  there are none.
- No analytics, account, telemetry or photo upload.

## 10. Accessibility

- The compass sentence is ordinary visible text and is always present; landmark
  text is additive. The card has a level-2 heading and follows the score.
- One stable visually-hidden `role="status"` announces a single short sentence
  once per geographic result (“Landmark guidance added.”). The card paragraphs
  are not live regions, so names are not read twice.
- A visible “Viewing direction as text” heading and `<ul>` sit before the map.
  The map is a `<section>` with `aria-labelledby` and `aria-describedby`; the
  list is the accessible equivalent, not a substitute hidden from view.
- The map is optional and loads only on request. Its zoom controls are 44×44 px
  (shared `.cloud-map` CSS), and Leaflet zoom/fade/marker animations are
  disabled under `prefers-reduced-motion`.
- The map button retains focus, updates `aria-expanded`, and uses
  `aria-controls`. Failure disables the map but leaves the text and compass.
- No colour-only status: obstruction states are words.
- The desktop and mobile renders were checked at 1280×900 and 390×844 with no
  horizontal overflow; automated axe checks pass on the default, landmark and
  open-map states in Chromium.

## 11. Caching and sustainability

- Overpass geometry is cached independently of weather, keyed by rounded
  location + radius + coverage arcs. It is reused for sunrise and sunset when
  the cached coverage includes the new sweep. Opposite bearings need their own
  wedge; fetching a full circle once would be far heavier and is deliberately
  avoided. Switching back to a previously analysed event is free.
- The cache stores simplified features, not raw Overpass JSON: about 203 KB for
  the 358 real Bangkok footprints.
- TTL: buildings 7 days; DEM 30 days. Three places maximum; total cache target
  1.5 MB; oldest entries evicted. Quota/write failure falls back to memory for
  the session.
- No request on countdown ticks, map open, score render or terrain-slider move.
- One Overpass and one elevation request per cache miss; three Overpass requests
  per browser per day maximum; ten-minute failure cooldown; no retry loop.
- The dynamic module is one local file; no framework or build step. Leaflet
  remains lazy and SRI-pinned. The map uses OSM’s standard tiles and attribution.

## 12. Measured performance implications

Measured on 2026-12-01 on the development workstation (Node 24, Chrome):

| Item | Measurement |
| --- | --- |
| `src/landmarks.js` | 74,739 bytes raw; 19,973 bytes gzip |
| `index.html` | 148,122 bytes raw; 38,179 bytes gzip (feature adds ~22.5 KB raw since the 125,605-byte pre-feature file) |
| Real Bangkok payload (358 features) | 234,581 bytes; 3 relations, 1 part |
| Simplified cache for those features | ~202,978 bytes |
| Parse, cold / average of 20 | 4.4 ms / 1.7 ms |
| Full alignment + guidance | ~5.1 ms |
| Overpass requests on a normal loaded page | 0 before interaction; 1 per location/sector cache miss; 0 on countdown |
| Elevation requests | 1 per cache miss (≤ 51 points) |
| Map requests | 0 until the map button is pressed |
| New runtime dependencies | none |

These are desktop measurements, not a mobile benchmark. Parsing is deliberately
bounded by the 900-element and 2 MB caps. The 5 ms analysis is small compared
with the weather request and the first paint; it is still scheduled in idle time
so it cannot delay the forecast. No LCP/CLS claim is made beyond “no horizontal
overflow”; the landmark text is additive and can make the card grow, so a small
reflow after it arrives is possible. A throttled mobile trace is a sensible next
measurement.

## 13. Tests and results

Deterministic unit tests (Node’s built-in runner, no live APIs):

```sh
npm run test:unit
```

42 tests: direct sightline intersection; left/right; a large footprint whose
centre is off-axis; unnamed footprints; missing height; `building:levels`
estimate; overlapping footprints; multipolygon assembly with split outer ways
and a courtyard hole; observer inside a footprint; 46 m uncertainty; north-crossing
bearings; changing solar trajectory; truncated/malformed Overpass; remote and
rural locations; mountainous and flat terrain; a low crossing building; the
wedge query; multi-point elevation URL; Overpass 500 and timeout; no retry;
cache reuse; daily budget; cache keys; and input immutability.

Browser regression tests (Playwright, mocked weather/geography, no live APIs):

```sh
npm test
```

32 tests. The landmark additions cover: no geography before a user location;
compass first and a named landmark later without delaying the forecast; a failed
landmark lookup falling back without a page error; no new geography on countdown
ticks; cache reuse across a reload; coarse IP gating; and the opt-in map with a
text alternative, OSM attribution, 44 px controls and no axe violations.

```sh
npm run validate:html
```

Passes. The existing 23 browser tests continue to pass, including the axe scan,
the failed-forecast clear, timezone, search, geolocation, map-failure and
countdown regressions.

The browser suite uses a `test.beforeEach` route guard for
`overpass-api.de` and `/v1/elevation`, so it cannot accidentally call live
services. Individual tests override those routes with deterministic fixtures.

**Not tested automatically:** real screen readers (NVDA/VoiceOver), Firefox and
Safari, a real mobile device, the actual Leaflet map in CI (the automated map
test uses a stub; the real map was checked manually in Chrome with OSM tiles),
and a live Overpass instance under production load.

## 14. Bangkok validation

See `docs/reviews/bangkok-validation.md`. It uses a **public park reference
point**, not the observer’s coordinates, and reports actual OSM names and
bearings without inventing a camera bearing or capture time.

## 15. Limitations

- A mapped footprint is an obstruction candidate, not confirmed visibility.
  OSM heights are incomplete and sometimes wrong.
- Trees, walls, temporary structures, scaffolding, vehicles and unmapped
  buildings are absent. A mapped gap can be filled by any of them.
- OSM footprint position error is not published per object and is not
  quantified here.
- The observer is assumed outdoors at ground level + 1.7 m. An 11th-floor
  observer sees building tops at smaller angles; the app therefore may
  overstate building obstruction from a high floor. It never gives a specific
  obstruction time.
- The 90 m Copernicus surface model includes buildings and vegetation and cannot
  resolve a local horizon; terrain is qualitative.
- Coarse IP/search locations support only a broad direction, not left/right or
  gap claims.
- The public Overpass service can be unavailable for long periods. The feature
  is best-effort by design.
- No empirical calibration of the atmospheric score or the obstruction wording
  is claimed. The Bangkok case remains a suspected false positive with
  incomplete original inputs; it is not a calibration dataset.
- No manual screen-reader or cross-browser audit was run for this feature.

## 16. Deployment and attribution

The site remains static. `index.html` plus `vendor/suncalc.js` are required;
`src/landmarks.js` is the optional local module and must be published beside
`index.html` (the existing deploy workflow copies `src/` when present). The
module is loaded with a native `<script type="module">`; browsers without module
support simply never fire the ready event and keep the compass-only page.

Attribution: © OpenStreetMap contributors, ODbL. Surface elevation: Copernicus
DEM GLO-90 via Open-Meteo. Leaflet: BSD-2-Clause. SunCalc: BSD-2-Clause.
