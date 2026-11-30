# Phase 3 implementation — total-cloud and visibility model

**Branch:** `phase-3/science-model`
**Base:** `fad6099` (`main` after Phase 2)
**Status:** Merged in PR #7 and deployed. Retained as the Phase 3 historical record.
**Scientific status:** Experimental heuristic. Not validated; no probability is claimed.

## What changed

### V2 assessment

The headline score now comes from `assessSky(m)` rather than the old additive
`computeScore`:

- **Total cloud (`cloud_cover`) is required and primary.** The old
  `(mid + high) / 2` canvas has been removed from the headline path.
- **Illumination potential:** high-cloud presence (capped at 60 %) plus mid-cloud
  presence.
- **Colour potential:** a clear sunward horizon, high-cloud presence and a small
  aerosol qualifier.
- **Observer visibility:** local low cloud, mid cloud, horizontal visibility,
  precipitation and WMO weather code. It soft-caps the result:
  `min(potential, 0.20 + 0.80 × visibility)`.
- **Near-total cloud** lowers the ceiling (`total ≥ 95 %` applies a 0.85 factor)
  because cloud optical thickness is unknown.
- **AOD is demoted** to a minor modifier. High AOD cannot rescue an obstructed
  local view. The 15 % weight and “sweet spot” are gone from the headline.
- **Missing essential data** (total/horizon/mid/high/local low/humidity/
  visibility) returns `null` and the existing “Insufficient data” state.

### Evidence quality

`assessSky` returns a separate `evidenceQuality` and a reason list. The UI shows
e.g.:

> Evidence quality: lower — near-total total cloud; cloud optical thickness is
> unknown; approximate IP location.

Base quality is deliberately **moderate**, not “high”, because the model is
heuristic. Near-total cloud, missing aerosol/weather fields, approximate IP
location, coarse accuracy or missing corridor samples lower it. It is never
presented as a probability.

### Inputs and API

- Open-Meteo main request now includes `precipitation` and `weather_code`.
- The atmospheric data grid shows precipitation and a weather-code label.
- Layer labels use Open-Meteo’s definitions: mid 3–8 km, high >8 km.
- V1 remains available as `computeScoreV1(m)` for offline comparison; the
  headline path does not use it.

## Tests

`npm test`: **19 passed**. New coverage:

- local obstruction soft-caps the v2 score (100 % local low cloud → below 45);
- near-total cloud lowers evidence quality and names optical thickness;
- precipitation/weather fields are present in fixtures;
- all earlier Phase 1/2 regressions continue to pass.

`npm run validate:html`: passes.

Manual local Chrome smoke test against live Open-Meteo: score 60/100 “Mixed
colour potential”, evidence moderate (approximate IP), precipitation 0.2 mm,
weather “rain”, total cloud 77 %, no console errors.

## Deployment verification

- PR #7 merged as `4cf852b16b9fe79bee67b73d0c228bdfd3ab4736`.
- GitHub Actions deploy run `46337791158` completed successfully.
- Pages `build_type: workflow`; HTTPS enforced.
- Live page is <https://mgifford.github.io/sunclipse/>.
- Live smoke test: no console errors; score 60/100 “Mixed colour potential”;
  evidence moderate (approximate IP); precipitation 0.2 mm, weather “rain”,
  total cloud 77%.

## Remaining scientific limitations

- The model is still a heuristic; no empirical calibration or ordinal validation.
- Cloud optical thickness, cloud-top height and layer overlap are unavailable.
- The “peak colour” windows are still fixed offsets; Earth-shadow/cloud-height
  windows are not yet implemented.
- AOD remains coarse (CAMS ~11 km Europe / ~45 km global) and cannot identify
  aerosol type or absorption.
- Observer obstruction is approximated via local low/mid cloud, visibility,
  precipitation and weather code, not a true horizon mask.
- No per-event quality in the 72-hour list; no diagnostics export.
- No manual screen-reader or cross-browser testing yet.
