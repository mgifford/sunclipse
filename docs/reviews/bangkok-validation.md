# Bangkok validation — real OpenStreetMap geometry

**Case:** 2026-11-30 Bangkok observation (11th floor, Lumphini).
**Purpose:** Verify that the landmark pipeline retrieves real OSM building
geometry, that candidate names and bearings are plausible, and that the
guidance does not invent camera bearings, timestamps or visibility.
**Status:** validation of mapped data and algorithm behaviour. Not a
confirmation of the reported photograph alignment or of the atmospheric score.

## 1. Coordinates used

The observer’s exact coordinates are not in the repository and are not
published here. The validation uses a **public park reference point**:

- Latitude 13.7317, longitude 100.5415 (Lumphini Park area, Bangkok).
- This is a convenient public point, not the observer’s building, floor or
  window.

An illustrative browser accuracy of 46 m is used when producing the example
guidance. That number is **not** the observer’s reported accuracy and must not
be read as metadata from the observation.

## 2. Data actually retrieved

On 2026-12-01 the public Overpass main instance was intermittently unavailable
(TLS errors and `502 at capacity`). The geometry was therefore retrieved from
the official OpenStreetMap API, which serves the same OSM data:

- `GET https://api.openstreetmap.org/api/0.6/map?bbox=100.5478,13.7237,100.5558,13.7317`
  — the ESE sector of the park, 1,177 ways and 125 relations, 3,086,919 bytes.
- A second small bbox around the park itself was used to sanity-check the park
  and nearby names.

The extracted building elements were converted to an Overpass-like
`out body geom` payload and passed through the production
`src/landmarks.js` parser and analyser. The payload contained:

- 358 building elements (355 ways, 3 multipolygon relations, 1 `building:part`);
- 234,581 bytes;
- no invented features or heights.

A short `out body geom` query with the exact production syntax was also run
against a public Overpass mirror and parsed successfully. The full 1.5 km wedge
could not be measured on 2026-12-01 because the public instances were at
capacity; this is recorded as a limitation, not hidden.

## 3. Solar event

Using the public park point and the reported date:

- Apparent sunrise: 2026-11-30 06:26 local (23:26 UTC).
- Solar bearing at the apparent horizon: **112.2° ESE**.
- This matches the reported application bearing of **112° ESE** in the
  observation record.

The analysis was run in sunrise mode with a viewing window of about 05:36–06:56
local. The Sun’s azimuth across that window moved from about 110° to 114°.

## 4. Candidate buildings verified in OSM

Bearings and distances are measured from the public park reference point; the
distance is to the nearest part of the footprint, not the centroid. Heights are
the OSM tags at retrieval time.

| OSM name | Bearing | Distance | Recorded height | Building levels | In the ±18° wedge? |
| --- | ---: | ---: | --- | ---: | --- |
| The Prelude, One Bangkok | 112° | ~800 m | not recorded | not recorded | yes |
| Site Office One Bangkok | 108° | ~930 m | not recorded | 4 | yes |
| Forum | 117° | ~790 m | not recorded | not recorded | yes |
| One Power Building | 118° | ~913 m | not recorded | not recorded | yes |
| Post 1928 | 124° | ~716 m | not recorded | not recorded | yes |
| สมาคมฝรั่งเศสกรุงเทพ (Alliance Française) | 108° | ~775 m | not recorded | not recorded | yes |
| Lumpini Tower | 137° | ~1,234 m | not recorded | 24 | no (outside 18°) |
| Parade | 136° | ~849 m | not recorded | 9 | no (outside 18°) |

The missing heights are the point of the exercise: The Prelude and Forum are
named, directionally relevant footprints with no recorded height. The pipeline
uses them as named landmarks and as **possible** obstructions, never as
confirmed visibility and never as zero-height buildings.

Lumpini Tower (24 levels, bearing 137°) is a useful boundary check. It is a real
named tower but sits outside the 18° wedge used for the primary guidance; the
app therefore does not select it. This is the intended trade-off between
relevance and query size, not evidence that the tower is unimportant.

## 5. What the implementation produced

Run with the 46 m illustrative accuracy:

> Look ESE (112°). “The Prelude, One Bangkok” is across the Sun's direction,
> about 800 m away.
>
> Your location is accurate to about 46 m, so bearings to nearby buildings may
> be off by a few degrees.
>
> Facing the Sun, “Site Office One Bangkok” is about 930 m to your left.
> Facing the Sun, “Forum” is about 790 m to your right.
>
> Mapped buildings may hide the Sun around sunsight from ground level; from an
> upper floor they appear lower. Colour can still develop above them.

No terrain sentence was produced: the Copernicus surface elevation around the
park is flat and the maximum apparent rise was below the 0.5° reporting
threshold. That is the intended suppression, not missing code.

The text list for the optional map was:

- Selected viewing point; location accuracy about 46 m (an estimate, not a
  probability).
- Solar bearing 112° ESE; the Sun’s bearing moves from 110° to 114° across
  the viewing window.
- The Prelude, One Bangkok — bearing 112°, about 800 m away, height not
  recorded, left of the Sun.
- Site Office One Bangkok — bearing 108°, about 930 m away, about 12 m
  estimated from levels, left of the Sun.
- Forum — bearing 117°, about 790 m away, height not recorded, right of the
  Sun.
- 40 mapped building footprints in or near the viewing direction are shown.

The “left of the Sun” wording for The Prelude is the nearest-point side; the
primary sentence correctly says it is across the Sun's direction. The map text
is supplementary, and the primary sentence is the one to trust.

## 6. Comparison with the photographs

The supplied observation and request report:

- extensive visible cloud and diffuse blue illumination;
- no substantial orange, red, pink or gold illumination in the transcribed
  06:05 example;
- urban buildings obscuring parts of the horizon;
- changes in visible sky colour over time, and attractive golden light after
  astronomical sunrise in the photographs (as described by the requester).

The 06:05 “no substantial orange” note and the reported later golden light are
not necessarily contradictory: the colour may have developed after that example.
The repository has neither the full sequence of capture times nor the camera
metadata, so this document does not claim a time for the golden light.

What can be checked:

- The app’s candidate buildings are real, named and in the correct ESE sector.
- A named building (The Prelude) lies across the 112° solar direction at about
  800 m; other named buildings are close on the left and right.
- Urban foreground obstruction is plausible from the mapped footprints, which
  is consistent with the reported “urban buildings obscuring parts of the
  horizon”.
- The sunrise bearing matches the reported 112°.

What **cannot** be checked without inventing data:

- the camera bearing and field of view;
- the exact capture time of each photograph and whether it was taken from the
  11th floor or another window;
- whether The Prelude or any other named candidate is the building visible in a
  particular photograph;
- whether the mapped buildings actually hid the solar disc at the observer’s
  height;
- the original weather forecast, model run or cloud optical thickness.

No camera bearing, capture timestamp, photograph location or visibility result
is inferred. The photographs are not in the repository and their publication is
not authorized here.

## 7. Observer elevation (11th floor)

The app has no floor input, by design. Its building-top angle assumes a
ground-level viewpoint at 1.7 m. An observer on the 11th floor is roughly 30–35 m
higher; a building 800 m away therefore subtends a smaller angle than the
ground-level estimate, and the app may overstate obstruction. The card says
“from ground level; from an upper floor they appear lower” for exactly this
reason. It never gives a clock time for the Sun clearing a building, because
the observer height is unknown.

This is the central uncertainty in the Bangkok case: the photographs show urban
obstruction, but the app cannot know whether the 11th-floor view cleared the
buildings that a street-level observer would see.

## 8. What would strengthen the validation

With explicit publication authorization:

- the observer’s coordinates (or a coarse building-level point);
- camera bearing, field of view and capture timestamps;
- the floor/eye height;
- the original forecast and model run;
- cloud height/opacity observations;
- a small set of comparable observations at other locations.

Until then, the Bangkok case remains a **suspected false positive of the old
atmospheric score with incomplete inputs**, useful for testing urban obstruction
wording and landmark retrieval, not for calibrating the score.

## 9. Reproduction

The extraction script and the converted payload were working files, not
committed raw OSM data. The committed deterministic tests use synthetic
geometry. To reproduce the check:

1. Retrieve a small OSM extract around a public point with the OSM API or
   Overpass.
2. Convert building ways/relations to an `out body geom`-shaped payload.
3. Call `parseOverpass`, `sampleSolarWindow`, `analyzeAndGuide` from
   `src/landmarks.js` with the public point and the event.
4. Compare names and bearings with the table above.

Do not add the observer’s precise coordinates to a fixture unless publication is
authorized.

## 10. Data licence

Geometry and names: © OpenStreetMap contributors, available under the Open
Database License (ODbL). Surface elevation: Copernicus DEM GLO-90 via Open-Meteo.
