# Phase 4 — optional landmark guidance

**Date:** 2026-12-01
**Status:** implemented; independent review gate completed before code.
**Scientific status:** mapped-data guidance, not a visibility prediction. The
atmospheric score is unchanged.

## What changed

### User-facing

- A new **Where to look** card sits directly after the score and before the
  timeline. It always starts with the existing compass sentence:
  “Look ESE (112°).”
- When reliable OSM data is available it adds at most three named landmarks:
  “just to the right of”, “between”, “across the Sun's direction”, or “in the
  direction of” when the location is too coarse for a side claim.
- A separate obstruction sentence distinguishes:
  - known-height buildings that may hide the Sun;
  - mapped buildings whose tops are below the Sun;
  - buildings with no recorded height;
  - no mapped footprint on the sampled sightline.
- A terrain sentence appears only when the 90 m surface model shows a rise of at
  least 0.5°; flat places such as Bangkok get no terrain paragraph.
- An optional **Show viewing-direction map** button opens a lazily loaded
  OpenStreetMap map with the observer, accuracy circle, solar wedge, named
  landmarks and relevant footprints. A visible text list is the accessible
  equivalent; Leaflet and tiles load only on request.
- No mandatory floor, elevation or configuration input was added.
- The compass suffix was removed from the timeline rows to avoid repeating the
  direction in four places. The timeline’s Local Rise/Dip is now labelled as a
  fixed-offset terrain-slider estimate, not a building prediction.

### Data and algorithm

- `src/landmarks.js` is a new pure ES module with no DOM or network dependency at
  import time. The browser loads it with a native module script; Node tests
  import it directly.
- One bounded Overpass wedge (1.5 km, ±18°, arc vertices every 5°,
  `out body geom 900`, 15 s server timeout, 18 s client abort, 2 MB cap).
- Multipolygon assembly with split outer ways and inner rings; `building:part`
  parts; `height`, `min_height`, `building:levels` (3.0 m central estimate);
  missing height is unknown, never zero.
- Edge/ray geometry handles concavity, holes, overlapping footprints, bearings
  crossing north, and an observer inside a building.
- Solar sampling every 5 minutes across the actual timeline window, not only the
  event instant.
- Location uncertainty is propagated: side claims require effective accuracy
  ≤ 250 m and distance ≥ 5 × accuracy; coarse IP/search points get a broad
  direction only.
- Gap claims require complete data, height-known edges, no unknown-height
  footprint in the gap, ≥ 1.5° width, and a sampled Sun above both edge tops.
- Terrain uses Copernicus DEM GLO-90 via Open-Meteo: 51 points, five rays across
  the solar window, curvature and standard refraction, 1.7 m eye height, 0.5°
  reporting threshold.
- Named peaks, islands and headlands were investigated but not shipped; the
  reasons are in `docs/landmarks.md`.

### Caching, load and privacy

- Cache is independent of weather: 7 days for buildings, 30 days for DEM,
  keyed by rounded location + radius + coverage arcs. Sunrise/sunset reuse the
  cache when the coverage covers the new sweep; opposite bearings need one
  additional wedge.
- Three Overpass requests per browser per day; one in flight; ten-minute failure
  cooldown; no retry loop; no request on countdown, map open, score render or
  terrain-slider move.
- The lookup waits for a user gesture and idle time; an auto-granted browser
  location does not send a coordinate before interaction.
- Coordinates are rounded to 4 dp (~11 m) for a browser fix and 3 dp (~110 m)
  for IP/search. This is precision control, not anonymisation. The disclosure
  and cache details are in the card, README and methodology.

## Files

- `index.html` — markup, styles, orchestration and the optional map.
- `src/landmarks.js` — pure geometry, Overpass parsing, landmark selection,
  terrain analysis, cache/budget, guidance text.
- `tests/unit/landmarks.test.js` — 42 deterministic tests.
- `tests/browser/critical.spec.js` — 32 tests, including nine new landmark
  regressions and a global route guard for Overpass/elevation.
- `package.json`, `.github/workflows/ci.yml`, `.github/workflows/deploy.yml` —
  `test:unit` added before the browser suite.
- `docs/landmarks.md` — methodology, limitations, performance, test results.
- `docs/reviews/landmark-guidance-proposal.md` — design reviewed before coding.
- `docs/reviews/landmark-review-geospatial.md`,
  `landmark-review-ux.md`, `landmark-review-cross-family.md` — independent
  reviews.
- `docs/reviews/landmark-reconciliation.md` — findings, corrections and
  disagreements.
- `docs/reviews/bangkok-validation.md` — real OSM geometry check at a public
  reference point.
- `docs/reviews/landmark-process.md` — process review and close-out record.

## Verification

- `npm run test:unit`: **42 passed**.
- `npm test`: **32 passed** (23 existing + 9 landmark).
- `npm run validate:html`: passes.
- Real Chrome smoke tests at 1280×900 and 390×844: no console errors, no
  horizontal overflow.
- Real Leaflet map check in Chrome: OSM attribution present, 44×44 px zoom
  controls, visible text alternative.
- Real Bangkok OSM geometry: 358 building elements parsed; candidate names and
  bearings verified from a public park reference point; The Prelude, One
  Bangkok at 112°/~800 m; Site Office One Bangkok at 108°/~930 m; Forum at
  117°/~790 m.
- Public Overpass main instance was at capacity/TLS-unavailable during
  validation; the full 1.5 km wedge latency was not measured. The query syntax
  was validated on a public mirror with a small wedge, and the official OSM API
  supplied the geometry.

## Performance

- `src/landmarks.js`: 74,739 bytes raw, 19,973 bytes gzip.
- Real Bangkok payload: 234,581 bytes, 358 features; simplified cache ~203 KB.
- Parse: 4.4 ms cold, 1.7 ms average; full alignment/guidance ~5.1 ms
  (Node 24, development workstation).
- No new runtime dependencies; no build step; map remains lazy.
- See `docs/landmarks.md` §12 for the measurement table and caveats.

## Not changed

- The atmospheric score, bands, evidence-quality rubric and `assessSky` are
  untouched.
- Astronomical event times and the viewing timeline offsets are unchanged.
- Urban locations do not receive a score penalty.
- No analytics, account, telemetry or upload was added.

## Known limitations

- Mapped data is not confirmed visibility; trees, walls, temporary and unmapped
  structures are absent.
- OSM heights are incomplete and sometimes wrong.
- The observer is assumed outdoors at ground level + 1.7 m; an upper-floor view
  is not modelled. Building coverage may be overstated from a high floor.
- The 90 m Copernicus surface model cannot resolve a local horizon.
- Public Overpass is best-effort and may be unavailable; a high-traffic
  deployment should self-host or use a paid instance.
- The Bangkok photographs' camera bearing/timestamps are unknown; no alignment
  is claimed beyond the verified mapped bearings.
- No manual screen-reader or cross-browser audit was run for this feature.

## Deployment

The existing GitHub Actions workflow already copies `src/` when present, so the
module is published beside `index.html` with no workflow change beyond the unit
test step. The site remains a static GitHub Pages deployment.
