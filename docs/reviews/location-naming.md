# Location naming — review learnings

**Date:** 2026-11-30
**Scope:** “Use my location” now resolves a browser fix to a neighbourhood, city
and country, and gives the accuracy a human scale.
**Files:** `index.html` (place resolution and location summary), `tests/browser/critical.spec.js`
**Live check:** real BigDataCloud response for Bangkok, 35 m emulated fix.

This note records what the change taught us. It is not a scientific validation
report.

## The gap was a missing step, not a display bug

“Browser location (±35 m)” was technically correct and practically useless. A
browser fix is a coordinate pair plus a radius; a place name is a separate
lookup. The old code passed the literal string `"My location"` and never asked
what was at the coordinates. The fix was to add the missing step, not to dress
up the number.

## What changed

- Device fixes are reverse geocoded with BigDataCloud’s free client-side
  endpoint (no API key).
- The label is built as neighbourhood, city, subdivision, country, with
  duplicate administrative areas removed.
- The place name is only as granular as the fix supports: above 500 m the
  subdistrict is dropped, so a coarse fix names the city.
- The summary shows the place, source, “about 35 m (a street or two)”,
  coordinates, timezone and a link to the point on OpenStreetMap.
- A failed lookup is non-fatal: “My location”, coordinates, accuracy and the
  map link remain, with no error alert.

## Learnings

### Free reverse geocoding comes with usage rules that shape the design

BigDataCloud’s free client endpoint is free because it is meant for a device’s
current position, called directly from the browser. That is not a footnote: it
became a design rule. Do not send searched or IP-derived coordinates to it, and
test that. The IP location already carries a city name from ipapi; a second
provider adds nothing and breaks the provider’s terms.

### Deduplicate administrative areas by ID, not by string

Bangkok is also “Krung Thep Maha Nakhon” at a different administrative level.
String matching cannot know that, and hard-coding the alias would rot. The
response carries Wikidata and GeoNames IDs per area, so compare those. The test
fixture deliberately includes the duplicate so the rule stays exercised.

### A place name must not outrun the fix

A 5 km fix cannot support “Bowon Niwet”. The first version dropped the
neighbourhood above 500 m, which is the useful threshold in practice: a
neighbourhood is a few hundred metres across, a city is not. Claiming less is
better than naming the wrong subdistrict confidently.

### Metres alone do not communicate scale

“±35 m” is only meaningful next to something recognisable. “A street or two”
plus the neighbourhood plus the coordinates gives the number a centre and a
size. The OpenStreetMap link is the escape hatch for anyone who wants to check
the point themselves.

### Keep the live region narrow

The location summary is now a long, link-bearing paragraph. Announcing it in
full duplicates the status pill and reads coordinates and a link aloud. The pill
remains the single status message; the summary is visible content in reading
order. This follows the “announce the status, not the container” rule.

### Test the real response shape, mock the live call

The fixture is a real BigDataCloud response for Bangkok, including the
duplicate IDs. The tests fulfil the route, so CI does not depend on the
provider or the network, but the parsing logic is tested against the shape the
provider actually returns. One manual live check confirmed the redirect and
CORS path that mocks cannot cover.

### A lookup failure is not a location failure

The location flow must survive a blocked or failed place lookup. The fix,
coordinates, accuracy and map link are still useful on their own. The test
aborts the provider route and asserts the fallback with no alert.

## Verification

- Playwright: **23 passed**, including the named place, the Bangkok alias
  duplicate, coarse-fix pruning, lookup failure and “IP never triggers a lookup”.
- `html-validate`: clean.
- Axe: no violations in the browser-location state.
- Live check: “Browser location — Bowon Niwet, Bangkok, Thailand (±35 m)”, no
  console errors.

## What to watch

- Whether “Bowon Niwet” reads as the right level of place for Bangkok
  residents; some cities may return a subdistrict where a neighbourhood name is
  expected.
- Whether 500 m is the right cut-off for naming a subdistrict.
- Whether the status pill wrapping to two lines on a small phone is acceptable.
- Whether users understand that the lookup sends their device fix (and the
  request’s IP address) to a third party. The footer and README say so; the
  chooser does not.
