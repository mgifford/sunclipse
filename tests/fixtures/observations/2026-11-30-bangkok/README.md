# Observation case: 2026-11-30 Bangkok

**Classification: suspected false positive, with incomplete supporting
meteorological data.**

This is a validation case, not a regression fixture and not proof of a general
model failure. It records what was reported, what is missing, and what cannot be
inferred.

## Supplied observation

| Item | Reported value |
| --- | --- |
| Location | Bangkok, Thailand |
| Timezone | `Asia/Bangkok` |
| Predicted score | 98/100 |
| Category | “Vivid Burn Expected” |
| Sunward horizon low cloud | 6% |
| Recommended arrival | 05:31 local |
| Estimated peak colour | 06:06–06:16 local |
| Reported “astronomical sunrise” | 06:26 local |
| Bearing | 112° ESE |
| Terrain-adjusted sunrise | 06:51 local |

The observer reported extensive visible cloud, diffuse blue illumination, no
substantial warm colour (orange/red/pink/gold), and urban buildings obstructing
parts of the horizon. Photographs were reported, including one around 06:05, but
they are **not present in this repository** and their publication is not
authorized here. No EXIF data was imported.

Contemporaneous independent weather reports indicated extensive local cloud.
Providers disagreed, and some reports were forecasts rather than observations.
Provider names and raw values were not supplied, so they are recorded as unknown.

## Missing information

The following are unavailable and must not be invented:

- exact observer coordinates;
- original Open-Meteo forecast, air-quality and corridor responses;
- selected weather model and model run time;
- exact photograph timestamps beyond the reported 06:05 example;
- camera bearing, field of view, exposure and white balance;
- cloud altitude, layer distribution and optical thickness;
- terrain slider setting used for the reported arrival/rise times;
- provider names and raw values for the independent weather reports;
- authorization to publish the photographs.

The exact coordinates matter: an IP-derived location can be many kilometres from
the observer, and the corridor sampling direction and local cloud values depend on
it.

## Consistency notes (not corrections)

- The reported 05:31 arrival is 55 minutes before the 06:26 sunrise. The current
  flat-horizon timeline uses a 45-minute arrival offset; a terrain offset of 10
  would reproduce 05:31.
- The reported 06:51 “terrain-adjusted sunrise” is 25 minutes after 06:26. The
  current code’s local-rise offset is 15 minutes plus the terrain offset; a
  terrain offset of 10 would reproduce 06:51.
- Both values are therefore consistent with the slider set to “Light Trees /
  Forest” (10), but the setting was not recorded. Do not treat that inference as
  confirmed metadata.
- “Astronomical sunrise” is the application’s label. SunCalc’s sunrise/sunset is
  the standard apparent horizon event at −0.833°, not the astronomical (−18°)
  definition. The label is inaccurate and should be fixed in the app regardless
  of this case.
- A re-run at 06:27 local on the same day (after sunrise, so the app auto-selected
  the next sunset) produced 96/100 with 9% horizon low cloud. That is a different
  time, mode and forecast, so it is not a reproduction of the supplied 98/100.
  It is recorded in `observation.json` to document score volatility, not to
  challenge the observer.

## Post-hoc same-day forecast context (not the original response)

After the observation, at about 06:40 local on 2026-11-30, a same-day Open-Meteo
retrieval for approximate Bangkok coordinates returned:

| Local hour | Total cloud | Low | Mid | High | RH | Visibility | Weather code | AOD |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 05:00 | 100% | 9% | 100% | 99% | 73% | 19.7 km | 3 | 0.21 |
| 06:00 | 100% | 1% | 34% | 100% | 73% | 19.7 km | 3 | 0.19 |
| 07:00 | 100% | 3% | 26% | 99% | 73% | 19.7 km | 3 | 0.17 |

This is **not** the original response used by the application and the coordinates
are approximate. It is recorded because it is consistent with the reported 98/100:
the current formula treats a 34% mid / 100% high average as a perfect “canvas”,
gives full aerosol credit for AOD ≈ 0.19, and does not use the 100% total cloud
cover. Applying the current formula with a 9% horizon yields approximately 98.
That is a consistency check, not proof that these were the exact inputs. It
supports the suspected mechanism — near-total high cloud scored as an ideal
illuminated canvas — but does not establish the cause or justify a Bangkok-specific
penalty. The original response, exact coordinates, cloud opacity and observed
cloud altitude are still missing.

## How this case may be used

Use it to derive **generalizable** tests and review questions:

- Does the model allow a clear distant horizon and favourable mid/high cloud to
  dominate the score while local low cloud or urban obstruction blocks the view?
- Does coverage-only data distinguish a thin, illuminated high layer from a thick,
  optically dense overcast?
- Does the UI make a categorical claim (“Vivid Burn Expected”) without calibrated
  confidence?
- Can a future diagnostic export reconstruct the original score if the raw inputs
  are retained?

Do **not**:

- hard-code a Bangkok penalty or lower scores for tropical/urban locations;
- present synthetic weather fixtures as a reproduction of this forecast;
- infer cloud altitude or camera bearing from the photographs;
- claim this single case validates or invalidates the model;
- publish the photographs without explicit authorization and EXIF removal.

## Reproduction attempts

Any future attempt must record:

- commit SHA and algorithm version;
- exact coordinates and source;
- device and location timezone;
- event type and timestamps;
- terrain/horizon setting;
- complete Open-Meteo request URLs and raw JSON;
- selected model and retrieval time;
- factor values, weights and confidence.

Without those, a score cannot be reconstructed.

## Files

- `observation.json` — structured record with explicit nulls for missing data.
- No photographs are stored here. If authorized photographs are later added, place
  them under `photographs/` with an updated manifest that records capture time,
  camera bearing (if known), EXIF-removal status, licence/permission, and a hash.
  Re-encode through a canvas or an equivalent tool to strip EXIF; do not rely on
  metadata fields alone.
