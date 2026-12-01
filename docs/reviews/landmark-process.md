# Landmark guidance — process review and record

**Date:** 2026-12-01
**Feature commit:** `a7c4651` (`Add optional OSM landmark guidance`)
**Branch:** `main`, pushed to `origin/main` after this record was written.
**Scope:** process record for the automatic landmark-guidance work: what was
reviewed, what changed because of it, what was verified, what remains uncertain,
and how the work was closed out.

This is a process review, not a scientific validation report. The methodology
and limitations are in [`docs/landmarks.md`](../landmarks.md); the independent
reviews and reconciliation are in this directory.

## 1. Sequence

1. **Reconnaissance.** Read `README.md`, `index.html`, the existing Playwright
   suite, the deploy workflows and the Bangkok observation fixture. Measured a
   full-circle Overpass `around:1500` count near Lumphini Park: 5,276 building
   elements and 46.6 s, followed by a 502 “at capacity”. That measurement
   changed the query design before any implementation.
2. **Proposal.** Wrote `landmark-guidance-proposal.md` with the proposed query,
   geometry, height model, uncertainty handling, terrain approach, privacy,
   accessibility, caching and test plan. No application code was changed.
3. **Independent review.** Obtained three reviews before implementation:
   - an isolated geospatial/data reviewer (same model family as the lead);
   - an isolated UX/privacy/accessibility/sustainability reviewer (same model
     family as the lead);
   - a genuinely cross-family `openai/gpt-oss-120b` review through the Hugging
     Face Inference Providers API, given the proposal and current-code excerpts
     but not the other reviews.
   No review result was invented. The reports are committed verbatim, with
   model/access headers.
4. **Reconciliation.** Recorded every material finding and whether it was
   adopted, corrected or rejected. The design changed substantially:
   - removed the 5 km tall-tower and 10 km named-peak queries;
   - switched from `out tags geom` to `out body geom` for relation roles;
   - added truncation, `remark`, element-limit and byte-cap detection;
   - made obstruction height- and solar-altitude-aware;
   - tightened gap claims to require complete data and known edges;
   - treated Copernicus GLO-90 as a surface model, suppressed flat terrain;
   - added coarse-location gating and per-browser request budgets;
   - gated the first coordinate transfer on a user gesture and idle time;
   - added a visible text alternative and reduced-motion handling for the map;
   - added a global Playwright route guard so tests cannot call live services.
5. **Implementation.** Added `src/landmarks.js` (pure ES module) and integrated a
   non-blocking “Where to look” card plus an optional Leaflet map. The compass
   sentence is rendered immediately; geography starts in idle time and never
   blocks weather, the countdown or the score.
6. **Verification.** Added deterministic unit tests and browser regressions,
   ran HTML validation, real Chrome smoke tests at desktop and mobile widths,
   and checked the real Leaflet map with OSM tiles. The full test results are in
   §4.
7. **Real-data validation.** Retrieved actual OSM building geometry for the
   Lumphini area through the official OSM API (the public Overpass instance was
   at capacity/TLS-unavailable), parsed it through the production module, and
   verified candidate names and bearings from a **public park reference point**,
   not the observer’s coordinates. No camera bearing or capture time was
   invented. See `bangkok-validation.md`.
8. **Publication.** Wrote `docs/landmarks.md` (methodology, limitations,
   performance, tests), `docs/releases/phase-4.md`, the Bangkok validation, and
   updated README, CI, deploy smoke test and attribution. Committed and pushed
   `main`.

## 2. What the review process caught

The reviews were not ceremonial. The following changes trace directly to them:

- **The public Overpass instance cannot be a dependency.** The 46.6 s
  full-circle count and the wiki’s aggregate website limit forced a bounded
  wedge, a much smaller element/byte cap, a cache, a daily budget, a cooldown
  and a compass fallback. A “redesign” verdict was accepted in substance even
  though the feature still uses a live lookup.
- **Partial responses were invisible.** A server timeout can return HTTP 200
  with a `remark` and partial elements. The parser now treats that as partial
  and forbids gap/“no obstruction” claims.
- **`out tags geom` is not enough for multipolygons.** Relation member roles are
  needed. The query now uses `out body geom`.
- **A 2-D ray hit is not obstruction.** Known/estimated top angles are compared
  with the apparent solar top; unknown height is a separate qualitative state.
- **Gap wording was too strong.** A gap now needs complete data, known edges, no
  unknown-height footprint in the gap, a minimum width and a sampled Sun above
  both tops.
- **GLO-90 is a surface model.** Terrain is labelled as surface elevation,
  sampled across the actual solar window, and suppressed below 0.5°.
- **Location uncertainty matters.** A 46 m fix can move a nearby building by
  several degrees; side claims require distance ≥ 5 × accuracy and a coarse fix
  gets only a broad direction.
- **The forecast must not wait.** Geography starts in idle time after a user
  gesture; the card shows the compass immediately.
- **The browser tests would have called live APIs.** A global route guard for
  Overpass and elevation now makes the suite deterministic.
- **The map needed a real text alternative and reduced motion.** The visible
  list precedes the map, the section is labelled, controls are 44 px and
  Leaflet animations are disabled under reduced motion.
- **Undocumented coordinate transfer.** The card, README and methodology now
  disclose the recipients, rounding, cache keys and the fact that rounding is
  not anonymisation.

The engineering review also caught issues the independent reviews did not:

- a stale-cache refresh was still reported as `partial` after a successful
  refetch (caught by the new TTL test);
- a total Overpass failure did not need a second elevation request;
- the side sentence originally read “just to your left ‘Name’” instead of “just
  to the left of ‘Name’”;
- OSM names were interpolated into Leaflet popups as HTML; they are now escaped;
- `building:part` handling could inflate a parent ring; parts are separate
  prisms and parent height is not raised to the tallest part;
- an empty reserved `min-height` left a visible blank gap in the common
  one-line case and was removed.

## 3. Verification record

Commands and results at the feature commit:

| Check | Result |
| --- | --- |
| `npm run validate:html` | passes |
| `npm run test:unit` | 42 passed (Node built-in runner, no live APIs) |
| `npm test` | 32 passed (23 existing + 9 landmark regressions) |
| Desktop Chrome smoke (1280×900) | no console errors; no horizontal overflow |
| Mobile Chrome smoke (390×844) | no console errors; no horizontal overflow |
| Real Leaflet map | OSM attribution, 44×44 px zoom controls, visible text list |
| Real Bangkok OSM extract | 358 building elements parsed; candidate names/bearings verified |
| `git diff --check` | clean before commit |

The browser suite mocks weather, air quality, IP, geocoding, place lookup,
Overpass and elevation. The global `test.beforeEach` guard means a new test that
forgets a geography mock fails closed rather than reaching a live service.

## 4. Measured costs

At the feature commit:

- `src/landmarks.js`: 74,739 bytes raw / 19,973 bytes gzip.
- `index.html`: 148,122 bytes raw / 38,179 bytes gzip; the feature adds about
  22.5 KB raw to the pre-feature 125,605-byte file.
- Real Bangkok payload: 234,581 bytes for 358 features; simplified cache about
  203 KB.
- Parse: 4.4 ms cold / 1.7 ms average; full alignment and guidance about 5.1 ms
  in Node 24 on the development workstation.
- No new runtime dependencies; no build step; Leaflet remains lazy.

These are desktop measurements, not a mobile benchmark. A throttled mobile trace
is still a sensible next step.

## 5. Residual uncertainty and honest gaps

- **Public Overpass capacity.** The full 1.5 km wedge latency and payload were
  not measured because the public instances were at capacity or dropping TLS
  connections. A small `out body geom` query was validated on a public mirror,
  and the official OSM API supplied the Bangkok geometry. The feature is
  best-effort; a high-traffic deployment should self-host or use a paid
  instance.
- **Observer height.** Buildings are evaluated at ground level + 1.7 m. An
  11th-floor observer sees building tops at smaller angles; the card says the
  guidance is from ground level, and no obstruction clock time is given.
- **OSM completeness.** Trees, walls, temporary structures and unmapped
  buildings are absent. OSM heights are incomplete and sometimes wrong.
- **Terrain.** GLO-90 is a 90 m surface model, not a local horizon mask. Named
  peaks/islands/headlands were investigated but not shipped.
- **Bangkok photographs.** The camera bearing, field of view and capture times
  are unavailable and were not invented. The validation uses a public park
  reference point and verifies mapped names/bearings, not photograph alignment.
- **Calibration and AT.** No empirical calibration of the landmark wording or
  the atmospheric score is claimed. No manual screen-reader or cross-browser
  audit was run for this feature.
- **Network dependency.** A future change to Overpass’s availability, policy or
  CORS behaviour can remove the enhancement; the compass fallback remains.

## 6. Process lessons

1. **Review before code was worth the time.** The full-circle query, the
   truncation gap, the `out body geom` requirement and the gap overclaim would
   all have been expensive to discover after implementation.
2. **A public query service is a product constraint, not an implementation
   detail.** Bound the area, cache, budget, fail closed and document the
   limitation.
3. **Use both synthetic and real data.** Synthetic tests make the geometry
   deterministic; a real OSM extract catches parser assumptions that synthetic
   rings do not.
4. **Guard optional network features in tests.** A global route guard is cheap
   and prevents accidental live calls in future tests.
5. **Keep atmospheric quality and local obstruction separate.** The score is
   about cloud and light; the landmark card is about mapped geometry. The
   browser test compares the score with and without geography.
6. **Record disagreements.** The reconciliation is more useful than a list of
   accepted suggestions; it shows which review advice was rejected and why.
7. **Do not reserve blank layout space.** A min-height intended to avoid reflow
   looked worse than the small reflow it prevented. The additive text approach
   is honest and visually cleaner.
8. **Escape untrusted map data.** OSM names are user-generated and must be
   treated as text, not HTML.

## 7. Close-out

- Working tree clean at commit `a7c4651`.
- `main` pushed to `origin/main`.
- CI runs HTML validation, the unit suite and the browser suite before deploy.
- The deploy smoke test checks both `index.html` and the optional
  `src/landmarks.js`.
- Temporary test artifacts are ignored (`test-results/`, `playwright-report/`);
  no scratch files were added to the repository.
