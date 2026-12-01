# Proposed automatic landmark guidance — design for independent review

**Status:** proposal reviewed before implementation. The shipped design and the
reconciliation of every finding are in
[`landmark-reconciliation.md`](landmark-reconciliation.md); the implementation is
documented in [`../landmarks.md`](../landmarks.md) and
[`../releases/phase-4.md`](../releases/phase-4.md).
**Date:** 2026-12-01
**Repository:** `mgifford/sunclipse` at `681ad1f`
**Scope:** Add optional, location-aware landmark guidance to the existing static
single-page app without adding mandatory input, breaking GitHub Pages
deployment, or changing solar times or the atmospheric score.

Reviewers are asked to find errors in this proposal, not to endorse it. Where
the proposal is deliberately conservative, say whether the conservatism is
justified. Where it is wrong, give a concrete correction or a bounded
alternative.

---

## 1. Current state (facts the review can verify)

- `index.html` is a single static page with one inline classic script (about
  2,100 lines) plus `vendor/suncalc.js`. No build step. GitHub Pages serves
  `index.html` and `vendor/`; the deploy workflow also copies `src/` when it
  exists.
- The page already shows: the compass bearing at the apparent horizon
  (`state.bearing`, `state.bearingCardinal`), a 72-hour event list, a fixed-offset
  viewing timeline, a terrain slider that shifts timeline minutes (0–20), an
  optional Leaflet satellite cloud map loaded on request, and a location summary
  with an OpenStreetMap link.
- SunCalc is used for `getTimes` (apparent horizon, −0.833°) and
  `getPosition` (azimuth radians from south, converted to compass bearing with
  `az = rad * 180/π + 180`).
- Weather comes from Open-Meteo; the score is a heuristic and is separate from
  direction. The Bangkok validation case is a suspected false positive with
  incomplete inputs; exact observer coordinates and photo metadata are not in
  the repository and must not be invented.
- The current tests are Playwright browser tests with mocked HTTP. There is no
  unit-test runner, no geometry module, and no persisted geographic cache.

## 2. Goals and non-goals

**Goals**

1. Enhance the existing compass bearing with at most two or three named,
   directionally relevant landmarks when the data supports it.
2. Say when mapped buildings or terrain plausibly obstruct the direct Sun,
   without pretending that a footprint intersection proves visibility.
3. Keep the compass bearing, timeline, score and solar times unchanged.
4. Add no mandatory floor, elevation or configuration control.
5. Keep the page static, dependency-light, accessible, and usable when the
   optional geographic services fail.

**Non-goals**

- No 3-D city model, no shadow casting, no building-interior geometry.
- No claim that a named building is visible, or that the Sun *will* be hidden.
- No clock-time obstruction predictions while observer eye height is unknown.
- No server-side proxy, API key, build step, or analytics.
- No reduction of the atmospheric score because a place is urban.
- No new mandatory input.

## 3. User-visible behaviour

A new optional card, **“Where to look”**, sits after the viewing timeline. It is
shown as soon as the event and bearing are known. Before geographic data
arrives it contains the existing compass guidance:

> Look ESE (112°). Your location is accurate to about 46 m.

When (and only when) adequate data arrives it is supplemented, for example:

> Look ESE (112°), just to the right of **Sathorn Tower**.
> The Sun may be hidden by buildings just after sunsight; colour can still
> develop above them.
> Nearby mapped buildings left and right: **AIA Sathorn** (left), **Empire
> Tower** (right).

or, if a gap is credible:

> Look ESE (112°), between **Building A** and **Building B** in a gap about 4°
> wide. Direct Sun may appear in that gap.

or, if data is inadequate:

> Look ESE (112°). Mapped building data was unavailable, so no named landmark
> is offered; the compass bearing is the reliable guidance.

Rules:

- The compass direction is never removed.
- No more than three named landmarks in the primary guidance. Unnamed footprints
  are used for obstruction and gap logic but are not named.
- “May”, “possibly” and “plausibly” are used for obstruction. Footprint
  intersection is described as a mapped obstruction, not confirmed visibility.
- No clock time is given for clearing a building or terrain. “Shortly after
  sunsight” / “well after sunsight” are qualitative.
- The atmospheric score, colour band, arrival/peak/cutoff times and the
  astronomical event are untouched. A separate sentence reminds the reader that
  golden light can occur before sunsight or after sunclipse even when the disc is
  hidden.
- A “Show viewing-direction map” button opens a second optional Leaflet map
  (same lazy loader as the existing satellite map) showing the observer with an
  accuracy circle, the bearing and the azimuth range across the viewing window,
  named landmarks, and relevant obstruction footprints. A textual equivalent
  and OpenStreetMap attribution sit beside it. The map is never loaded
  automatically.

## 4. Data flow and timing

```
location + event chosen
        |
        +--> solar bearing/altitude (SunCalc, local, immediate)
        |        |
        |        +--> “Where to look” card renders compass text immediately
        |
        +--> weather forecast (existing, unchanged; not blocked by geography)
        |
        +--> optional geography (starts independently, never awaited by forecast)
                 |
                 +--> check localStorage cache (location + sector + radius)
                 |        |
                 |        +--> hit: derive alignment locally, render
                 |        |
                 |        +--> miss: one Overpass request (bounded wedge)
                 |                 |
                 |                 +--> parse/simplify/cache
                 |                 +--> render, or fall back on failure
                 |
                 +--> one Open-Meteo Elevation (Copernicus DEM) request
                          for a bounded transect toward the Sun
```

- Geography is started after the solar bearing is computed, in parallel with
  the weather requests, but the forecast rendering does not wait for it.
- The countdown timer never triggers a geographic request. Requests occur only
  on location change, event-type change, explicit retry, or a cache miss.
- A new selection increments `locationEpoch`; geographic callbacks check the
  epoch and discard stale results.
- At most one Overpass request is in flight per page. No retry loop. A failure
  sets a 10-minute cooldown for that location so re-rendering does not hammer a
  busy public server.

## 5. Overpass query and usage limits

Measured during proposal preparation (Overpass API 0.7.62.11,
`overpass-api.de`, 2026-12-01):

- A full-circle `around:1500` count near Lumphini Park, Bangkok, reported
  **5,276 building elements** (5,251 ways, 25 relations). The count request took
  **46.6 s**; the public server returned a 502 “at capacity” on the next query.
  A full-circle 1.5 km `out geom` is therefore not acceptable.
- The proposal uses a **wedge** (polygon) query around the current solar
  bearing instead of the full circle, with a default half-width of 20° and a
  radius of 1.5 km. A 40° wedge at 1.5 km is about 0.79 km² (roughly 11 % of the
  full circle). The exact returned count still has to be measured when the
  public server is available.

Proposed query (POST, `application/x-www-form-urlencoded`, no custom
User-Agent is possible from a browser; the browser sends its normal one):

```overpass
[out:json][timeout:20];
(
  way["building"](poly:"<wedge polygon>");
  relation["building"](poly:"<wedge polygon>");
  way["building"~"^(tower|skyscraper)$"](around:5000,LAT,LON);
  relation["building"~"^(tower|skyscraper)$"](around:5000,LAT,LON);
);
out tags geom 3000;
```

- The wedge polygon is generated from the observer, the search radius and the
  half-width; it is not user input.
- `out tags geom` gives tags and way/node geometry. For relations, member
  geometry is included so multipolygons can be assembled.
- The `3000` limit bounds the response. If the limit truncates the result, the
  UI must say data may be incomplete and must not claim a clear gap.
- The wider `building=tower|skyscraper` query (5 km) looks for isolated tall
  landmarks that a 1.5 km wedge could miss; those features are used only when a
  height is recorded or estimable.
- No `out body`, no recursion, no `[maxsize]` increase, no `around` for general
  buildings.
- Endpoint: `https://overpass-api.de/api/interpreter` only. No automatic mirror
  retry. A single user-initiated Retry is allowed.
- HTTP `429`/`502`/`504`, network error, abort or timeout produces the compass
  fallback and the cooldown; the response is never retried in a loop.
- Coordinate sent to Overpass: latitude/longitude rounded to 4 decimal places
  (about 11 m). This is documented in the privacy section.
- Attribution: “© OpenStreetMap contributors, ODbL” in the card and footer.

**Question for reviewers:** is a 20° half-width and 1.5 km radius defensible?
Should the 5 km tall-tower query be dropped to reduce load? Is a single public
endpoint acceptable, or should the design offer a documented fallback? Is the
`out ... 3000` truncation strategy sound, and how should truncation interact with
gap claims?

## 6. Building parsing and height model

For each `way` or `relation` with a building tag:

- `footprint`: outer ring(s) and inner holes after multipolygon assembly.
- `name`: `name:en` if present, else `name`, else `int_name`/`loc_name`; retain
  `name` and one localised variant for a parenthetical.
- `height`: parse `height` (e.g. `45`, `45 m`, `45.5`, feet if `ft`/`'`).
  Reject non-finite/negative. If only `building:levels` exists, estimate
  `levels × 3.2 m` and mark `heightSource: "estimated"`. If both are missing,
  `height: null`, `heightSource: "unknown"` — **never 0**.
- `min_height`/`building:min_level`: subtract for the visible top where present.
- `building:part`: parts are parsed as separate features. A parent building’s
  height is the maximum of its own and its parts’ heights when known. Parts are
  used for obstruction geometry when their rings differ from the parent.
- `building=tower|skyscraper`: mark as tall-landmark candidates.
- `layer`, `bridge`, `tunnel`, `location=underground`: excluded if clearly not
  ground-level; otherwise kept with a flag.
- Multipolygon relations: outer rings assembled from member way geometries by
  endpoint matching; inner rings become holes. If a ring cannot be closed, the
  relation is retained as an incomplete feature (for obstruction caution) but
  is not used for a named landmark or a clear-gap claim.
- Duplicate member ways that also carry a building tag are deduplicated by OSM
  type+id.
- Unnamed footprints are retained. They are required to avoid falsely declaring
  a clear gap.

## 7. Geometry and solar alignment

All local geometry is in a tangent plane centred on the observer:

- `x = (lon − lon0) × 111320 × cos(lat0)` metres east;
- `y = (lat − lat0) × 110540` metres north.
- Bearing to a point: `atan2(x, y)` normalised to [0, 360).
- Signed angular difference `wrap180(b − a)` in (−180, 180]; negative = left of
  the Sun when facing the Sun, positive = right.

For each footprint:

1. Compute the angular interval(s) it subtends. Edges are handled individually
   so a large or concave footprint is not represented by its centroid. Edge
   intervals are unioned and merged; holes subtract where the implementation can
   do so reliably. This is what catches a large footprint whose centre lies
   outside the solar direction.
2. Test whether the solar bearing ray intersects the footprint (ray casting in
   the tangent plane, first crossing distance). Also test the azimuth range
   across the viewing window, not only the event instant.
3. Record left/right using the signed difference between the nearest footprint
   edge (or centroid, for ranking) and the solar bearing.
4. Compute apparent top elevation only when height is known/estimated:
   `atan((height − eyeHeight) / distance)`, with `eyeHeight` an explicit
   assumption (2 m above the mapped ground). Unknown height yields no angle.
5. Compute angular width and nearest distance for prominence ranking.
6. Observer-inside-footprint: if the observer point is inside a footprint, do
   not claim that building blocks the Sun; report that the mapped location is
   inside a building and that guidance assumes an outdoor viewpoint.

Solar trajectory: sample `SunCalc.getPosition` at 5-minute steps across the
viewing window (sunrise: event −45 to +30 min; sunset: event −30 to +45 min;
configurable). Record min/max azimuth with correct north-wrap handling, altitude
at the event, and whether the azimuth range overlaps each footprint. The
compass bearing remains the authoritative single value.

Location uncertainty: with reported accuracy `a` and distance `d`, angular
uncertainty is about `atan(a / d)`. If a footprint edge or a left/right
classification is within that angle, lower the landmark confidence and say that
location accuracy could move the building from one side of the Sun to the other.
If the accuracy circle intersects a footprint, the observer may be inside or
beside it.

## 8. Landmark selection

Candidates are named footprints within the wedge whose angular interval or
nearest edge lies within 20° of the solar sweep. Rank with an explicit,
testable score:

- name present (required for naming);
- height known/estimated (bonus; unknown is not penalised to zero);
- angular proximity to the solar bearing;
- apparent height (when known) and angular width (prominence);
- distance (closer is more useful, but a very close low wall is not a
  “landmark”);
- data confidence (complete ring, not truncated, observer not inside).

Selection rules:

1. If a credible gap (≥ 1° wide, edges supported by footprints, no
   unknown-height footprint inside it) contains the solar sweep, prefer
   “between A and B” when both edges are named, otherwise “just left/right of
   A”. Do not claim a gap if data is truncated or an unnamed/unknown-height
   footprint may fill it.
2. Else, if the solar ray intersects a named footprint, prefer “behind A”
   (obstruction), and add a second named building on the nearer side.
3. Else, if a named footprint edge is within about 3°, use “just left/right of
   A”.
4. Else use the nearest one or two named footprints within 20° as “nearby
   landmarks left/right”, with a distance and bearing.
5. If nothing named survives, fall back to compass text plus “mapped buildings
   may obstruct the horizon” only if footprints intersect the sweep.
6. Never present an exhaustive list. Maximum three names in the primary
   guidance; at most two more in a details line.

Obstruction wording is separate from landmark naming and is derived from
unnamed footprints too:

- “Direct Sun may be hidden by mapped buildings just after sunsight.”
- “Buildings may delay direct sunrise; colour can still appear above them.”
- If no footprint intersects and data is complete: “No mapped building
  intersects the Sun’s direction within 1.5 km.” — explicitly a data statement,
  not a visibility guarantee.

## 9. Terrain

- Use **Open-Meteo’s Elevation API** (Copernicus DEM GLO-90, 90 m global
  coverage) as the open elevation dataset. One request can carry multiple
  comma-separated coordinates (verified: 3 points returned 3 elevations).
- Sample a bounded transect along the solar bearing from 0.3 km to 8 km
  (log-ish spacing, about 12 points), plus two offset transects at ±3° to cover
  the viewing window. That is ≤ 36 points, one request.
- Compute apparent angle with Earth curvature and standard refraction:
  `drop = d² / (2 × R_eff)`, `R_eff = 6371 km × 7/6`;
  `angle = atan((h_terrain − h_ground − drop) / d)`. The observer is assumed at
  ground level + 2 m; this is an explicit assumption, not a user input.
- Named terrain: the same Overpass request may include
  `nwr["natural"~"^(peak|hill)$"]["name"](around:10000,LAT,LON)`. A peak/hill is
  associated with the terrain profile only when the DEM transect independently
  shows a rise consistent with its bearing and (if tagged) `ele`. OSM names
  alone never establish visibility.
- Islands/headlands: evaluate with `place=island`/`natural=cape` names plus DEM,
  but do not ship them if the 90 m DEM cannot establish a ridge. This is a
  documented limitation, not a silent omission.
- Terrain guidance is qualitative: “Terrain to the ESE rises about 4° above the
  horizontal from ground level; it may obscure the Sun at the horizon.” No
  obstruction time. From an upper floor the terrain angle is lower, so the
  wording explicitly says “from ground level”.
- If DEM data is missing or the transect is incomplete, do not claim a clear
  terrain horizon.

**Questions for reviewers:** Is Copernicus GLO-90 adequate for this use, and is
Open-Meteo’s elevation endpoint an acceptable access path? Is the
curvature/refraction formula and the 2 m eye assumption defensible? Should
terrain be mentioned at all at Bangkok’s flat elevation?

## 10. Caching and sustainability

- `localStorage`, key `sunclipse.geo.v1`, schema-versioned. Separate from
  weather and from visit history.
- Entry per rounded location (4 dp, ~11 m) + radius + bearing sector. Coverage
  is a list of angular intervals actually fetched, so a later event in the same
  sector reuses data. Sunrise and sunset data are both derived locally from the
  cached footprints; no second fetch occurs when the cached coverage includes
  the new sweep.
- TTL: building footprints 7 days; DEM 30 days. Stale entries may be shown with
  a “cached” label only if within TTL, otherwise refetched once on the next
  explicit event/location change.
- Store simplified features (rings capped at 24 points, tags limited to the
  fields used), not raw Overpass JSON. Cap total cache at ~1.5 MB and 3 places;
  evict oldest.
- On quota/write failure, keep the in-memory result and continue without
  persistence.
- No geographic request on countdown ticks, visibility changes, map open, or
  score re-render.
- Optional map tiles and Leaflet remain lazy, requested only by the map buttons.

## 11. Privacy

- Coordinates (rounded to 4 dp) are sent to `overpass-api.de` and to
  `api.open-meteo.com/v1/elevation` only when a location and event are selected.
  Both services see the user’s IP address, as with any HTTP request.
- No coordinates are sent to OpenStreetMap’s tile server until the optional map
  is opened; the tile request necessarily includes the map viewport.
- No analytics, account, upload or telemetry. Cached footprints stay in the
  browser. Clearing site data removes them.
- The README and the card’s short note disclose these transfers, including that
  they are optional enhancements and that failures fall back to the compass.
- The Bangkok fixture uses a public park reference point, not the observer’s
  precise coordinates. No precise personal observation coordinates are added to
  public fixtures.

## 12. Accessibility

- The guidance is a normal paragraph with a heading, not a live region that
  announces on every render. A single `aria-live="polite"` status is used once
  when landmark data arrives or fails.
- The compass sentence is always present and is the accessible source of truth;
  landmark text is additive.
- The map is optional and has a textual equivalent: bearing, window azimuth
  range, named landmarks with bearings/distances, and obstruction count. The map
  container has a label and `aria-describedby` the text. It is not required to
  understand the guidance.
- Landmark list uses a real list; no colour-only meaning. Distances use “about
  350 m”. Directions pair the cardinal and degrees.
- No new mandatory control. The map button is 44×44 px minimum; Leaflet zoom
  controls are enlarged to 44 px as with the existing map.
- Reduced motion is respected (no animated map fly-to; `setView` only).
- Failure text is plain and actionable (“Landmark data is unavailable; look
  ESE (112°)”) and does not read as an error that blocks the forecast.

## 13. Prediction integration

- `assessSky` and the score are not modified. Urban obstruction does not reduce
  the atmospheric score.
- The existing timeline, event time and bearing are not modified.
- A separate “Direct Sun” qualifier is shown only from geographic evidence:
  “possibly obstructed”, “mapped buildings intersect the direction”, or “no
  mapped obstruction found within 1.5 km”. It is not a probability.
- Suggested viewing guidance broadens when obstruction is plausible: look for
  colour above the obstruction, and note that attractive golden light can occur
  after sunsight or before sunclipse.

## 14. Testing plan (deterministic; no live APIs)

Unit tests (Node’s built-in `node --test`, pure ES module):

- building directly intersecting the solar ray;
- buildings left and right, including a bearing crossing 0°/360°;
- a large footprint whose centroid is outside the solar direction;
- unnamed building used for obstruction but not named;
- missing height → unknown, never zero, no clear-gap claim;
- overlapping footprints and duplicate member ways;
- multipolygon relation with inner hole and split outer ways;
- observer inside a footprint;
- 46 m location uncertainty shifting a left/right classification;
- solar trajectory over the window, including changing azimuth/altitude;
- missing/incomplete Overpass data, truncation, malformed JSON;
- Overpass 429/502/timeout → failure result, no retry, cached cooldown;
- cache hit/miss and sector reuse for sunrise/sunset;
- remote location (no buildings) and rural location (few buildings);
- mountainous terrain profile with a named peak; flat terrain (Bangkok);
- terrain data missing → no clear-horizon claim.

Browser tests (Playwright, mocked HTTP):

- forecast renders without waiting for a delayed Overpass response;
- guidance shows compass first, then named landmarks;
- Overpass timeout/500 falls back without console errors or layout shift;
- countdown ticks make no new Overpass/elevation requests;
- reload reuses the cached geometry (no second Overpass request);
- the optional viewing-direction map loads only when requested, has attribution
  and a textual equivalent, and has no axe violations;
- all existing tests still pass; HTML validation passes.

## 15. Performance budget

- ≤ 1 Overpass request and ≤ 1 elevation request per location/sector cache miss;
  0 during countdown, score updates, map open (for geometry) or weather refresh.
- Response cap 3000 elements; client parse/simplify target < 100 ms on a
  mid-range phone for 1000 footprints.
- Cache ≤ 1.5 MB; no raw Overpass payload retained.
- No new blocking dependency. Leaflet remains lazy and SRI-pinned.
- Measure and publish: request count, bytes, parse time and total JS size
  before/after. Do not claim a speed improvement without measurement.

## 16. Open questions for reviewers

1. Is the wedge+cylinder-sector cache design defensible against the requirement
   to reuse data for sunrise and sunset, and against Overpass limits?
2. Is `out tags geom 3000` with `[timeout:20]` a responsible query? What would
   you change to reduce load or failure modes?
3. Is the edge-interval/ray-casting approach correct for concave and
   multipolygon footprints, and for bearings near north?
4. Is `levels × 3.2 m` a defensible height estimate? What alternative is better
   when `height` is absent?
5. Is `atan(accuracy/distance)` the right way to expose location uncertainty,
   and what should the app do when a landmark is within that angle?
6. Is the proposed terrain pipeline (GLO-90 + curvature/refraction + 2 m eye)
   scientifically honest, and what must be labelled as unknown?
7. Are the fallback, privacy and accessibility choices adequate? What is missing
   that a user would actually notice?
8. What should be cut to keep the implementation lightweight and maintainable?
