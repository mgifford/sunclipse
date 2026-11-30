# Phase 2 implementation — location consent, timezone context, 72-hour outlook

**Branch:** `phase-2/location-scheduler`
**Base:** `6b1157c` (`main` after Phase 1)
**Status:** Merged in PR #6 and deployed. Retained as the Phase 2 historical record.

## What changed

### Location hierarchy and consent

- The app no longer calls `ipapi.co` automatically on first load.
- On first load it shows **“Choose a location to begin”** and offers:
  - **Use my location** — browser geolocation (`getCurrentPosition`), with
    network-assisted accuracy first.
  - **Use approximate location** — explicit IP lookup, clearly labelled.
  - **Search** — the existing Open-Meteo place search.
  - Saved places remain separate and are not treated as the current location.
- If the Permissions API already reports geolocation as granted, browser
  location is used automatically; if denied, the status explains the choice.
- A location summary shows the place, source, accuracy (when available) and
  location timezone. **Change location** clears the current location and returns
  to the chooser.
- Browser location is labelled by its actual accuracy, never “Exact GPS”.
- Location validation accepts zero latitude/longitude and rejects
  non-finite/out-of-range coordinates.
- A delayed IP/GPS/search response still cannot overwrite a newer selection
  (Phase 1 epoch/request guards).

### Device and location timezone

- Device IANA timezone is captured at startup.
- The summary shows the location timezone and, when different, the device
  timezone.
- If an **automatic IP** location is in a different timezone from the device, a
  warning asks the user to confirm or choose another location. Explicit remote
  searches are not treated as mistakes.
- Timeline and 72-hour list are formatted in the selected location timezone once
  the forecast loads; the note says device time is used until then.

### 72-hour outlook

- Added `generateSolarEvents(lat, lon, startMs, 72)` returning both sunrise and
  sunset events with bearings.
- Added a compact **Next 72 hours** list showing local date, time, type and
  bearing. It is a timing list; quality is assessed only for the selected event.
- The list is rendered before weather (so it survives a forecast failure) and
  re-rendered in location time after the forecast arrives.
- The Phase 1 countdown still selects the next opportunity and rolls over.

### Tests

Added tests for:

- no IP/geolocation request before the user chooses a location;
- explicit approximate-location choice;
- already-granted browser location with 120 m accuracy;
- IP-vs-device timezone mismatch warning and reset;
- 72-hour list containing both event types.

`npm test`: **17 passed**.

## Verification

- `npm test`: 17 passed.
- `npm run validate:html`: passes.
- Manual local Chrome run: initial chooser, explicit IP selection, deduplicated
  location label, summary with source/timezone, 72-hour list, countdown and score
  all render; no console errors.

## Remaining

- The scientific scoring model is unchanged from Phase 1 (still heuristic).
- The 72-hour list does not yet show per-event quality or “best upcoming”.
- The terrain/horizon input is still a fixed-minute slider, not a horizon angle.
- No diagnostics export, observations or light theme yet.
- No manual screen-reader or cross-browser testing yet.
