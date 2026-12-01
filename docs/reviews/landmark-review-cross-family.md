# Cross-family review — automatic landmark guidance

**Reviewer model:** `openai/gpt-oss-120b` (OpenAI open-weight family) via Hugging Face Inference Providers.
**Access:** chat completions API, isolated prompt; the model received the proposal and current-code excerpts, not the other reviews.
**Date:** 2026-12-01
**Status:** independent LLM review, not scientific validation. Reproduced verbatim below; header added by the lead.

---

**Verdict:** Implement **with corrections** – the concept is viable but several technical, legal, and usability issues must be fixed before the feature can be shipped.

---

## Findings (severity / section / issue / correction)

| # | Severity | Section / Code | Problem | Required correction / mitigation |
|---|----------|----------------|---------|-----------------------------------|
| 1 | **Critical** | 5 – Overpass query (wedge + tall‑tower) | The query mixes two very different spatial filters (`poly` + `around:5000`). Browsers cannot set a custom `User‑Agent`; Overpass expects a polite UA string. Without it the request may be throttled or blocked, and the mixed filter can return *more* than the 3000‑element limit, causing silent truncation of the primary wedge data. | Use a single **polygon** filter that already covers the 5 km radius for tall‑tower tags (e.g., enlarge the wedge to 5 km *only* for those tags) **or** issue a second, separate request after the first succeeds. Add a proper `User-Agent` via a small proxy‑less “referer” header is impossible, so include a `mailto:` contact in the query comment (`[out:json][timeout:20][bbox:…]; // contact: you@example.com`). Document that the request may be rejected and fall back to “no landmark data”. |
| 2 | **Critical** | 5 – Rate‑limit handling | The design assumes a single 10‑minute cooldown per location, but Overpass public instances enforce per‑IP limits (≈2 req /min). A user who repeatedly changes location (e.g., dragging the map) can still exceed the limit, causing 429/502 for *all* users behind the same NAT. | Implement exponential back‑off with a **global** cooldown stored in `localStorage` (e.g., `overpassCooldownUntil`). Show a UI notice when the service is unavailable. Consider using a secondary public instance (`https://lz4.overpass-api.de`) as a documented fallback. |
| 3 | **High** | 5 – `out tags geom 3000` truncation | If the server truncates at 3000 elements, the UI will still claim “no gap” unless it detects the truncation flag. Overpass returns `"elements": …` with a `"remark":"output truncated"` field, but the proposal does not check it. | Parse the `remark` field; if present, set `dataTruncated = true` and suppress any “clear‑gap” or “no obstruction” statements. Add a UI badge “partial data – more buildings may exist”. |
| 4 | **High** | 6 – Height parsing | The height conversion assumes “ft” or `'` suffixes only, but OSM also uses `height=12.5` (meters) *and* `height=41.0` (meters with decimal). The parser may treat “12.5” as a string and reject it, leaving `height: null`. | Use a robust parser: strip non‑numeric characters, detect `m` or `ft` units, default to meters. If the value cannot be parsed, keep it as `null` but **log** the failure for debugging. |
| 5 | **High** | 6 – `building:part` handling | The spec says “parent building’s height is the maximum of its own and its parts’ heights”. This can over‑estimate the visible roof if parts are lower extensions (e.g., a podium). It also ignores `building:part` tags that have their own distinct footprints, which may be the only visible element. | Compute **per‑part** heights independently; only use the parent’s height for obstruction *if* the parent’s footprint fully contains the part’s footprint **and** the part has no separate `height`. Otherwise treat each part as a separate building for angular calculations. |
| 6 | **Medium** | 7 – Tangent‑plane conversion | The conversion uses fixed meters per degree (111 320 m east, 110 540 m north). This introduces up to 0.5 % error at 45° lat and larger near the poles, which can shift angular intervals by >0.1°. For a 1.5 km radius the error is <2 m, but for the 5 km tall‑tower query it can be >5 m, enough to mis‑classify left/right at tight angles. | Use the **Haversine** formula for distance and bearing, or at least the more accurate `cos(lat)` factor for both axes (`lonScale = 111 320 cos(lat)`). Document the residual error and its impact on <0.5° decisions. |
| 7 | **Medium** | 7 – Bearing wrap handling | `atan2(x, y)` yields an angle measured **clockwise from north** only if `x` is east and `y` north, but the code uses `atan2(x, y)` (instead of `atan2(x, y)` → `atan2(east, north)`). This is correct, but later the signed difference `wrap180(b‑a)` assumes `b` and `a` are both 0‑360° bearings. When the solar sweep crosses 0°/360°, the interval union may be split incorrectly, causing “gap” detection to fail. | Implement a robust interval‑union that normalises all intervals to a **circular range** and merges across the 0° seam. Use a library (e.g., `interval-tree`) or write a small helper that detects wrap‑around and splits intervals accordingly. |
| 8 | **Medium** | 7 – Ray‑casting for intersection | The proposal uses a simple 2‑D ray‑cast against polygon rings. Concave footprints with holes can produce false positives if the ray passes through a hole but the algorithm treats the outer ring only. Also, the algorithm does not account for the **observer height** (2 m) when testing intersection; a low roof may be cleared even if the ray hits the footprint at ground level. | Perform a **point‑in‑polygon** test for the observer, then compute the **first intersection** of the ray with the *exterior* edges only, ignoring holes. If the building’s `height` is known, compute the elevation angle and compare to the solar altitude at the event; only count as obstruction if the building’s apparent elevation exceeds the Sun’s altitude. |
| 9 | **Medium** | 7 – Unnamed footprint usage | The spec says unnamed footprints are kept for “obstruction caution”, but the UI may still claim “no mapped building intersects” if all named footprints miss. This violates the “no claim” rule because unnamed footprints could still intersect. | When evaluating “no obstruction”, require **all** footprints (named + unnamed) to be absent from the angular sweep. If any unnamed footprint intersects, fall back to the generic “mapped buildings may obstruct” wording. |
|10| **Medium** | 8 – Landmark ranking formula | The ranking mixes several heuristics but does not define a **deterministic scoring function** (e.g., weight values). This makes unit tests flaky and the UI nondeterministic across browsers. | Define an explicit numeric score, e.g., `score = w_name*1 + w_height*0.5 + w_proximity*2 + w_distance*(-0.1) + w_confidence*1`. Document the constants and keep them stable. |
|11| **Low** | 9 – Terrain DEM resolution | GLO‑90 provides 90 m resolution, which is coarse for urban canyons where a 10 m building can create a 0.2° horizon rise. The proposal treats the DEM as “adequate” for all terrain, which is misleading. | Add a disclaimer: “DEM resolution 90 m; small rises may be missed”. For flat cities (Bangkok) the error is negligible, but for hilly terrain the app should flag “terrain data coarse – visibility uncertain”. |
|12| **Low** | 9 – Refraction formula | The formula `drop = d² / (2 × R_eff)` with `R_eff = 6371 km × 7/6` assumes standard atmospheric refraction (≈1/7 of Earth radius). This is a reasonable approximation, but the app does not expose the assumption. | Include a short footnote: “Curvature and standard refraction (≈1/7 R) are applied; actual refraction varies with temperature and pressure.” |
|13| **Low** | 10 – Cache TTLs | Building footprints are cached for **7 days** while DEM for **30 days**. OSM data can change daily (new constructions). A 7‑day cache may serve stale obstruction data, leading to incorrect guidance. | Reduce building cache TTL to **24 h** (or use the OSM “changeset” timestamp if available). Keep DEM at 30 d because DEM updates are infrequent. |
|14| **Low** | 11 – “Forecast not delayed” claim | The geography fetch runs in parallel, but the UI may still block rendering of the “Where to look” card until the Overpass response arrives (≈2 s on good connections). Users could interpret this as a delay in the forecast. | Render the card immediately with a placeholder (“Loading landmark data…”) and update in‑place when the request finishes. Ensure the placeholder does not shift layout (reserve space). |
|15| **Low** | 12 – Accessibility live region | The card uses a single `aria-live="polite"` that fires only once when data arrives. If the user changes location repeatedly, the live region may not announce subsequent updates because the same text is replaced. | Use `aria-live="assertive"` for the first load and then re‑announce changes with a brief “updated” prefix, or give each update a unique `id` to force screen‑reader refresh. |
|16| **Low** | 13 – “Direct Sun” qualifier wording | The qualifier “possibly obstructed” is ambiguous; users may interpret it as a probability. The spec says it is not a probability, but the UI does not make that clear. | Add a tooltip or inline note: “‘Possibly obstructed’ means a mapped building lies in the line‑of‑sight; actual visibility depends on exact observer height and building façade.” |
|17| **Low** | 14 – Test determinism for Overpass truncation | The unit test “missing/incomplete Overpass data, truncation” does not specify how the mock indicates truncation. Without a concrete `remark` field, the test may pass even if the implementation ignores truncation. | Mock a response containing `"remark":"output truncated"` and assert that the UI shows the “partial data” badge. |
|18| **Low** | 15 – Performance budget measurement | The proposal states “measure and publish” but provides no instrumentation. Without a benchmark, the 100 ms parse target is unverifiable. | Add a simple `performance.now()` wrapper around the parsing step and log the duration to the console (only in dev mode). Include the metric in the test suite. |

---

## Answers to the proposal’s eight open questions

1. **Wedge + sector cache defensibility** – The cache works **if** the wedge fully covers the solar sweep for both sunrise and sunset. However, the 20° half‑width may be insufficient for high‑latitude events where the Sun’s azimuth swing exceeds 40°. A safer design is to store the **full 360° sector** for the location (or at least the union of sunrise and sunset sweeps) and reuse it for any event. This reduces the chance of a second request for the opposite event and stays within Overpass limits because the cached data is reused, not re‑queried.

2. **`out tags geom 3000` with `[timeout:20]` responsibility** – The limit is acceptable *only* if the UI detects truncation (see Finding 3). To further reduce load, consider:
   * Reducing the limit to **2000** (most urban wedges contain < 1500 elements).
   * Adding `maxsize:10mb` to avoid server‑side truncation due to size.
   * Splitting the tall‑tower query into a **second** request after the first succeeds, so the primary wedge stays under the limit.

3. **Edge‑interval / ray‑casting correctness** – The described algorithm is **conceptually sound** for convex footprints but fails for concave polygons and holes. A robust implementation must:
   * Decompose each footprint into **non‑overlapping convex sub‑polygons** (e.g., ear clipping) or use a library that can compute angular intervals from arbitrary polygons.
   * Properly handle bearings that cross north by normalising intervals to a circular domain.
   * Verify with unit tests that a concave L‑shaped building whose centroid lies outside the sweep still produces an interval covering the visible edge.

4. **`levels × 3.2 m` height estimate** – 3.2 m per level is a common OSM convention but not universal (residential floors can be 2.8 m, commercial 3.6 m). A better fallback is:
   * Use **3.0 m** as a global default (mid‑point of typical ranges) and flag the estimate as “approx.”.
   * If `building:levels` is present *and* `building:height` is missing, also check `building:roof:height` or `roof:levels` tags; if any exist, prefer them.

5. **Location‑uncertainty angular expression** – `atan(accuracy/distance)` is a reasonable first‑order approximation for small angles. However, when the angular margin is < 0.5°, the UI should **downgrade confidence** (e.g., “may be left or right of X”). The app should not claim a specific side if the uncertainty envelope overlaps the building’s angular interval. Instead, display “within ≈ X m location error – landmark side uncertain”.

6. **Terrain pipeline honesty** – The curvature + standard refraction model is scientifically acceptable for distances up to ~30 km. The 2 m eye height assumption is explicit, but the app must state that **higher viewpoints (e.g., upper floors, balconies) will see a lower terrain angle**. For flat cities like Bangkok, the terrain contribution is negligible; the UI can suppress terrain sentences entirely when the DEM profile shows < 0.2° rise over the 8 km transect.

7. **Fallback, privacy, accessibility adequacy** –
   * **Fallback**: The design already provides a graceful compass‑only fallback, but it must also hide the “Where to look” card until the first successful fetch or show a non‑blocking placeholder.
   * **Privacy**: Rounding to 4 dp (~11 m) is good, but the proposal should also **avoid sending the bearing** (which could be inferred from the wedge polygon) in the request body; the polygon itself reveals the bearing, but that is unavoidable for the feature. A privacy note should mention that the bearing is *derived* locally and not transmitted.
   * **Accessibility**: Missing are keyboard shortcuts for opening the optional map and a high‑contrast version of the card. Also, the “Show viewing‑direction map” button should have an `aria-controls` attribute pointing to the map container.

8. **What to cut for lightweight maintainability** –
   * Drop the **5 km tall‑tower “around” query** and rely solely on the wedge (increase wedge half‑width to 30° for high‑latitude sites). Tall towers are rare enough that the wedge will usually capture them, and the extra request adds complexity.
   * Remove the **DEM offset transects at ±3°**; a single central transect plus a simple “max terrain angle” derived from the highest sampled point is sufficient for qualitative guidance.
   * Simplify the **building‑part handling** to treat each part as an independent feature; the “parent‑height‑max” rule can be omitted without losing most usability.

---

## What could not be verified

* **Exact Overpass response sizes** for the proposed wedge in Bangkok and other dense cities – I could not run live queries from this environment.
* **Actual latency of the Open‑Meteo elevation endpoint** for 36‑point batches – only documented as “fast”, but real‑world mobile network performance may exceed the 20 s timeout.
* **Browser CORS behavior** for the Overpass POST from GitHub Pages – the proposal assumes no CORS issues, but some browsers block `application/x-www-form-urlencoded` POSTs to `overpass-api.de` without the `Access‑Control‑Allow‑Origin` header. This needs empirical testing.
* **Playwright mock fidelity** – the existing tests mock HTTP but do not simulate truncated Overpass responses or the `remark` field; I cannot confirm that the current test suite would catch the truncation bug.

---

**Bottom line:** The feature adds valuable contextual guidance, but the current design risks Overpass overload, may mis‑report visibility due to geometry edge cases, and lacks deterministic ranking and proper truncation handling. Address the corrections above, tighten the privacy and accessibility wording, and the implementation can proceed.
