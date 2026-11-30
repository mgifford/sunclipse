# Reviewer B — meteorological and scientific validity

**Review gate:** Phase 0 (pre-implementation)
**Reviewed commit:** `93a77d38eb3613f1c18ec0f6590dfb703e1b1b7f`
**Review date:** 2026-11-30
**Reviewer:** Reviewer B, DeepSeek-V4.1-Flash (`deepseek-account/deepseek-flash`)
**Scope:** scientific validity of the current scoring model and the proposed replacement; cloud-cover interpretation; optical thickness; solar/illumination geometry; observer visibility; forecast uncertainty; aerosol; confidence; viewing windows; the Bangkok suspected false positive; validation methodology.
**No application code was modified.** The only file written is this report.

**Independence note.** I am DeepSeek-V4.1-Flash, an independent instance but the same model family as the lead reviewer. I did not read Reviewer A's report. I have no conflicts of interest. I reviewed the repository at the stated commit, re-read the Bangkok fixture after it was updated during the review, and treated the added post-hoc forecast context as supporting context only, not proof. The original Open-Meteo response, exact observer coordinates, model/run metadata, cloud optical thickness and photographs remain unavailable. Where I state a number, I state whether I reproduced it or calculated it; where I could not verify something, I say so.

## 1. Verdict

The current 0–100 score is **not scientifically defensible as a prediction of observer-visible colour**. It is a transparent heuristic index whose solar inputs are sound (the app uses SunCalc's apparent-horizon event at −0.833° correctly) but whose sky model is not: it averages two cloud-layer area fractions, ignores the reported total cloud cover, omits cloud optical thickness and observer obstruction from the score, applies arbitrary weights, converts missing data into favourable or neutral evidence, and then presents the result as “Vivid Burn Expected.” The model's own inputs produce contradictory results: 98/100 for the Bangkok post-hoc case with total cloud 100% and high cloud 100%; 72/100 one hour earlier with the same total and high cloud but mid cloud 100%; 94/100 with 100% local low cloud and a clear distant corridor; 96–97/100 for both a thin cirrus shield and a thick altostratus deck; 67/100 for a fully overcast local sky; 98/100 with a missing horizon; and 22/100 from all-null data with a fabricated causal summary. These are not edge calibration errors; they are structural failures of the model.

The proposed architecture is scientifically better in its **structure**: it separates illumination, colour and observer visibility; makes total cloud primary; forbids adding layer percentages; defines a missing-data policy; keeps v1 for comparison; requires diagnostics and validation; and explicitly says the model is a hypothesis. It is, however, **under-specified and overconfident in several specifics**: the multiplicative model, the −6°/+6° colour window, the AOD “sweet spot” and 15% weight, the confidence labels, and the 0–4 colour scale are asserted as candidates without operational definitions or calibration. The architecture is ready to implement the correctness/plumbing changes (state machine, null handling, diagnostics, scheduler) while keeping v1; it is not ready to ship a new composite score or a new categorical claim.

What must change before implementation: (1) publish a methodology with exact equations, essential/optional inputs, null policy and limitations; (2) use total cloud as the primary total, remove the mid/high average, and use an independent-layer union only for sensitivity analysis; (3) add an observer-visibility/horizon component that can cap the score, and stop letting distant corridor low cloud dominate; (4) replace fixed minute/altitude windows with Earth's-shadow/cloud-height geometry and fix the astronomical and layer labels; (5) demote AOD to a minor qualifier; (6) replace confidence labels with an evidence-quality/limitations rubric; (7) remove the unsupported claims (“Vivid Burn Expected”, “Prediction Score”, “Measured”, “live”, “astronomical”); and (8) pre-register an ordinal validation protocol with a held-out Bangkok case and keep v1 for comparison.

**Bottom line:** the app can reliably plan the astronomical event (SunCalc timing and bearing) and can give a rough, explicitly provisional sky outlook; it cannot currently predict colour at 0–100 precision or make a categorical “vivid” claim. The proposed architecture should be accepted as a **framework** for fixing that, not as evidence that the new score is valid. Until validation exists, the scientifically safe product is separate components, ordinal provisional language and explicit limitations — not a new number.

### 1.1 Numerical reproductions of the current v1 model

These are my calculations from `index.html:1061-1144` (the exact functions, including JavaScript `null` coercion), not app screenshots. The Bangkok 06:00 row reproduces the fixture's ~98; the 05:00/07:00 rows use the post-hoc context added during review and are **not** the original forecast.

| Case | horizon low % | mid % | high % | local low % | RH % | VIS km | AOD | Score | Band |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| Bangkok post-hoc 06:00 | 9 | 34 | 100 | 1 | 73 | 19.7 | 0.19 | **98** | Vivid Burn Expected |
| Bangkok post-hoc 05:00 | 9 | 100 | 99 | 9 | 73 | 19.7 | 0.21 | **72** | High Quality |
| Bangkok post-hoc 07:00 | 9 | 26 | 99 | 3 | 73 | 19.7 | 0.17 | **97** | Vivid Burn Expected |
| 100% local low cloud, clear corridor | 0 | 50 | 50 | 100 | 50 | 20 | 0.20 | **94** | Vivid Burn Expected |
| All local layers 100%, corridor clear | 0 | 100 | 100 | 100 | 73 | 19.7 | 0.20 | **67** | Moderate / Average View |
| All local layers 100%, corridor 100% | 100 | 100 | 100 | 100 | 73 | 19.7 | 0.20 | **32** | Low / Obscured |
| Thin high cirrus 100% | 0 | 0 | 100 | 0 | 50 | 20 | 0.20 | **97** | Vivid Burn Expected |
| Thick mid altostratus 100% | 0 | 100 | 0 | 0 | 50 | 20 | 0.20 | **96** | Vivid Burn Expected |
| Clear sky, no cloud | 0 | 0 | 0 | 0 | 50 | 20 | 0.20 | **66** | Moderate / Average View |
| Horizon missing, good canvas | null | 50 | 50 | 0 | 50 | 20 | 0.20 | **98** | Vivid Burn Expected |
| All null | null | null | null | null | null | null | null | **22** | Low / Obscured |
| Humidity missing, good visibility | 0 | 50 | 50 | 0 | null | 20 | 0.20 | **99** | Vivid Burn Expected |

The contradictions in this table are the core of this review. A 100% local low-cloud overcast can score 94; a fully overcast local sky can score 67; a missing horizon can score 98; a missing humidity value can score 99; a thin cirrus shield and a thick altostratus deck score within one point; and the Bangkok post-hoc score drops 26 points between 05:00 and 06:00 while total cloud stays at 100% and high cloud stays at ~99–100%.

## 2. Findings

Severity: **critical** = a wrong or misleading scientific claim; **high** = a material scientific/validity defect; **medium** = a significant under-specification or misleading presentation; **low** = polish or defence in depth.

### C1. The headline score is built on a dimensionally invalid mid/high average and ignores total cloud

- **Severity:** critical.
- **Where:** `index.html:1068-1081` (`scoreCanvas`), `1632-1643` (the `m` object), `1131-1144` (`computeScore`); `README.md:55-61`; `proposed-architecture.md` §9.2.
- **Evidence:**
  - `scoreCanvas` computes `canvas = (mid + high) / 2`. That is the arithmetic mean of two layer areal fractions. Open-Meteo defines `cloud_cover` as “total cloud cover as an area fraction” and the layers as low “up to 3 km”, mid “3 to 8 km” and high “from 8 km” ([Open-Meteo docs](https://open-meteo.com/en/docs)). The total is not the mean of the layers; layer fractions are not additive or averageable quantities. The AMS glossary defines cloud cover as “that portion of the sky … attributed to clouds, usually measured in tenths or eighths”, and sky cover uses a summation principle with transparent/opaque distinctions ([AMS cloud cover](https://glossary.ametsoc.org/wiki/Cloud_cover), [AMS sky cover](https://glossary.ametsoc.org/wiki/Sky_cover)).
  - `total` is fetched and displayed (`index.html:1637`, `1212`) but never enters `computeScore`.
  - The 30–70% “sweet spot” plateau gives full canvas credit to any combination whose mean falls in that range: 0/60, 30/70, 50/50, 60/0 all score 1.0. Physically these are different skies. The plateau also creates the 05:00→06:00 26-point swing: mid 100/high 99 averages 99.5 (canvas 0.113), mid 34/high 100 averages 67 (canvas 1.0), while total cloud and high cloud are unchanged. That is a model artifact, not a physical response.
  - The model cannot distinguish *which* layer is present: 100% high cloud (mid 0) and 100% mid cloud (high 0) both average 50 and score 96–97.
- **Correction:** Use reported `cloud_cover` as the primary total coverage value. Do not average layers. Present low/mid/high separately as a vertical profile. If an approximate combined layer metric is needed, use an explicit overlap assumption (random/maximum overlap) only for sensitivity analysis, never as the headline. Treat 100% total cloud as a distinct overcast state with its own opacity/illumination uncertainty.
- **Regression/validation:** Add the Table 1 scenarios as unit tests. Invariants: total cloud must enter the score; changing only the layer identity at constant total cover must change the interpretation/uncertainty (not give the same score); the 30–70 plateau must be removed or justified; the Bangkok 05:00/06:00/07:00 scores must not swing 26 points when total/high cloud are unchanged. Add thin-cirrus vs thick-altostratus, low-only vs high-only fixtures.
- **Remaining uncertainty:** Open-Meteo's total cloud is a model diagnostic, not an observation; its overlap parameterization is not exposed. Even a corrected model cannot claim a precise combined coverage; it must state the assumption.

### C2. Observer obstruction can be total while the score remains “Vivid”

- **Severity:** critical.
- **Where:** `index.html:1085-1091` (`scoreAltitude`), `1061-1064` (`scoreHorizon`), `1131-1144` (`computeScore`), `1295-1360` (`timelinePhases`), `1455-1468` (`onTerrainChange`); `proposed-architecture.md` §9.6.
- **Evidence:**
  - The only local-low-cloud penalty is `s -= min(localLow, 100)/100 * 0.50` inside a factor weighted 0.10, so the maximum total reduction is 0.05 (5 points). With 100% local low cloud, 50% mid/high, a clear distant corridor, RH 50%, VIS 20 km and AOD 0.2, the score is **94/100 “Vivid Burn Expected.”** A completely overcast local sky can therefore be labelled vivid.
  - All local layers 100% but a clear distant corridor gives **67/100 “Moderate / Average View.”** Only when the *distant* corridor is also overcast does the score fall to 32. The model penalizes low cloud at 50–150 km more strongly than low cloud over the observer — the opposite of what matters for seeing the sky.
  - The terrain slider (`index.html:727-738`) is a 0/10/20-minute offset. It shifts `Target Arrival` and `Local Rise/Dip` (`1295-1360`) but not `Peak Cloud Burn`, and it never enters `computeScore`. A user with a 20-minute obstruction sees the same 94 or 98. The slider is not a horizon angle; “Light Trees / Forest” (10 min) and “Heavy Canopy / Hills” (20 min) map to roughly 2.3° and 4.5° at Bangkok's solar rate (~4.4 min/degree), but that mapping is undocumented and location-dependent.
  - At 150 km, Earth curvature puts a same-height line of sight about 0.7° below the horizontal (the local vertical changes by about 1.3° over that distance), and a 1 km cloud subtends <0.4°; the distant low cloud is not the obstruction in the observer's line of sight. The corridor samples an area fraction, not a horizon or a line of sight.
- **Correction:** Separate `observerVisibility` as a component that can cap the score. Use an azimuth-dependent horizon elevation angle (east/west or a simple mask), local low/mid cloud, precipitation, weather code and visibility. Do not let the distant corridor override local obstruction. Use a *soft* cap, not a hard zero, because buildings can block the sun disc without blocking illuminated high cloud. Expose the horizon assumption and its uncertainty.
- **Regression/validation:** Invariant “increasing obstruction cannot increase visibility/quality, all else equal.” Scenarios: 100% local low cloud with 0/5/10/20° horizon, urban buildings, clear corridor; assert the score cannot remain “Vivid” when the local sky is fully obscured; assert the terrain/horizon input changes the score/visibility component.
- **Remaining uncertainty:** Local low cloud does not equal total obstruction (thin or higher layers may be visible); a hard cap can be too strong; the user's horizon is subjective; terrain/urban data are unavailable. The model must show the assumption and lower confidence, not claim certainty.

### C3. Missing values are converted into fabricated evidence and can raise the score

- **Severity:** critical.
- **Where:** `index.html:1665-1669` (`num`), `1068-1081`, `1085-1099`, `1131-1144`, `1168-1188` (`renderSummary`); `README.md:61`; `proposed-architecture.md` §9.4.
- **Evidence:**
  - JavaScript coerces `null` in arithmetic and comparisons: `(null + null) / 2 = 0` (canvas 0.10); `null < 65` is true (humidity credit); `null > 10` is false (visibility 0); `Math.min(null, 100) = 0` (no local-low penalty); `scoreAltitude` starts at 0.3. `scoreHorizon` returns null only when `horizonLow` is null; `scoreCanvas`, `scoreAltitude` and `scoreClarity` never return null.
  - Reproductions: all-null → 22/100 with the summary “There is little cloud to catch any colour” (a cause never measured); missing horizon + good canvas → 98/100; missing humidity + good visibility → 99/100 (higher than measured 73% RH → 98); missing visibility → 94; missing mid/high → 66; missing AOD → 99. Missing data is sometimes favourable, sometimes unfavourable, and never “insufficient.”
  - `README.md:61` says “Any factor with no data drops out and the remaining weights are renormalized.” For essential factors (horizon, canvas) this can inflate the score: missing horizon + good canvas → 98. The app cannot distinguish “no data” from “favourable data.”
  - `renderSummary` uses `m.horizonLow`, `m.mid`, `m.high` without null checks; `null` comparisons can produce causal claims from absent data.
- **Correction:** Classify inputs as essential/important/supplementary; preserve `null`/`undefined`/`NaN`/out-of-range distinctly; return `null` when required inputs are missing; add an `insufficient` status; never renormalize essential factors; never generate a causal summary from missing data; use explicit `Number.isFinite` checks and guard summary language.
- **Regression/validation:** All-null, each-null, empty arrays, `NaN`, `Infinity`, out-of-range percentages. Assert no score or a clearly “insufficient” state for essential missing data; assert no favourable claim; assert missing data never increases the score; assert summary text does not state a cause that was not measured. Add a property-based test: for any missing field, the result is null/insufficient, or the score is unchanged/lower — never higher.
- **Remaining uncertainty:** Which inputs are “essential” is a design decision; document it. Some missing data (e.g., AOD) may legitimately drop out; others (horizon, total cloud) cannot. The proposal's §9.4 is directionally right but needs exact definitions and tests.

### H1. Cloud optical thickness/opacity is neither available nor modelled; coverage cannot distinguish thin cirrus from thick overcast

- **Severity:** high.
- **Where:** `index.html:1068-1081`, `1523-1525` (no radiation/COD requested), `769-781` (data cards); `README.md:56-59`; `proposed-architecture.md` §9.2, §9.5.
- **Evidence:**
  - Open-Meteo provides cloud cover percentages only; no cloud optical depth, water path or cloud-top height. I verified the hourly variables in use: `cloud_cover`, `cloud_cover_low`, `cloud_cover_mid`, `cloud_cover_high`, `relative_humidity_2m`, `visibility`. Air quality provides `aerosol_optical_depth`, not cloud optical depth. The AMS defines cloud optical depth as the vertical optical thickness between cloud top and bottom, ranging from less than 0.1 for thin cirrus to over 1000 for a large cumulonimbus, and depending on cloud thickness, water/ice content and drop/crystal size distribution ([AMS cloud optical depth](https://glossary.ametsoc.org/wiki/Cloud_optical_depth)). Coverage alone says nothing about it.
  - The model treats 100% high cloud (mid 0) as a perfect canvas (97/100) and 100% mid cloud (high 0) as 96/100. A thin cirrus shield and a thick altostratus deck are indistinguishable. The Bangkok post-hoc context (high 99–100%, mid 34–100%, total 100%) is consistent with “diffuse blue, no warm colour”, but the data cannot confirm whether the cloud was thin/lit or thick/unlit.
  - The UI says “A partial canvas paints the best skies” but the model gives full credit to 100% high cloud when mid is 0 (mean 50). The overcast penalty applies to the mid/high *average*, not to total cloud or optical thickness.
- **Correction:** Do not infer opacity from coverage. Add `direct_radiation`, `diffuse_radiation` and `shortwave_radiation` as a *transmittance proxy* with caveats, or state that opacity is unknown and cap/lower confidence. Use satellite cloud optical thickness/cloud-top height (MODIS/VIIRS/CALIPSO) for validation, not runtime. For 100% total cloud, say “overcast; colour depends on layer height and opacity (unknown)” rather than a high score.
- **Regression/validation:** Synthetic fixtures with identical coverage but different radiation/COD (thin cirrus vs thick altostratus); assert the score/confidence differs or the model refuses a high-confidence “vivid” claim; validate against satellite COD/cloud-top height for a sample of cases.
- **Remaining uncertainty:** Radiation is also model output and is affected by cloud overlap, aerosol and surface albedo; a transmittance proxy is not a direct COD measurement; satellite COD has its own retrieval uncertainties; cloud height is not available at the app's resolution.

### H2. The “sunward horizon” corridor is not a horizon or line-of-sight metric

- **Severity:** high.
- **Where:** `index.html:1512-1516` (`CORRIDOR`), `1534-1541` (`buildForecastUrls`), `1061-1064` (`scoreHorizon`), `1190-1225` (`renderData`); `proposed-architecture.md` §8.3, §9.2.
- **Evidence:**
  - The corridor samples `cloud_cover_low` at 50/100/150 km along the sun's bearing, with weights 0.20/0.30/0.50, and averages. `cloud_cover_low` is a grid-cell area fraction (low cloud/fog up to 3 km), not a line-of-sight horizon measurement. The model grid is 9–25 km globally (1–2 km regional only in parts of Europe/North America), so 50 km spacing is 2–5+ grid cells; three points are a crude sample ([Open-Meteo features](https://open-meteo.com/en/features)).
  - At 150 km, Earth curvature puts a same-height line of sight about 0.7° below the horizontal, and a 1 km low cloud subtends less than 0.4°. The distant low cloud is not what blocks the observer's view of the sun or the illuminated cloud band. Local low cloud/obstruction is more relevant, but the local-low penalty is weak (C2); the far-end weighting (0.50) emphasizes the least local, least certain sample.
  - The bearing is a snapshot at the event; the sun's azimuth changes by roughly 10–15° over a 45-minute window at mid-latitudes. The corridor does not sample the range of directions or the full sunward sky. The UI's “where its light enters the scene” is a physical claim that is not established.
  - The corridor uses only low cloud; it ignores mid/high cloud along the path, aerosol, and the observer's horizon.
- **Correction:** Replace the corridor with a line-of-sight/illumination geometry calculation: observer horizon mask (azimuth/elevation), sun altitude/azimuth over the window, cloud-layer height(s), and the sunlit fraction. Sample along the sunward path at multiple elevations, not just surface low cloud. Use local/total cloud for obstruction. If the corridor is retained, label it explicitly as a heuristic and remove the “where its light enters the scene” claim.
- **Regression/validation:** Synthetic geometry cases (flat horizon, 5°/10° ridge, building mask, coastal), sun azimuth at solstice/equinox, corridor missing/partial. Assert the visibility component changes with the horizon mask and sun geometry, not just the distant low-cloud average; compare with observer horizon reports.
- **Remaining uncertainty:** No terrain/urban data; the user's horizon is subjective; the model grid cannot resolve local clouds; a line-of-sight calculation still uses a coarse cloud fraction and an assumed cloud height.

### H3. Fixed minute offsets and “astronomical” labels are physically wrong and not generalizable

- **Severity:** high.
- **Where:** `index.html:1295-1360` (`timelinePhases`); labels at `1317`, `1346` (“astronomical”), `1357` (“Civil twilight ends”), `1326`/`1356` (“Give Up / Cutoff”); data-card labels `776-777` (“Mid cloud (2–6 km)”, “High cloud (>6 km)”); `1264-1279` (twilight labels).
- **Evidence:**
  - SunCalc 1.9.0 defines `sunrise`/`sunset` at −0.833° (apparent upper limb) and `nightEnd`/`night` at −18°; the source's `times` array contains `[-0.833, 'sunrise', 'sunset']`, `[-6, 'dawn', 'dusk']`, `[-18, 'nightEnd', 'night']`, `[6, 'goldenHourEnd', 'goldenHour']` ([SunCalc source](https://cdn.jsdelivr.net/npm/suncalc@1.9.0/suncalc.js)). The app calls the −0.833° event “astronomical sunrise/sunset” (`1317`, `1346`). That is factually wrong; the astronomical event is −18°.
  - The fixed offsets are arrival −45 min, sunrise peak −20 to −10 min, sunset peak +10 to +20 min, cutoff +25 min. At Bangkok on 2026-11-30 (my SunCalc calculation), the peak corresponds to −5.04° to −2.78° at sunrise and −3.36° to −5.62° at sunset. For high cloud at 8–12 km, the Earth's shadow boundary is about −2.9° to −3.5° (see H4); the sunrise peak starts before the cloud is lit, and the sunset peak is mostly after it has gone dark. At Reykjavik (64°N) the same offsets correspond to −1.45° to −1.14° at sunrise (cloud still lit); at Tromsø (69°N, shoulder season) −2.59° to −1.73°; at Singapore −5.17° to −2.88°. The physical illumination state of the same fixed window varies by roughly a factor of four and is wrong in different directions at different latitudes.
  - “Civil twilight ends” at +25 min is only approximately true at low latitudes. At Reykjavik +25 min is +0.25° (still above the horizon), at Tromsø +25 min is +1.32°; civil twilight has not ended. At high latitudes in summer it may not end at all.
  - The layer labels “Mid cloud (2–6 km)” and “High cloud (>6 km)” conflict with Open-Meteo's definitions (low ≤3 km including fog, mid 3–8 km, high ≥8 km). The actual height matters for illumination; the labels mislead.
- **Correction:** Compute phases from solar altitude and the Earth's shadow/cloud height. Keep the apparent horizon event and the astronomical twilight separate. Label the −0.833° event “apparent sunrise/sunset,” not “astronomical.” Derive civil twilight from −6°. Use the actual layer definitions. Show the local date. Present the peak as an estimate with uncertainty (±10–15 min) and an explicit height assumption, not a fixed 10-minute window.
- **Regression/validation:** High-latitude summer/winter, equator, mid-latitude, DST; assert phases are ordered and depend on latitude/season/cloud height; assert no “astronomical” label for −0.833°; assert “civil twilight” is computed from −6°, not +25 min; assert layer labels match the API definitions; snapshot the timelines for Bangkok/Reykjavik/Tromsø/Singapore.
- **Remaining uncertainty:** Cloud height is unknown; the Earth's shadow boundary is diffuse; refraction and cloud vertical extent matter; the “peak” is a human perception, not a single physical time. Use a range and state the assumption.

### H4. The proposed −6°/+6° “colour window” is too broad and not tied to cloud height

- **Severity:** high.
- **Where:** `proposed-architecture.md` §6.2 (candidate phases: civil twilight −6°, horizon −0.833°, “low-sun colour window e.g. sun between −6° and +6°”), §9.5.
- **Evidence:**
  - A cloud at height h remains sunlit until the solar depression δ ≈ arccos(R/(R+h)). For h = 3 km, δ ≈ 1.76°; 4 km ≈ 2.03°; 6 km ≈ 2.49°; 8 km ≈ 2.87°; 10 km ≈ 3.21°; 12 km ≈ 3.51°; 20 km ≈ 4.53°; 25 km ≈ 5.07°; 30 km ≈ 5.55°; 80 km ≈ 9.03° (my calculation, R = 6371 km). At −6°, only clouds above roughly 25 km (or noctilucent clouds near 80 km) are sunlit; typical high and mid clouds are in Earth's shadow. At +6°, the sun is well above the horizon; the “colour” is direct golden light, not the twilight burn.
  - The −6° threshold is civil twilight (sky brightness), not cloud illumination; +6° is golden hour (direct sun), not the same phenomenon. Combining them into one “colour window” conflates three different physical regimes.
  - Cloud height is not available, so the window must be a range/assumption, not a single fixed pair. The proposal's own §9.2 says the model must consider altitude, overlap and optical thickness, but §6.2's window ignores altitude.
- **Correction:** Split the window into: (a) direct sun visible (horizon crossing to golden hour), (b) illuminated high-cloud window (0 to about −3.5° for 8–12 km), (c) illuminated mid-cloud window (0 to about −2.5° for 3–8 km), (d) twilight/afterglow (to −6°), (e) astronomical twilight (to −18°). Compute the sunlit fraction per layer using the Earth's shadow. Use geometric altitude for the shadow and apparent altitude for the solar disc. Show a range/uncertainty; do not use a single −6/+6 “colour window.”
- **Regression/validation:** Synthetic geometry for 4/8/12/20 km clouds; assert lighting onset/offset; assert no “lit high cloud” claim at −6° for 8 km; compare the predicted peak window with observed peak times in the validation set; assert the window changes with latitude/season/cloud height.
- **Remaining uncertainty:** Cloud height and vertical extent; the shadow boundary is diffuse; refraction; the observer's horizon; the perceived peak depends on the layer and optics. The model should show the assumption and lower confidence.

### H5. The multiplicative model double-counts correlated factors and is not a probability

- **Severity:** high.
- **Where:** `proposed-architecture.md` §9.3 (candidate 1: illumination × colour × visibility; candidate 2: weighted geometric; candidate 3: obstruction-limited; candidate 4: additive with caps).
- **Evidence:**
  - The three factors share inputs: cloud cover drives illumination, colour and visibility; low/mid cloud drives visibility and colour; humidity, visibility and AOD are correlated. Multiplying them double-counts the same physical information and assumes an independence that does not hold. A product of three “good” 0.8 factors is 0.51, which is not a probability and over-penalizes ordinary good conditions; one low or uncertain factor dominates. The product is not calibrated; no data support the multiplication.
  - Visibility is partly a user/horizon input and partly a model parameter. Multiplying by it mixes quality with uncertainty; if visibility is missing or uncertain, the product collapses even if the sky is good.
  - The product is monotonic in each factor but not in the underlying physics: increasing high cloud can increase illumination and decrease colour/visibility; the net is ambiguous. The proposal does not define the factor functions or their independence, so the model is under-specified.
  - Model 3 (obstruction-limited) is more physically defensible for observer visibility, but only if the visibility/horizon input is reliable; a hard cap can produce false negatives when buildings block the sun disc but not the illuminated high cloud. Model 4 (additive with caps) is the most transparent and closest to v1; model 2 (weighted geometric) has arbitrary exponents.
- **Correction:** Do not adopt a product as the default. Present separate components (illumination potential, colour potential, observer visibility) and a provisional ordinal band. If a composite is retained, use a transparent additive model with explicit caps and an obstruction penalty (model 4), or a soft obstruction cap (model 3) with a lower bound. Document exponents/weights as heuristics; compare all models offline against ordinal observations; keep v1.
- **Regression/validation:** Correlated-input scenarios; sensitivity analysis; invariants (obstruction cannot improve visibility; identical inputs/version → identical output; missing data → null/insufficient); assert no probability/certainty claim; validate discrimination/calibration against observations; do not choose a model because it lowers Bangkok.
- **Remaining uncertainty:** No calibration data; the “right” functional form is unknown; the factors may be nonlinearly related; interaction terms (high cloud × illumination × opacity) may be needed. A simple model is preferable until data exist.

### H6. AOD is a weak, coarse, column-integrated predictor; the “sweet spot” and 15% weight are unsupported

- **Severity:** high.
- **Where:** `index.html:1104-1110` (`scoreAerosol`), `1113-1119` (`aerosolLabel`), `894` (`WEIGHTS.aerosol`), `1545-1547` (`aqUrl`), `1219-1224`; UI `794-804`; `proposed-architecture.md` §9.2.
- **Evidence:**
  - Open-Meteo AOD is “Aerosol optical depth at 550 nm of the entire atmosphere to indicate haze” (dimensionless). The Air Quality API is CAMS: 0.1° (~11 km) for Europe, 45 km for the global composition forecast (Bangkok uses the global domain); the app requests AOD at the observer's location, not along the sunward path ([Open-Meteo Air Quality API](https://open-meteo.com/en/docs/air-quality-api)).
  - AOD alone does not determine colour: the effect depends on aerosol type (smoke/dust/sulphate), size distribution (Ångström exponent), absorption (single-scattering albedo) and vertical distribution (elevated smoke vs boundary layer). AOD 0.2 can be clean maritime air or moderate smoke. The app labels 0.10–0.35 “Light haze / smoke — enhancing the colour” and gives full credit. That is not supported.
  - The “sweet spot” 0.10–0.35 is arbitrary and non-monotonic; there is no universal optimum. The 15% weight makes AOD as important as cloud altitude/clarity and more important than atmospheric clarity. The Bangkok post-hoc context has AOD 0.17–0.21 (full credit) while the sky was reported dull/grey.
  - Missing AOD drops out and the remaining weights renormalize (C3); missing AOD can raise the score (99 vs 98/99 with AOD 0.2).
- **Correction:** Demote AOD to a minor qualifier or diagnostic. Remove the “sweet spot” and 15% weight. Use a monotonic haze penalty above a threshold only if validated. State that AOD is column-integrated and coarse and cannot confirm colour. If available, use Ångström exponent, single-scattering albedo, dust/PM composition. Sample along the path or acknowledge the point value. Do not let AOD compensate for obstruction (the proposal says this, but the current score does).
- **Regression/validation:** AOD missing/0/0.1/0.2/0.35/0.5/1.0; assert AOD cannot raise a score above a visibility cap; assert missing AOD does not increase the score; compare AOD with observed colour/haze; validate against AERONET/satellite AOD if available.
- **Remaining uncertainty:** The AOD–colour relationship is location/type dependent; CAMS AOD has its own errors; the point AOD may not represent the slant path; no local validation.

### H7. Forecast resolution, lead time and model uncertainty are not represented; confidence inputs are under-specified or unavailable

- **Severity:** high.
- **Where:** `index.html:1523-1525` (`forecast_days=2`, `timezone=auto`, no `models`), `1607-1641` (single hour); `proposed-architecture.md` §8.1, §8.3, §10.
- **Evidence:**
  - Open-Meteo `best_match` selects 1–2 km regional models for the first days in parts of Europe and North America and 9–11 km global models elsewhere; in Bangkok/Thailand the cloud data are likely global 9–11 km, and the AQ data are 45 km globally. Cloud cover is a grid-cell area fraction, not a cloud; it cannot resolve individual clouds, urban obstruction or a 10-minute peak. The app uses a single hour nearest the event.
  - The standard response has no model name or model run time. I verified the top-level keys: `latitude`, `longitude`, `generationtime_ms`, `utc_offset_seconds`, `timezone`, `timezone_abbreviation`, `elevation`, `hourly_units`, `hourly`. `generationtime_ms` is not a run time. The app cannot record the model/run from the response; diagnostics must record the request (`best_match` or an explicit `models` parameter) and use `null` for the rest.
  - The available 0.25° ECMWF IFS ensemble (50 members) at Bangkok shows large spread at the event hour: total cloud 24–100%, p10–p90 ≈45–100% at 2026-11-29T23:00Z, mean 100%. The deterministic 100% is not certain; a “Vivid” claim is not supported. The ensemble response is small (~11.6 KB for 2 days, total cloud only), so a confidence/spread request is feasible ([Open-Meteo Ensemble API](https://open-meteo.com/en/docs/ensemble-api)).
  - The proposal's confidence inputs include “forecast age/lead time,” “model disagreement” and “spatial/temporal resolution,” but no definitions/thresholds. “Forecast age” (model run age) is not available; “lead time” (event − retrieval) is available; “model disagreement” requires an ensemble/second model, not currently fetched.
- **Correction:** Use an explicit model (e.g., `ecmwf_ifs025`, 0.25°) for reproducibility, or record `best_match` and accept the unknown model. Record retrieval time, event time, lead time, request parameters and model grid. Add ensemble spread (ECMWF IFS ENS 0.25°, up to 51 members; the response I checked had 50 member series plus the mean) for confidence. Sample across the viewing window, not one hour; label interpolation. Lower confidence for long lead, high spread or coarse resolution. Do not call it probability.
- **Regression/validation:** Fixture with two models/ensemble members disagreeing; assert confidence changes but the quality component does not; assert no model run time invented; assert a lead-time effect; assert the app displays data age/resolution; validate confidence against observed errors (calibration).
- **Remaining uncertainty:** Ensemble cloud cover at 0.25° may be biased/coarse; model disagreement is not a calibrated uncertainty; `best_match` model selection may change between requests; the deterministic model's run time may be obtainable via the Single Runs/Previous Runs APIs but not the standard response.

### H8. Confidence labels are uncalibrated and risk being read as probabilities; “insufficient” is a data state

- **Severity:** high.
- **Where:** `proposed-architecture.md` §10 (higher/moderate/lower/insufficient; no rubric), §9.1, §11.
- **Evidence:**
  - The labels have no operational definitions, thresholds or validation. “Higher confidence” could mean complete inputs, short lead time, model agreement or a subjective judgment. Without a rubric the label is not reproducible. A qualitative label can be read as a probability (“higher confidence” ≈ likely), which the proposal forbids for numeric probabilities but not for labels.
  - “Insufficient” is a data-availability state, not a degree of confidence; mixing it with higher/moderate/lower conflates two dimensions.
  - The Bangkok ensemble spread (24–100% total cloud) shows that a 100% deterministic forecast can be low confidence; the app currently has no way to express this. The proposal's example language (“High colour potential / Lower confidence / The forecast suggests favourable high clouds, but local low-cloud coverage is uncertain”) is good because it explains the reason; the label alone is not.
- **Correction:** Replace “confidence” with “evidence quality” and a list of specific limitations. Define a published rubric with measurable criteria (essential data completeness, lead time, resolution, model spread, observation availability, horizon/opacity uncertainty). Separate “insufficient data” as a status. Require the reason list in the UI. Do not use probability-like words. Validate the rubric against observed errors before claiming it is meaningful.
- **Regression/validation:** Rubric tests; inter-rater agreement; assert labels cannot be shown as probabilities; assert insufficient data never gets a quality/confidence label; assert confidence reasons match the inputs; validate calibration/discrimination against observations.
- **Remaining uncertainty:** No calibration data; the labels may be more misleading than helpful; users may not understand the distinction between quality and evidence quality. Use plain language and examples.

### M1. “Measured/live”, “Prediction Score” and the 0–100 bands overstate what the data can support

- **Severity:** medium.
- **Where:** `index.html:1192` (“Measured at the hour of astronomical sunsight”), `572-578` (“live cloud data”), `README.md:7-9`, `1121-1127` (`categoryFor`), `1149-1166` (`renderScore`), `README.md:63-64`; `proposed-architecture.md` §10.
- **Evidence:**
  - Open-Meteo values are hourly model output, not measurements; the UI says “Measured” and “live cloud data.” The data card labels a model forecast as a measurement.
  - The 0–100 point score and bands (90/70/45) are uncalibrated. “Vivid Burn Expected,” “High Quality,” “Moderate / Average View” and “Low / Obscured (Skip)” are categorical claims; “98/100” implies 1-point precision. The score is a heuristic index, not a probability or measurement. The “Skip” recommendation can be wrong if the forecast is wrong.
  - The scenario table shows 67 for a fully overcast local sky and 94 for a 100% low-cloud overcast; the bands do not correspond to observed sky quality.
- **Correction:** Change “Measured” to “Forecast/model value” and “live” to “forecast.” Label the score “heuristic quality index (provisional)” or remove the 0–100 score in favour of an ordinal band. Remove “Vivid Burn Expected”/“Expected”/“Skip” until validated. Use “colour potential: low/medium/high (provisional)” plus reasons/limitations. Round to bands (e.g., 5–10 points) and avoid false precision. Keep a text equivalent.
- **Regression/validation:** Text assertions (no “measured/live/expected/astronomical” for model values); category boundary tests; snapshot tests for band language; user testing for comprehension; do not show a probability/certainty claim.
- **Remaining uncertainty:** The “right” labels/bands require user research and calibration; the app may keep a score for continuity but must label it as heuristic.

### M2. The 0–4 colour scale is under-specified and conflates intensity with extent

- **Severity:** medium.
- **Where:** `proposed-architecture.md` §12 (0 none, 1 faint, 2 moderate, 3 strong, 4 exceptional; no anchors).
- **Evidence:**
  - The scale has no definitions or reference images; “exceptional” is a value judgment, not a physical observation; observers will differ. Colour is multidimensional (hue, saturation, brightness, spatial extent, duration); a single 0–4 rating conflates them. A small intensely coloured patch and a large faint wash may get the same rating. The scale is ordinal, not interval; means/averages are not meaningful. Photos, exposure and white balance can distort colour; the proposal acknowledges this, but the scale does not separate observer report from photo evidence.
  - Without inter-rater reliability the scale cannot calibrate a model; the app's 0–100 score is not comparable to the 0–4 scale (no mapping).
- **Correction:** Publish a rubric with anchored descriptions/reference images. Separate “colour intensity” (hue/saturation) from “extent” (fraction of sky) and “duration.” Record viewing direction, horizon obstruction, and whether the colour is sunward or antisolar. Use two raters or repeat observations; report weighted kappa/agreement. Do not map 0–4 to 0–100 without calibration; use ordinal regression/rank metrics.
- **Regression/validation:** Rubric fixture images; inter-rater kappa; ordinal monotonicity; compare observer ratings with photos; validate the scale's reliability before using it to calibrate the model.
- **Remaining uncertainty:** Subjective perception; camera processing; observer experience; the scale may need to be redesigned after pilot testing.

### M3. SunCalc version/azimuth convention and event-time alignment are fragile

- **Severity:** medium.
- **Where:** `index.html:19` (suncalc@1.9.0), `998-1001` (`azToCompass`), `1002-1004` (`sunBearing`), `1478-1489` (`nextEvent`), `1497-1507` (`nearestHourIndex`); `proposed-architecture.md` §6.1, §8.1.
- **Evidence:**
  - SunCalc 1.9.0 returns azimuth in radians from due south, positive toward the west; `azToCompass` adds 180°, correct for 1.9.0. The current upstream SunCalc README documents a different convention (degrees clockwise from north, 0 = N, 90 = E) in a newer version; an upgrade without adapting `azToCompass` would shift the bearing by 180°, inverting the corridor direction. The app pins 1.9.0, so the current behaviour is correct, but the proposal says “SunCalc remains a pinned vendor script” without version-upgrade tests ([SunCalc README](https://github.com/mourner/suncalc)).
  - `nextEvent` uses `new Date(now.getTime() + 86400000)` for tomorrow and a single `utc_offset_seconds` for the 48-hour response; at DST transitions, the date line or polar cases, the event/row alignment can be off by an hour or skip/duplicate. The app mixes local-time main responses (`timezone=auto`) with GMT corridor/AQ responses; two parsing conventions.
  - The app uses `Date.parse(timeArray[i] + ":00Z") - off`; this is correct for ISO strings but assumes no seconds/format variation. `timeformat=unixtime` (verified) would be simpler and less error-prone.
- **Correction:** Pin the exact SunCalc version and add ephemeris golden tests (NOAA/USNO/timeanddate) for azimuth/altitude/times at multiple sites/dates. Do not upgrade without adapting the conversion. Use absolute epoch ms (`timeformat=unixtime` or per-row offsets) for all requests. Compute events from absolute time and verify against a reference. Test DST/IDL/polar.
- **Regression/validation:** Azimuth/altitude vs NOAA/USNO at six or more sites/dates; upgrade/downgrade test; DST spring/fall, IDL, polar day/night; assert event/row alignment within one hour; assert the corridor bearing is not 180° wrong.
- **Remaining uncertainty:** SunCalc vs reference accuracy; the new API convention; the exact Open-Meteo model/row alignment.

### M4. The horizon-distance formula and “clouds 100+ km out” claim are physically wrong/overstated

- **Severity:** medium.
- **Where:** `index.html:1281-1288` (`renderSky`), `1608` (`state.elevation`), `753` (“Measured at the hour”).
- **Evidence:**
  - `eye = 1.7 + (state.elevation || 0)` and `distKm = 3.57 * sqrt(eye)` uses the provider's elevation for the requested coordinate (a DEM/grid value above sea level) as if the observer were at that height above a sea-level surface. At Denver (~1600 m) this gives ~143 km, but the surrounding plains are also ~1600 m; the horizon distance depends on height above the surrounding terrain, not sea level. The provider elevation is not the observer's height above the surrounding terrain. At Bangkok (4 m) the error is small, but the formula/claim is not general.
  - The text says “the clouds that catch the colour are often 100+ km out” — not established. The relevant clouds can be overhead or within tens of km; the corridor is a heuristic, not evidence that 100+ km is typical. The statement may encourage users to look too far toward the horizon.
  - The “true horizon” from a 5.7 m eye is ~8.5 km over a smooth sea; the app says “about 9 km,” which is fine at Bangkok, but the geodetic/terrain assumptions are not stated.
- **Correction:** Use height above local terrain (if available) or remove the distance calculation. State “geometric horizon over a smooth sea-level surface” and the assumptions. Remove the “often 100+ km” claim or replace it with “some illuminated clouds can be far away; look at the whole sunward sky.” Do not use model grid elevation as the observer's elevation.
- **Regression/validation:** High-elevation (Denver), coastal, urban and valley cases; assert the text includes the assumption/caveat; compare with a terrain-aware horizon calculation if available.
- **Remaining uncertainty:** Terrain data/elevation model; the user's actual horizon; the distance to the relevant clouds is unknown.

## 3. Challenges to the requester's brief

The brief as summarised in `independent-review.md` §1 and the architecture's §18 asks for reliable planning, confidence separate from quality, explicit missing data, diagnostics/observations/validation, and a scientific review of the model. The following assumptions are wrong, incomplete, unverifiable, or likely to cause overreach.

### 3.1 The multiplicative model is not defensible as a default

The brief/architecture lists `illumination × colour × visibility` as a candidate. It should not be shipped as the headline model. The factors are correlated, not independent; the product double-counts cloud information and mixes quality with uncertainty; a product of three “good” values is 0.51, which is not a probability; one uncertain factor dominates. If a composite is needed, use a transparent additive model with explicit caps and an obstruction penalty (model 4), or a soft obstruction cap (model 3) with a lower bound. Compare models offline against ordinal observations; do not choose one because it is elegant or lowers Bangkok.

### 3.2 The approximate cloud union is not observed total cloud

`100 × (1 − Π(1 − layer/100))` assumes independent layers. Cloud layers are correlated; the model's `cloud_cover` already reflects its own overlap parameterization. The union can over- or under-estimate the total and ignores vertical overlap/optical thickness. The architecture already says it is an explicit assumption; that is good, but it must **not** enter the headline score. Use `cloud_cover` as primary; show the union only as a sensitivity assumption with a warning, and never present it as “observed total.”

### 3.3 Fixed solar-altitude windows are better than fixed minutes but still insufficient

The proposed −6°/+6° colour window is not physically defensible as a single window. −6° is civil twilight (sky brightness); +6° is golden hour (direct sun); cloud illumination is governed by the Earth's shadow at the cloud height (≈−2.9° to −3.5° for 8–12 km, ≈−1.8° to −2.9° for 3–8 km). At −6° only clouds above ~25 km are sunlit. Replace the single window with layer-height-dependent illumination windows; separate direct sun, illuminated high cloud, illuminated mid cloud, twilight and astronomical twilight; use geometric altitude for the shadow and apparent altitude for the disc; present a range, not a point.

### 3.4 AOD use is overreach

AOD at 550 nm is a column-integrated haze indicator from CAMS (11 km Europe, 45 km global). It does not identify aerosol type, size, absorption or vertical distribution; it cannot confirm colour. The “sweet spot” 0.10–0.35 and the 15% weight are arbitrary and unvalidated. Demote AOD to a minor qualifier/diagnostic; remove the “enhancing the colour” claim; use a monotonic haze penalty only if validated; state the resolution/limitations. Do not let AOD compensate for an obstructed view.

### 3.5 Confidence labels are not confidence until calibrated

“Higher/moderate/lower” are uncalibrated and can be read as probabilities. “Insufficient” is a data state, not a confidence level. Replace the label with “evidence quality” plus specific limitations, a published rubric, and a reason list. The Bangkok ensemble spread (24–100% total cloud) is a concrete example of why a 100% deterministic cloud cover should be “lower evidence quality,” not “higher confidence.” Do not claim a probability until calibration exists.

### 3.6 The 0–4 colour scale needs anchors and reliability testing

The scale is ordinal and subjective; “exceptional” is a value judgment. It conflates intensity, extent and duration. Publish a rubric with reference images/definitions, separate intensity from extent, record viewing direction/obstruction, use two raters or repeat observations, and report weighted kappa. Do not map 0–4 to 0–100 without calibration; use ordinal regression/rank metrics.

### 3.7 The 0–100 score and “Vivid Burn Expected” overreach

The data cannot support a 0–100 point estimate with 1-point precision or a categorical “Expected” claim. The bands are arbitrary and uncalibrated; the score is a heuristic index, not a probability. Remove/qualify “Vivid Burn Expected,” “High Quality,” “Moderate / Average View,” “Low / Obscured (Skip),” “Prediction Score” and “98/100” until validation. Use a provisional ordinal band plus component values and limitations. If a score is retained for continuity, label it “heuristic index v1” and do not present it as a forecast.

### 3.8 The 72-hour “best” and “reliable planning” need lead-time-aware confidence

Forecast skill decays with lead time; a high score at 72 hours is less reliable than the next event. Ranking by raw score invites multiple-comparison overconfidence. Show lead time and evidence quality with every event; do not call an event “best” without uncertainty; consider ranking by a lower confidence bound or by expected value with uncertainty; keep poor events visible. “Reliable planning” is achievable for astronomical timing (high confidence) but not for colour (low confidence); the brief should separate these.

### 3.9 Bangkok must remain a held-out design case, not a tuning target

The post-hoc context supports the mechanism (total 100%, high 99–100%, mid 34–100%, low 1–9%, RH 73%, VIS 19.7 km, AOD 0.17–0.21; current formula ≈98) but it is not the original response; the exact coordinates, model/run, cloud height/opacity and photos are missing. The case cannot be classified conclusively. Do not hard-code a Bangkok penalty; do not tune weights to make it lower; keep it held out in validation and record any post-hoc change as a protocol deviation. The observed “diffuse blue, no warm colour” may reflect thick/unlit high cloud, urban obstruction, or both; the available data cannot distinguish these mechanisms.

### 3.10 The brief's validation and diagnostics requirements are right but under-resourced

A volunteer static app will collect a convenience sample, not a representative one. The brief should commit to a pre-registered validation protocol, a minimum sample/power plan, a blind “predict-then-reveal” observation flow, and archival data (Open-Meteo Historical Forecast / Single Runs, satellite COD, surface observations). Diagnostics must accept `null` for model/run metadata rather than invent it; the standard Open-Meteo response does not expose the model or run time.

## 4. What the available data cannot support

The following claims must be removed or explicitly qualified. “Qualified” means the UI/docs must say what is uncertain and why, not merely add a disclaimer.

| Claim / current text | Why the available data cannot support it | Required action |
| --- | --- | --- |
| “Vivid Burn Expected” (90–100) | No calibration; the score can be 94 with 100% local low cloud and 67 with a fully overcast local sky; cloud opacity/height/obstruction are unknown. | Remove the categorical claim; use “colour potential: high (provisional)” plus reasons/limitations. |
| A 0–100 “Prediction Score” with 1-point precision | The score is a heuristic; intervals are not meaningful; inputs are coarse model percentages; no validation. | Remove or relabel as a heuristic index; use ordinal bands and avoid “98/100.” |
| “High Quality,” “Moderate / Average View,” “Low / Obscured (Skip)” | Bands are arbitrary; “Skip” can be wrong if the forecast is wrong; no calibration. | Remove/qualify; do not make a decision recommendation from an unvalidated score. |
| “Measured at the hour” | Open-Meteo values are hourly model output, not measurements. | “Forecast/model value at the hour of …”. |
| “live cloud data” (tagline/README) | The data are forecasts, not live observations. | “forecast cloud data.” |
| “Astronomical sunrise/sunset” for the −0.833° event | SunCalc's sunrise/sunset is the apparent upper-limb event at −0.833°, not the astronomical (−18°) event. | “apparent sunrise/sunset”; reserve “astronomical” for −18°. |
| “Civil twilight ends” at +25 min | The sun's altitude at +25 min varies with latitude/season; at Reykjavik/Tromsø it is still above the horizon. | Compute from −6°; do not use a fixed +25 min. |
| “Peak Cloud Burn” at a 10-minute precision / “best colour” | The peak depends on cloud height/opacity/observer horizon; the forecast is hourly; the fixed offsets are physically wrong at many latitudes. | Present an estimated range with uncertainty and a height assumption; no minute-level claim. |
| “The clouds that catch the colour are often 100+ km out” | Not established; the relevant clouds can be overhead or within tens of km. | Remove or qualify; “look at the whole sunward sky.” |
| “Clear horizon” from a 50/100/150 km low-cloud average | The corridor is an area-fraction sample, not a line of sight; at 150 km a same-height line of sight is ~0.7° below the horizontal and a 1 km cloud subtends <0.4°. | Do not call it a horizon; use a horizon mask/line-of-sight; label the corridor as a heuristic. |
| “Very clean air” / “enhancing the colour” from AOD alone | AOD is column-integrated at 550 nm; it does not identify aerosol type/size/absorption/vertical distribution. | Use neutral “low/moderate/high AOD”; remove the causal/enhancement claim. |
| “Mid cloud (2–6 km)” / “High cloud (>6 km)” | Open-Meteo's definitions are low ≤3 km (including fog), mid 3–8 km, high ≥8 km. | Use the API definitions. |
| “Best” event in 72 h / equal confidence across the horizon | Forecast skill decays with lead time; ranking by raw score invites overconfidence. | Show lead time/evidence quality; qualify “best.” |
| A probability of a vivid sunset / “likely” | No calibration; no probability model. | Remove probability language until calibration exists. |
| Model run time / forecast age | The standard Open-Meteo response does not expose the model or run time; `generationtime_ms` is not a run time. | Use `null`; record the request (`best_match`/explicit `models`) and retrieval time; use the Single Runs/Previous Runs APIs if needed. |
| Cloud optical thickness, layer overlap, cloud altitude | Not available in the current API use; coverage percentages only. | State as unknown; lower confidence; use satellite data for validation. |
| Urban/tree obstruction from the terrain slider | The slider is a fixed minute offset, not a horizon angle; it is not in the score. | Replace with a horizon angle/mask; state the assumption. |
| “Satellite cloud map” as a cloud product | RainViewer is infrared/radar imagery, not cloud optical thickness. | Label it as a visual proxy, not a COD/cloud product. |

## 5. Empirical validation methodology

A volunteer static app can support a useful, honest validation study if it is designed as a **pre-registered, blinded, ordinal** study rather than an open-ended “rate my sunset” form.

### 5.1 Design constraints

- Static GitHub Pages, no server, no account, no telemetry; observations are local-only and exportable.
- Convenience sample; users self-select. This limits population inference; the study can estimate conditional associations and false-positive/negative rates among recorded events, not the base rate of vivid sunsets.
- Small expected N; prefer a simple model, few hypotheses and descriptive reporting with confidence intervals over complex model fitting.

### 5.2 Sampling and blinding

- **Predict-then-reveal:** hide the score/band until the observer records the observation. This reduces confirmation bias. Show the event time and an observation form; reveal the prediction afterward.
- **Record non-observations:** ask whether the user actually observed, even if they did not go out. Otherwise false positives/negatives are undercounted and the sample is biased toward “went out when the forecast was good.”
- **Random prompts (optional):** invite a random subset of users to record at randomly selected events; this is hard for a volunteer app but valuable. If not feasible, report the selection bias explicitly.
- **Pre-register:** hypotheses (e.g., total cloud is negatively associated with observed colour above a threshold; high cloud alone is not sufficient; obstruction reduces observed colour; the high band's false-positive rate is < X), model version, predictors, outcome, inclusion criteria, analysis and stopping rule. Date-stamp the registration in the repository.

### 5.3 Outcome measures

- **Ordinal colour (0–4)** with a published rubric and reference images/anchors. Separate intensity (hue/saturation) from extent (fraction of sky) and duration; record the peak time and viewing direction (sunward vs antisolar). Do not convert to 0–100 without calibration.
- **Binary “worth watching”** (yes/no/unsure), which is the decision-relevant outcome. Keep it separate from sky quality.
- **Observed cloud/horizon:** total/low/mid/high cloud (observer estimate), cloud type, horizon obstruction, precipitation/fog, and whether the sun disc was visible.
- **Photos (optional):** EXIF-stripped, with capture time, camera bearing, exposure/white balance (if known), and a note that photos are illustrative, not ground truth. Do not infer full-sky coverage or cloud altitude from a photo.

### 5.4 Metrics

- **Ordinal association:** Spearman's rho / Kendall's tau between the predicted band (or score) and observed 0–4; report 95% bootstrap CIs.
- **Discrimination:** AUROC for “worth watching,” or an ordinal c-index; report with CIs.
- **Calibration:** reliability diagram/table for the bands (observed mean colour or P(watch) vs predicted band); if a probability is later introduced, Brier score/log loss. Do not report a Brier score for a non-probability score.
- **False positives/negatives:** among predicted high (e.g., 90+ or “high”), the fraction observed 0–1 (“false positives”); among predicted low (<45 or “low”), the fraction observed 3–4 (“false negatives”). Report counts and CIs; stratify by season/location/lead time.
- **Agreement:** weighted kappa for the 0–4 scale between observers/two raters; report the rubric's reliability.

### 5.5 Stratification and overfitting

- **Stratify** by season, latitude/climate (tropical/mid/high), event type (sunrise/sunset), lead time (<6 h, 6–24 h, 24–72 h), total cloud (clear/partly/overcast), obstruction (none/partial/total), score band, observer experience, and location (urban/rural/coastal). Report N per stratum; pool sparse strata.
- **Block cross-validation** by location/date (not random rows) to avoid leakage; hold out Bangkok and a random subset of locations/dates. Use nested CV if tuning; penalize complexity; report all models tried.
- **Avoid Bangkok overfitting:** keep it held out; do not tune on it; pre-register the rule; if the model changes after seeing it, record a protocol deviation and re-evaluate on held-out data. Do not hard-code a city/climate penalty.
- **Minimum viable study:** with 4 ordinal categories and ~6–8 predictors, aim for at least ~10 events per predictor (≈80–100) before fitting an ordinal model; for stratified analyses, hundreds. If N is smaller, report descriptive statistics and case studies, not a fitted score.

### 5.6 Additional data and conclusive classification of the Bangkok case

Feasible additions:

- **Archived forecasts:** Open-Meteo Historical Forecast API (from ~2021) for the forecast valid at the event time; Single Runs API (from April 2026) for exact model runs if the run time is known; Previous Runs API for lead-time series ([Open-Meteo features](https://open-meteo.com/en/features)). These reconstruct what the app would have seen without relying on a post-hoc live forecast.
- **Satellite:** cloud optical thickness/cloud-top height from MODIS/VIIRS, CALIPSO (if overpass), and Himawari-9 for Bangkok; these address the opacity/height gap. I have not verified a specific Bangkok overpass or product granule; treat this as a data-source recommendation, not a claim that a granule exists.
- **Surface:** METAR/SPECI and ceilometer observations at Bangkok airports (VTBS/VTBD) for cloud layers, visibility and present weather; AERONET AOD if a site is available (not verified here).
- **Observer:** exact coordinates, horizon/obstruction, camera bearing, full photo timestamps and EXIF; the reported photographs are not in the repository and their publication is not authorized.

To **classify the Bangkok case conclusively**, one would need: (a) the original forecast/request/model/run and exact coordinates, to know what the app actually saw; (b) cloud optical thickness/height (satellite) and surface cloud observations, to know whether the high cloud was thin/lit or thick/unlit; (c) the observer's horizon/obstruction and photos with EXIF, to know whether the view was blocked; and (d) a calibrated colour observation. With (a)–(d) one could distinguish a model failure (e.g., total cloud unused, high cloud assumed lit) from an observation/obstruction issue. Without them, it remains a **suspected false positive with a plausible mechanism**, not a proven calibration point.

## 6. Remaining uncertainties and references

### 6.1 Remaining uncertainties

- The exact Open-Meteo model/run used by the app is unknown; `best_match` does not return a model name or run time. The post-hoc Bangkok context is not the original response; the exact observer coordinates and model/run are missing.
- Cloud optical thickness, cloud-top height, layer overlap and vertical structure are not available from the current API use; the opacity/height explanation for Bangkok cannot be confirmed.
- The Bangkok photographs are not available; the observer report is subjective; the urban obstruction is not quantified.
- The representativeness of a volunteer sample is unknown; self-selection and recall bias are likely.
- The AOD–colour relationship is location/type dependent; the point AOD may not represent the slant path; CAMS AOD has its own errors.
- The optimal weights/functional form and the 0–4 scale's reliability are unknown; no calibration data exist.
- Forecast skill for cloud cover at 9–45 km and the ensemble's 0.25° cloud spread are indicative, not a calibrated uncertainty for the deterministic forecast.
- The SunCalc upgrade/API convention and the Open-Meteo timestamp/model-alignment details remain version-dependent; the app is pinned to 1.9.0 and the current code is correct for that version.

### 6.2 References

- Open-Meteo Forecast API docs: <https://open-meteo.com/en/docs>
- Open-Meteo Air Quality API docs: <https://open-meteo.com/en/docs/air-quality-api>
- Open-Meteo Ensemble API docs: <https://open-meteo.com/en/docs/ensemble-api>
- Open-Meteo Features (model resolution/ensemble): <https://open-meteo.com/en/features>
- Open-Meteo ECMWF API docs: <https://open-meteo.com/en/docs/ecmwf-api>
- Open-Meteo Historical Forecast API: <https://open-meteo.com/en/docs/historical-forecast-api>
- Open-Meteo Previous Runs API: <https://open-meteo.com/en/docs/previous-runs-api>
- Open-Meteo Single Runs API: <https://open-meteo.com/en/docs/single-runs-api>
- SunCalc repository/README: <https://github.com/mourner/suncalc>
- SunCalc 1.9.0 source (times/azimuth): <https://cdn.jsdelivr.net/npm/suncalc@1.9.0/suncalc.js>
- AMS Glossary, cloud cover: <https://glossary.ametsoc.org/wiki/Cloud_cover>
- AMS Glossary, sky cover: <https://glossary.ametsoc.org/wiki/Sky_cover>
- AMS Glossary, cloud optical depth: <https://glossary.ametsoc.org/wiki/Cloud_optical_depth>
- AMS Glossary, optical depth: <https://glossary.ametsoc.org/wiki/Optical_depth>
- AMS Glossary, optical thickness: <https://glossary.ametsoc.org/wiki/Optical_thickness>
- AMS Glossary, aerosol optical depth: <https://glossary.ametsoc.org/wiki/Aerosol_optical_depth>
- Earth's shadow (terminator/Belt of Venus context): <https://en.wikipedia.org/wiki/Earth%27s_shadow>
- Twilight definitions: <https://en.wikipedia.org/wiki/Twilight>

I used these sources for the definitions and model facts cited above; I did not fabricate any citation, data or model metadata. Where a source does not establish a claim (e.g., a specific Bangkok satellite granule), I have marked it as a recommendation/uncertainty.

## 7. Independence statement

I am **DeepSeek-V4.1-Flash** (`deepseek-account/deepseek-flash`), an independent instance but the **same model family** as the lead reviewer. I did not see Reviewer A's report; the independent-review packet I read listed the Reviewer A section as pending. I have no conflicts of interest. I did not modify application code. My only write is this report. I re-read the Bangkok fixture after it was updated during the review and treated the added post-hoc context as supporting context only, not proof. The original response, exact coordinates, model/run metadata, cloud optical thickness and photographs remain unavailable, and I have marked the conclusions that depend on them as uncertain. LLM agreement is not validation; this review is an adversarial assessment of the code, the proposed architecture and the available meteorological data.

## 8. Top 5 scientific corrections before implementation

1. **Use total cloud as the primary total; delete the mid/high average.** Do not average layer area fractions; present low/mid/high separately; use an independent-layer union only as a labelled sensitivity assumption, never in the headline. Total cloud must enter the score, and 100% total cloud must be treated as an overcast state with opacity/height uncertainty.
2. **Make observer visibility/horizon a separate component that can cap the score.** Replace the fixed 0/10/20-minute terrain slider and the distant 50/100/150 km low-cloud corridor with a horizon mask/angle, local/total cloud, precipitation/weather code and visibility; add the invariant “increasing obstruction cannot increase visibility/quality.”
3. **Replace fixed minute/altitude windows with Earth's-shadow/cloud-height geometry.** Use the apparent horizon event (−0.833°), civil twilight (−6°), astronomical twilight (−18°), and layer-height-dependent illumination windows (≈−2.9° to −3.5° for 8–12 km high cloud; ≈−1.8° to −2.9° for 3–8 km mid cloud). Label “astronomical” only for −18°; use Open-Meteo's actual layer definitions (low ≤3 km, mid 3–8 km, high ≥8 km); show the peak as an estimate with uncertainty.
4. **Add an explicit null/insufficient-data state and fix the JavaScript coercion.** Classify essential/important/supplementary inputs; return `null`/“insufficient” when essential inputs are missing; never renormalize essential factors; never generate a causal summary from missing data. Add property-based tests that missing data cannot raise the score.
5. **Remove the unsupported claims and demote AOD.** Remove/qualify “Vivid Burn Expected,” “Prediction Score,” “Measured,” “live,” “astronomical,” “Skip” and the 0–100 point precision; use provisional ordinal language plus reasons/limitations. Demote AOD from 15% to a minor qualifier/diagnostic; remove the “sweet spot” and “enhancing the colour” claim; state that AOD is column-integrated/coarse and cannot confirm colour.

**Before any new score ships,** publish a methodology with equations, input hierarchy, null policy and limitations; pre-register an ordinal validation protocol (0–4 rubric, false-positive/negative tracking, stratification, held-out Bangkok); and keep v1 available for offline comparison. Do not tune the model to Bangkok, and do not treat software tests or LLM agreement as scientific validation.
