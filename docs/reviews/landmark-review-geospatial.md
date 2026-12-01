# Independent review — geospatial and data layer

**Reviewer:** geo-reviewer · **Date:** 2026-12-01
**Proposal:** `docs/reviews/landmark-guidance-proposal.md` (repo `681ad1f`)
**Scope:** Overpass, footprints, projection, solar, geometry, elevation, terrain,
completeness; not UI copy or the atmospheric model.

## What I checked

Read the proposal, `index.html` (bearing 1097–1134, timeline 1799–1894,
`runPrediction` 2228–2402, map 2842–3030), `vendor/suncalc.js`, the spec and
Bangkok fixture. Ran SunCalc read-only: Bangkok 2026-11-30 sunrise bearing **112.1°**,
event 06:26 local, matching the fixture; the `azToCompass` +180° conversion is
correct. Read the Overpass QL wiki, usage policy, overpass.ch's 406/error guides,
[Open-Meteo elevation docs](https://open-meteo.com/en/docs/elevation-api) and
Copernicus DEM docs.
One live Overpass request (`node(1)`, `Origin`+`Referer`, curl UA) returned **406**
with no ACAO; a browser-UA retry failed at TLS and I stopped. Browser CORS success is
**unverified**; the 406 matches the documented stock-UA block.

## Findings

**F1 — Critical: the public endpoint cannot carry a public page.**
*Fault:* "Endpoint: `https://overpass-api.de/api/interpreter` only."
*Why:* the [2026 policy](https://wiki.openstreetmap.org/wiki/Overpass_API#Usage_policy)
counts a website's users **together**; dividing the one-off allowance by 100 leaves
under ~100 queries, 10 MB and a proportional ~6 s of processing per day. Its own
measurement was a **46.6 s** count — one query exceeds the daily budget. "At capacity"
is architectural, not per-request. *Fix:* bundle a precomputed landmark/height dataset or require a
documented self-hosted/paid endpoint; no live public query by default.

**F2 — Critical: 20 s timeouts return HTTP 200 partial data, which may support gap
claims.**
*Fault:* `[timeout:20]` … "If the limit truncates the result, the UI must say data
may be incomplete." *Why:* server timeouts return **200** with `remark` ("Query timed
out") and partial `elements`. The plan handles 429/502/504 but never checks `remark`
([docs](https://overpass.ch/guides/overpass-api-errors)), so a timed-out query looks
complete and rule 5 may print "No mapped building intersects…".
Timeout is likely (F1). *Fix:* check `remark` on every 200;
abort client-side at ~25 s; treat any `remark`, short read or
`elements.length >= limit` as `partial`, which forbids every gap and "no mapped
building" sentence.

**F3 — High: the 5 km `around` query defeats the wedge rationale.**
*Fault:* `way["building"~"^(tower|skyscraper)$"](around:5000,LAT,LON);` (+ relation).
*Why:* 78.5 km², **11×** the rejected 1.5 km circle, added to every request; it also
misses real towers, usually `building=yes` with `height=*`; features return twice.
*Fix:* delete it; inside the wedge add `way["building"]["height"]`; dedupe by OSM
type+id across branches.

**F4 — High: `out tags geom` cannot supply multipolygon roles, and `building:part`
is never fetched.**
*Fault:* "`out tags geom` gives tags and way/node geometry. For relations, member
geometry is included so multipolygons can be assembled"; "No `out body`."
*Why:* the QL reference defines `out tags` as "ids and tags … not coordinates or
members"; `geom` adds member geometry only. Member id/type/**role** are not
guaranteed. And `["building"]` never matches ways tagged only `building:part`, though
§6 promises parts. `relation["building"]` also matches `type=building` relations
(roles `outline`/`part`). *Fix:* use `out body geom`; add `building:part`; assemble
only `type=multipolygon`, filtering roles; handle or drop `type=building`.

**F5 — High: obstruction is decoupled from height and solar altitude.**
*Fault:* "Buildings may delay direct sunrise"; §7.4 computes an angle only when a
height exists, but §8 derives obstruction from a 2-D ray hit alone.
*Why:* a 3 m garage at 200 m subtends `atan(1/200) = 0.29°`, under the Sun's 0.53°;
a 30 m building at 1 km subtends 1.6° and does block. Unknown height supports
neither claim, so the app over-warns on sheds and under-warns on unheighted towers.
*Fix:* require a known or bounded height (2.8–4.0 m/level, lower bound for
obstruction) and compare `atan((h−eye)/d)` with the sampled solar altitude plus half
the solar diameter; otherwise only "mapped buildings lie in this direction".

**F6 — High: the gap claim is stronger than the geometry.**
*Fault:* "between **Building A** and **Building B** in a gap about 4° wide. Direct
Sun may appear in that gap." *Why:* an angular gap between footprint intervals is not
sky: it may be a courtyard, a building beyond 1.5 km, trees, a wall, or unmapped.
"Edge intervals unioned; holes subtract" over-subtracts where the outer ring also
covers that direction. Azimuth overlap alone does not test whether the Sun's altitude fits the
gap. *Fix:* per-ray nearest crossing against the filled ring; a gap claim needs
complete data, known heights on both edges, and a sampled time with azimuth inside the
gap and altitude between the edges' angles. Otherwise "no mapped building lies in this
direction". Observer-inside must be tested against outer-minus-holes and the accuracy
circle, not the outer ring alone.

**F7 — High: GLO-90 is a surface model, not terrain, and the transects are too narrow.**
*Fault:* "Copernicus DEM GLO-90, 90 m global coverage … as the open elevation
dataset"; "two offset transects at ±3°". *Why:* Copernicus DEM is a [**Digital Surface
Model**](https://dataspace.copernicus.eu/explore-data/data-collections/copernicus-contributing-missions/collections-description/COP-DEM) including "buildings, infrastructure and vegetation", so a city "terrain rise"
can be the buildings already counted. At 8 km a 90 m cell is **0.64°** wide; ±3° does
not cover the Reykjavík window I measured (22.7°). *Fix:* call it "surface elevation
(includes vegetation and buildings)"; sample a fan across the actual range; take the
maximum `(h(d) − drop)` per ray; state the ±0.3° limit; omit terrain below ~0.5°.

**F8 — Medium: the sample window contradicts the app's timeline.**
*Fault:* "sunrise: event −45 to +30 min; sunset: event −30 to +45 min".
*Why:* `timelinePhases()` has Target Arrival at `event − 45 − terrainOffset`
(up to −65) and Local Rise at `event + 15 + terrainOffset` (up to +35). Measured:
Reykjavík spans **17.0°** in the proposal's window vs **22.7°** in the app's — ~6° of
early azimuth never analysed, exactly where a low gap matters.
*Fix:* derive the window from the rendered phases plus a margin; make no claim outside
the covered arcs.

**F9 — Medium: 4 dp is a cell size, not an error, and the 46 m example contradicts
the uncertainty rule.**
*Fault:* "rounded to 4 decimal places (about 11 m)"; "just to the right of **Sathorn
Tower** … accurate to about 46 m." *Why:* 4 dp is a ~11.1 m latitude cell (10.8 m at
Bangkok); rounding moves the point up to ~5.6 m per axis, ~7.8 m diagonally. And
`atan(46/350) = 7.5°`, so "just to the right" fails the proposal's own rule.
*Fix:* use `max(accuracy, 10 m)`, treat accuracy as ~95%, require `d ≳ 5a` before
naming a side, else "in the direction of"; build the wedge from the rounded coordinate.
The tangent-plane constants are sound (~0.1% error, <0.1° at 1.5 km); 1.5 km is
defensible for footprints, but "no mapped building within 1.5 km" must not imply a
clear horizon.

**F10 — Medium: part heights are over-applied and `min_height` is misused.**
*Fault:* "A parent building's height is the maximum of its own and its parts'
heights"; "`min_height`…: subtract for the visible top". *Why:* a 200 m tower part
makes a 30 m podium's whole ring block as if 200 m; `min_height` is a base offset, not
something to subtract from the top. Type+id dedupe also fails for a dual-tagged
relation + outer way (different IDs, same ring). *Fix:* with parts, use the union of
part prisms, never the parent ring at max height; treat `min_height` as a base; dedupe
member ways or identical rings. Overlapping footprints are harmless for a ray test but
inflate width and prominence.

**F11 — Medium: the timeline already gives the clock time the proposal forbids.**
*Fault:* "No clock time is given for clearing a building"; "Keep the … timeline …
unchanged". *Why:* the timeline prints "Local Rise" at `event + 15 + t` and calls it
when "the sun clears your local tree line or hills"; a card saying "may be hidden just
after sunsight" beside "Local Rise 06:41" is two answers, and automatic terrain
collides with the manual slider. *Fix:* suppress or relabel Local Rise's time when a
mapped obstruction exists; define the slider's role; derive no building timing.

## Answers to the eight questions

1. **Wedge + sector cache.** The wedge is right, but sector keying gives no
   sunrise↔sunset reuse (Bangkok 112° vs ~248° are disjoint); reuse is only across
   days of the same event, capped by the 7-day TTL. Key by location+radius and store
   coverage arcs; clip/dedupe merged features.
2. **`out tags geom 3000` + `[timeout:20]`.** No. Use `out body geom`, `[timeout:25]`
   plus a 30 s client abort, check `remark`, request limit+1, cap bytes, drop the 5 km
   and 10 km `around` queries, and specify arc vertices (a triangle's chord leaves
   ~90 m unfetched). A website should not use the public server.
3. **Edge intervals / ray casting.** Not as specified: per-ray intersection on
   outer-minus-holes; width from the silhouette, not edge union; arcs on a circle for
   0/360; never infer sky from interval gaps.
4. **`levels × 3.2 m`.** Defensible as a central estimate, not as a stated angle.
   Use 2.8–4.0 m; lower bound for obstruction, upper for gaps; prefer tagged
   `height`/`building:part`; never 0; handle `roof:height` and multi-values.
5. **`atan(accuracy/distance)`.** Right first-order form, wrong confidence story.
   Accuracy is ~95%; add OSM error and ~8 m rounding. At 46 m/350 m it is 7.5°, so
   "just left/right" fails. Require `d ≳ 5a`; inside that angle say "in the direction
   of", drop side and gap claims; no building claims when accuracy is null (IP).
6. **Terrain pipeline.** Partly honest but mislabelled: GLO-90 is a DSM, the formula
   mixes units, and it must take the maximum along each ray. 2 m eye is an assumption
   (align with 1.7 m); a 90 m cell is ±0.3° at 8 km; a named peak needs on-transect
   DEM support. Flat Bangkok: omit.
7. **Fallback, privacy, accessibility.** Add 406, `remark`, partial-cache rejection,
   a global cooldown, and the no-Referer case. 4 dp is weak anonymisation, defeated by
   the wedge apex. Add Copernicus/Open-Meteo attribution, a 44 px map button and the
   textual list; the "gap" sentence is the main risk.
8. **What to cut.** The 5 km tower query, the 10 km peak query, the footprint map
   layer, `building:part`/multipolygon assembly, automatic terrain angles, and every
   clock-time or gap claim. Keep the compass, the optional bearing map, one lazy
   source, and "mapped buildings lie in this direction".

## Not checked

No browser tests, axe or HTML validation; no app code changed, no tests written; CORS
success, wedge count/latency and live footprint data are unverified. Numbers come from
SunCalc, the cited documents and arithmetic.

## Verdict

**Redesign.** Keep the card, the always-present compass sentence, the textual
fallback, the optional map and the cache/evidence skeleton; the solar conversion is
correct (112.1° vs the 112° fixture). But the live public-Overpass layer fails the
2026 policy before code is written, and the obstruction, gap and terrain claims assert
more than footprints, a DSM and an unknown eye height support. Replace the live query
with a bundled precomputed landmark set (or a documented opt-in/self-hosted lookup)
and downgrade all building/terrain statements to mapped-data statements, with no gap,
angle or timing claim until height, solar altitude, observer height and completeness
are known.
