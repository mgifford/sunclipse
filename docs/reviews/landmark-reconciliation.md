# Landmark guidance — independent review reconciliation

**Date:** 2026-12-01
**Proposal reviewed:** `docs/reviews/landmark-guidance-proposal.md`
**Reviews:**

- `docs/reviews/landmark-review-geospatial.md` — geo-reviewer, isolated
  DeepSeek-V4.1-Flash subagent, same model family as the lead.
- `docs/reviews/landmark-review-ux.md` — ux-reviewer, isolated
  DeepSeek-V4.1-Flash subagent, same model family as the lead.
- `docs/reviews/landmark-review-cross-family.md` — `openai/gpt-oss-120b` via
  Hugging Face Inference Providers, a genuinely different model family, isolated
  prompt with the proposal and current-code excerpts, no access to the other
  reviews.

These are LLM reviews, not scientific validation. Findings were checked against
the code, Overpass documentation, and a small live OpenStreetMap extract. Where
a reviewer's fact or correction was wrong, that is recorded rather than silently
accepted.

## Verdicts

| Reviewer | Verdict |
| --- | --- |
| Cross-family (`gpt-oss-120b`) | Implement with corrections |
| Geospatial (same family) | Redesign the live public-Overpass layer |
| UX / privacy / sustainability (same family) | Implement with corrections |

The lead accepts **implement with substantial corrections**. The feature is
reduced in scope and made best-effort. The "redesign" verdict is addressed by
removing the 5 km/10 km full-circle queries, cutting the request size, adding a
per-browser budget, and treating the public instance as an optional degraded
path rather than a dependency.

## Findings that changed the design

### 1. Public Overpass cannot be a promise (critical)

The OSM wiki's Overpass API page states that on the main instance a website's
usage counts towards the sum of all its users: under 100 queries and 10 MB/day
for regular use. The proposal's own full-circle count took 46.6 s and the next
request was refused with 502. A worldwide static page cannot guarantee a live
public Overpass lookup.

**Decision:** keep a live lookup as a best-effort optional enhancement, but:

- one bounded wedge query per location, not a full circle;
- 1.5 km radius, 18° half-width (not 20°), arc vertices at 5°;
- `[timeout:15]`, client abort at 18 s, `out body geom 900`;
- 2 MB response cap; `remark` and element-count truncation detection;
- 7-day cache, one in-flight request, no retry loop;
- 3 Overpass requests per browser per day, stored locally;
- 10-minute failure cooldown;
- no requests while the tab is hidden or before the user has interacted with
  the page;
- graceful compass fallback and a visible data-unavailable note;
- documentation that a high-traffic deployment should self-host or use a paid
  Overpass instance.

The 5 km tall-tower query and the 10 km named-peak query are **removed**. Named
terrain is investigated but not shipped (see §6).

### 2. Partial responses were invisible (critical/high)

A server timeout returns HTTP 200 with a `remark` and partial elements. Checking
only HTTP status would let a partial result produce "no mapped building
intersects" or a clear-gap claim.

**Decision:** every 200 is inspected for `remark`, `elements.length >= limit`,
and payload bytes over 2 MB. Any of these sets `partial: true`; partial data
forbids clear-gap, "no obstruction" and precise side claims. The card says the
data may be incomplete.

### 3. `out tags geom` loses relation roles (high)

The QL reference does not guarantee member type/role with `out tags`; multipolygon
assembly needs roles.

**Decision:** use `out body geom`; parse only `type=multipolygon` building
relations, roles `outer`/`inner`; also fetch `building:part` ways. `type=building`
relations are ignored for geometry (documented).

### 4. Obstruction was decoupled from height and solar altitude (high)

A 3 m shed at 200 m subtends about 0.29° and does not block the solar disc; a
30 m building at 1 km subtends 1.6° and does. A 2-D ray hit alone cannot say
"may hide the Sun".

**Decision:** three distinct statements:

- **Known/estimated height, apparent top above the sampled solar altitude +
  solar radius:** "may hide the Sun" (still "may").
- **Known height below the Sun:** "mapped buildings are low in this direction;
  the Sun is above their mapped tops" (data statement).
- **Unknown height:** "mapped buildings with no recorded height lie in this
  direction; they may hide the Sun." No angle, no timing.
- **No mapped footprint:** only "no mapped building footprint in our sample
  intersects this direction", with trees/walls/unmapped structures explicitly
  excluded.

`building:levels` is multiplied by 3.0 m (central estimate, marked `estimated`;
2.8–4.0 m range documented). Missing height is never 0.

### 5. Gap claims were too strong (high)

An angular gap between footprints is not open sky. Courtyards, holes, walls,
trees, unmapped buildings and buildings beyond the radius can fill it.

**Decision:** a gap is called "possible" unless all of these hold:

- data is complete (no truncation/timeout);
- both edges are named or height-known footprints;
- no unknown-height footprint overlaps the gap;
- gap width ≥ 1.5°;
- at least one sampled solar position has azimuth inside the gap and apparent
  altitude above both edge tops plus 0.5°.

Otherwise the wording is "the map shows a gap between X and Y, but trees, walls,
unmapped or height-unknown buildings may still block the Sun." Never "the Sun
will appear".

### 6. Terrain data is a surface model (high)

Copernicus DEM GLO-90 is a digital surface model: it includes buildings and
vegetation. 90 m cells cannot resolve a local horizon mask. The ±3° transects
were too narrow for high-latitude azimuth swings. The 10 km peak query was too
heavy.

**Decision:** use Open-Meteo's Elevation API (Copernicus GLO-90) with five rays
across the actual viewing window and 10 distances from 0.3 km to 8 km (≤ 50
points, one request). Apply curvature and standard refraction; assume a 1.7 m
eye height at mapped ground level. Call it "surface elevation (includes
buildings and vegetation)". Suppress terrain text below 0.5°; Bangkok is flat
and gets no terrain sentence. No named peaks/islands/headlands: the investigation
found that a second spatial query plus DEM-to-name association is not reliable
enough for an optional feature. This is documented as a limitation, not hidden.
The elevation request is independent; failure removes only terrain text.

### 7. Location uncertainty and coarse fixes (high)

`atan(accuracy/distance)` is a first-order estimate. At 46 m and 350 m it is
7.5°, so "just to the right" is not resolvable. IP locations can be kilometres
off; search results are place centroids.

**Decision:** use an effective accuracy: reported browser accuracy, else 3000 m
for IP, 1000 m for search, 500 m for unknown. Side/gap claims require
`distance ≥ 5 × effective accuracy` and an accuracy better than 250 m.
Otherwise use "in the direction of". A coarse fix never produces a side claim,
a gap claim or an obstruction angle. The map's accuracy circle uses the same
value and is labelled as an estimate, not a probability.

4 decimal places (~11 m) is described as **precision control, not
anonymisation**. Coarse locations are sent at 3 decimal places (~110 m).

### 8. Forecast could be delayed / layout shifted (high)

Parallel fetching alone does not protect the first paint; localStorage JSON
parsing and the card expansion can also shift layout.

**Decision:** the geographic lookup starts in `requestIdleCallback` (2 s timeout)
after the solar card and forecast have painted. The where-card starts with the
compass sentence; landmark text is additive and can make that card grow by a few
lines, but the score, forecast and timeline are not re-rendered or delayed by
geography. (A reserved min-height was tried and removed because it left a
visible blank gap in the common one-line case.) The request uses normal `fetch`
but is never awaited by weather. Cache reads are deferred to the idle callback.

### 9. Privacy and consent (high)

Auto-GPS on page load can send a home coordinate before disclosure.

**Decision:** the first geographic request waits for `navigator.userActivation`
(or any first pointer/key event) and skips when the tab is hidden. The card
discloses the recipient, the rounded coordinates, the purpose, the cache key and
that the compass works without it. No separate consent dialog is added (that
would be new mandatory UI); the disclosure sits next to the guidance and in the
README. Clearing site data removes the cache. This is a compromise: the UX
reviewer preferred explicit opt-in; the feature request forbids additional
configuration, so disclosure + user-activation + budget is the adopted middle
ground.

### 10. Accessibility and duplication (high/medium)

The compass was already printed in three places; a fourth copy below the fold
would add noise. A live region repeating the whole card would double-announce.
`aria-describedby` alone is not a map alternative. Leaflet animations ignore
reduced motion by default.

**Decision:** move the new card directly after the score and before the timeline;
remove the compass suffix from the timeline rows (the card and data grid keep
the direction); the card is a normal paragraph plus a visible structured list.
One stable visually-hidden `role="status"` announces a single short sentence
once per location epoch. The map has a visible "Viewing direction as text"
heading and list **before** the map, `role="region"` +
`aria-labelledby`, `aria-describedby` only for instructions, a note that the map
is optional, 44 px controls (shared selector), and Leaflet zoom/fade/marker
animations disabled under `prefers-reduced-motion`. Focus stays on the toggle.

### 11. Test plan would have called live APIs (high)

Existing tests mock only weather, AQ, IP, geocoding and place lookup. Once
geography auto-starts, every location test would hit Overpass/elevation.

**Decision:** a global Playwright route guard fulfils Overpass and elevation
with deterministic fixtures by default; tests that need failure/timeout override
it. Unit tests use Node's built-in runner and import the pure module; no live
API is used. The browser app loads the module with a dynamic `import()`, so the
no-build static deployment is preserved and `file://`/module failure degrades to
compass-only.

The test list is extended with: user-activation gate, daily budget, byte cap,
truncation, stale epoch A→B, independent Overpass/elevation failure, coarse IP,
cache TTL/eviction/quota, score unchanged with/without geography, reduced
motion, map text alternative, 44 px controls, and no requests on countdown or
hidden tab.

### 12. Wording corrections

- Event-aware "around sunsight" / "around sunclipse", never "after sunrise" for
  a sunset.
- Distances are approximate and rounded ("about 850 m").
- Left/right always says "facing the Sun".
- The score card remains about cloud/light; a note says the obstruction
  qualifier is about mapped buildings, not the atmospheric score.
- "Best available guidance" instead of "reliable".
- No "Building A"/"Building B" placeholders in user-facing text; unnamed
  footprints are never named.
- Maximum three named landmarks total, and only when each earns its place.

## Findings not adopted

| Finding | Why not adopted |
| --- | --- |
| Geospatial reviewer: "redesign — bundle a precomputed dataset or require a self-hosted endpoint." | A worldwide location-aware app cannot bundle global building geometry, and the feature request explicitly asks for Overpass usage. The live path is now bounded, cached, budgeted and optional; a high-traffic deployment recommendation is documented. |
| Geospatial reviewer: "drop `building:part`/multipolygon assembly." | These are explicitly required by the feature request and have deterministic unit tests. They are implemented in the pure module; complexity is contained. |
| Geospatial reviewer: "drop the optional map." | The feature request asks for an optional map if lightweight. Reusing Leaflet's existing lazy loader and SRI-pinned CDN is lightweight; it is behind a button and has a text alternative. |
| Cross-family reviewer: "add `mailto:` contact in the query comment." | Overpass QL comments with contact details are not a browser `User-Agent`; the browser sends the site `Referer`, which identifies the app. A personal email would add a privacy cost without changing the server's view. Documented instead. |
| Cross-family reviewer: "use `aria-live="assertive"`." | Assertive would interrupt the user for an optional enhancement. A single polite status sentence is appropriate for WCAG 2.2 and avoids duplicate announcements. |
| Cross-family reviewer: "cache buildings 24 h." | Building footprints change slowly; 7 days cuts public-server load substantially. The card shows the retrieval date and the cache can be cleared by the user; a manual Retry is not added (it would be new configuration). |
| Cross-family reviewer: "split tall-tower query into a second request." | Removed entirely; the second request contradicts the load reduction. |
| UX reviewer: "explicit opt-in for coordinates." | The feature request forbids additional configuration and asks for automatic guidance. User-activation gating, coarse-location gating, a per-browser budget, rounding and disclosure are the adopted mitigations. This is a documented disagreement. |
| UX reviewer: "drop the second map, use the existing map overlay." | The satellite map is about cloud; mixing building footprints and a solar wedge into it would complicate an existing optional tool. A second lazily-loaded map with a text alternative is clearer and costs nothing until opened. |
| Geospatial reviewer: "ignore holes when ray-casting." | Wrong: a ray through a courtyard does not hit the building. Holes are subtracted; the unit tests cover a multipolygon courtyard. |
| Geospatial reviewer: "use a library / convex decomposition." | A pure 100-line circular-interval and ray-casting implementation is sufficient, testable and lighter than a dependency. Concavity is handled by per-edge/ray tests. |
| Cross-family reviewer: "log parse time to console in dev mode." | No dev/prod mode exists, and console logging is not a user-facing performance report. Timings are measured in tests and published in the methodology instead. |

## Remaining uncertainties

- The public Overpass instance may be unavailable for long periods; the feature
  is best-effort by design.
- OSM building heights and levels are incomplete and sometimes wrong; a height
  is evidence, not truth.
- OSM footprint position error is not published per object; the app does not
  quantify it.
- Trees, walls, temporary structures and unmapped buildings are not in the
  analysis.
- The DEM is a 90 m surface model; it cannot resolve a local horizon.
- No manual screen-reader or real-device test was run for this feature.
- The Bangkok photographs and exact observer coordinates remain unavailable; the
  validation uses a public park reference point and verifies candidate names and
  bearings only.

## Gate decision

- [x] Proposal written before implementation.
- [x] Independent reviews obtained (two isolated subagents, one cross-family
      model; model names recorded).
- [x] Findings checked; corrections and disagreements documented.
- [x] Implementation scope reduced and bounded.
- [ ] Implementation and tests complete (this document is updated with results).

---

## Implementation outcome (added after coding)

**Status:** implemented, tested and documented. No atmospheric score, solar time
or timeline offset was changed.

### What shipped versus the proposal

| Proposal | Shipped |
| --- | --- |
| 1.5 km, 20° half-width, 3000 elements | 1.5 km, 18° half-width, `out body geom 900`, 15 s server / 18 s client, 2 MB cap |
| 5 km tall-tower query | removed |
| 10 km named-peak query | removed; terrain is a DEM transect, named terrain documented as not shipped |
| `out tags geom` | `out body geom` (relation roles required) |
| `building:levels × 3.2 m` | × 3.0 m, marked estimated; 2.8–4.0 m range documented |
| subtract holes from the silhouette | holes are respected by point-in-polygon/ray casting but **not** subtracted from the obstruction silhouette; a closed courtyard is still reached through the facade |
| obstruction from a 2-D ray | known/estimated top angle compared with the apparent solar top; unknown height is a separate qualitative state |
| gap from an interval gap | credible gap requires complete data, known edges, no unknown height in the gap, ≥1.5°, and a sampled Sun above both tops |
| one module with a test runner | one pure `src/landmarks.js`, native module script, Node `--test` |
| automatic lookup | lookup after a user gesture + idle; auto-granted GPS on page load does not send a coordinate before interaction |
| full cache | location + radius + coverage arcs; 7-day buildings, 30-day DEM, 3 places, 1.5 MB target, 3 requests/day/browser, 10-minute failure cooldown |

### Verification results

- `npm run test:unit`: **42 passed** (Node built-in runner, mocked fetch/storage,
  no live APIs).
- `npm test`: **32 passed** (23 existing + 9 landmark browser regressions; global
  Overpass/elevation route guard).
- `npm run validate:html`: passes.
- Real Chrome smoke tests at 1280×900 and 390×844: no console errors, no
  horizontal overflow.
- Real Leaflet map: OSM attribution, 44×44 px zoom controls, visible text list,
  no page errors.
- Real Bangkok OSM geometry: 358 building elements parsed from the official OSM
  API; candidate names and bearings verified from a public park reference point
  (`docs/reviews/bangkok-validation.md`).
- Public Overpass main instance was at capacity/TLS-unavailable during
  validation; a small `out body geom` query was validated on a public mirror.
  The full 1.5 km latency and payload were not measured, and that is recorded as
  a limitation rather than estimated.
- Performance: module 18.9 KB gzip; real payload 234.6 KB; simplified cache
  ~203 KB; parse 1.7 ms average / 4.4 ms cold; alignment ~5.1 ms (Node 24,
  development workstation). No new runtime dependencies.

### Reviewer findings left open or qualified

- **Public Overpass aggregate policy** remains a real constraint. The feature is
  best-effort and low-volume; a high-traffic deployment should self-host or use
  a paid instance. This is documented in `docs/landmarks.md`.
- **No empirical calibration** of landmark wording or the atmospheric score.
- **No manual screen-reader or cross-browser audit** was run for this feature.
- **Observer height**: buildings are evaluated at ground level + 1.7 m; an
  upper-floor view is not modelled, and the card says so.
- **Named terrain** (peaks/islands/headlands) is investigated but not shipped;
  the reasoning and the DEM alternative are documented.
- **Bangkok photographs** remain unusable for alignment without camera bearing
  and timestamps; nothing was invented.

### Gate decision (final)

- [x] Proposal written before implementation.
- [x] Independent reviews obtained (two isolated subagents, one cross-family
      model; model names recorded).
- [x] Findings checked; corrections and disagreements documented.
- [x] Implementation scope reduced and bounded.
- [x] Implementation and tests complete.
- [x] Methodology, limitations, review findings, test results and performance
      implications published (`docs/landmarks.md`, `docs/releases/phase-4.md`,
      `docs/reviews/bangkok-validation.md`, `docs/reviews/landmark-process.md`,
      README).
