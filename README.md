# Sunclipse

**Predicting brilliant sunsights and sunclipses.**

→ [Live site](https://mgifford.github.io/sunclipse/)

A single, self-contained, accessible web page that gives a heuristic 0–100
quality guide for the next sunrise or sunset from your location and forecast
cloud data — and helps you plan when and where to look.

## Why visit?

→ **[Open Sunclipse](https://mgifford.github.io/sunclipse/)** — no account, no
install, no build step.

Weather apps tell you the temperature and a cloud icon. Sunclipse answers the
question you actually have when the sky starts to turn: **is this one worth
going outside for, and when and where should I look?**

- **Decide whether to go.** Get a quick quality guide for the next sunsight or
  sunclipse, based on cloud toward the Sun and overhead.
- **Leave at the right time.** A viewing timeline gives a recommended arrival,
  an estimated peak-colour window and a sensible cutoff — so you are not
  standing in a car park after the colour has gone.
- **Look the right way.** See the Sun's true compass bearing at the horizon,
  rather than a generic "look west", and adjust for the trees, hills or buildings
  blocking your local view.
- **Plan somewhere else.** Search any town or place, or save named places for a
  trip, a commute or a favourite photography spot.
- **Know what else is in the sky.** Moon phase, moonrise and moonset, the
  twilight windows worth arriving early or staying late for, and how far your
  horizon is.
- **Use it your way.** A single page that works on a phone or desktop, with
  keyboard and screen-reader support, reduced-motion handling, and an optional
  satellite map that only loads when you ask for it.

It is a guide, not a guarantee: skies change quickly, the forecast is coarse, and
the score is a heuristic rather than a calibrated probability. It is most useful
for a fast "should I grab my camera / go for a walk / stay out a little longer?"
check.

### Desktop and mobile

Location accuracy depends on the device and browser. Phones with GPS can often
provide a tight fix; desktop browsers usually fall back to Wi-Fi or network
positioning and may be less precise. Sunclipse asks you to choose:

- **Use my location** — browser geolocation (HTTPS and permission required).
- **Use approximate location** — an IP-derived city, clearly labelled.
- **Search** — any town or place, with saved places for later.

After a device fix, Sunclipse looks up the neighbourhood and city. The summary
shows the coordinates and puts the accuracy next to a human scale — for example
"about 35 m (a street or two)" — so the margin of error has something to be
measured against. A link opens the exact point on OpenStreetMap. The place name
is only as precise as the fix: a coarse fix names the city, not the
neighbourhood.

The location summary shows the source, place, accuracy and location timezone.
If an automatic approximate location is in a different timezone from your
device, the app asks you to confirm it. Every time is shown in the *selected
location's* timezone, not your device's.

## Why "sunsight" and "sunclipse"?

The words are [Buckminster Fuller's](https://buckminsterfuller.net/). He refused
to say *sunrise* and *sunset* because they carry a pre-Copernican picture of the
world — as if the Sun rose and fell around a stationary Earth. It doesn't; the
Earth turns. So he coined words built from what actually happens:

- **Sunsight** — the moment your part of the turning Earth rotates far enough for
  the Sun to come into sight (what we call *sunrise*).
- **Sunclipse** — the moment the Sun is eclipsed by the Earth's horizon as you
  rotate away from it (what we call *sunset*).

Read more: [Wikipedia](https://en.wikipedia.org/wiki/Buckminster_Fuller) ·
[Buckminster Fuller Institute](https://buckminsterfuller.net/) ·
[Celebrating word-making Buckminster](https://evangriffithnotes.com/celebrating-word-making-buckminster/) ·
[Fuller's 1972 Ford Hall Forum lecture](https://pastdaily.com/buckminster-fuller-has-a-few-words-for-you-1972-ford-hall-forum-lecture-past-daily-weekend-gallimaufry/)

## Features

- **Sunsight / sunclipse toggle** that defaults to whichever event is *next*
  (pre-dawn → sunsight, daytime → that evening's sunclipse, after dusk →
  tomorrow's sunsight).
- **Explicit location choice:** browser geolocation (GPS on supported devices,
  often network-assisted on desktops), approximate IP with consent, or a place
  search (Open-Meteo geocoding). Save named places to your browser. Source,
  resolved place, accuracy on a human scale, coordinates and timezone are
  shown; a device/location timezone mismatch is flagged for automatic IP
  locations.
- **True sun direction:** shows the compass bearing where the Sun meets the
  horizon (it's only due E/W at the equinoxes) and samples cloud toward it.
- **Viewing timeline** with a live countdown, a compact **next 72 hours** list of
  sunsights and sunclipses, and a terrain slider for how much your local horizon
  is blocked by trees or hills.
- **"Since your last visit"** — how the Sun has shifted (time of day + left/
  right) since you last checked that spot, day over day.
- **"Also in the sky"** — moon phase, moonrise/moonset, the twilight windows
  worth going out early or staying late for, and how far your horizon is.
- **Optional satellite cloud map** (Leaflet + a live infrared overlay) — loads
  only when you open it, so the page stays light otherwise.
- **Location-aware times** — every time is shown in the *location's* timezone,
  not your device's.

## How the prediction works

The current experimental model separates three things:

- **Total cloud** is the primary coverage value. The old mid/high layer average
  has been removed; layer percentages are shown as a vertical profile, not added
  together.
- **Illumination potential** looks at whether high or mid cloud is present to
  catch light.
- **Colour potential** combines a clear sunward horizon, high-cloud presence and
  a small haze qualifier. AOD is a minor modifier, not a 15 % “sweet spot”.
- **Observer visibility** uses local low cloud, mid cloud, horizontal
  visibility, precipitation and weather code. It applies a soft cap: a blocked
  local view cannot be rescued by a clear distant horizon.
- **Evidence quality** is separate from the score. Near-total cloud, missing
  aerosol or weather fields, an approximate IP location and coarse accuracy
  lower the evidence quality and are listed as reasons.

Missing essential cloud/humidity/visibility data produces **“Insufficient
data”** rather than a score. Aerosol and precipitation/weather-code fields are
optional qualifiers. The old additive model is retained in code for offline
comparison as `computeScoreV1`; it is not used for the headline result.

Bands: 90–100 *High colour potential (provisional)* · 70–89 *Good colour
potential (provisional)* · 45–69 *Mixed colour potential* · 0–44 *Low / obscured
(provisional)*. These are planning heuristics, not a calibrated probability; the
model is being reviewed against observations.

## Data sources (all free, no API key)

- **Solar & lunar times/positions:** [SunCalc](https://github.com/mourner/suncalc)
  (client-side).
- **Cloud, humidity, visibility, precipitation, weather code, elevation,
  timezone:** [Open-Meteo](https://open-meteo.com/) forecast + geocoding APIs.
- **Place names for a device fix:** [BigDataCloud](https://www.bigdatacloud.com/)
  free client-side reverse geocoding. No key; called only for a browser location
  fix — never for a searched or IP location — and only with that fix's
  coordinates. The request also carries your IP address, as any web request
  does.
- **Aerosol optical depth:** Open-Meteo Air Quality API.
- **Satellite cloud overlay (optional map):**
  [RainViewer](https://www.rainviewer.com/) over a
  [CARTO](https://carto.com/) / [OpenStreetMap](https://www.openstreetmap.org/)
  base.

## Accessibility

Designed for WCAG 2.2 AA: high-contrast dark theme (≥4.5:1), visible
`:focus-visible` outlines, 44×44 px page controls, a `rem`-based layout tested at
200 % zoom, semantic landmarks and heading order, `aria-live` status and
prediction regions, and `aria-describedby` on the data cards. Coined words are
always paired with the familiar ones, and the satellite map is an *optional
visual extra* — the text cloud figures remain the accessible source of truth.
The optional map uses Leaflet's own controls; its zoom buttons are enlarged to
44 px. Accessibility is checked
with automated tools and keyboard review; dynamic states are still being audited,
and automated checks alone are not a claim of full compliance.

## Sustainability

No framework, no build step, no analytics or tracking, system fonts. The page
does contact the data providers listed above (IP location, weather, geocoding,
and—only when you open it—the map). The satellite map's library and tiles load
only on request. (A response-caching pass to cut repeat API calls is a planned
improvement.)

## Deploy

It is a static site: `index.html` plus the vendored `vendor/suncalc.js`. Upload
those files to any web host, keeping the `vendor/` directory next to
`index.html`.

- Serve it over **HTTPS** — browser location needs a secure origin.
- No server-side code, database, build step, or API key. Works at the site root
  or any subfolder.
- SunCalc is vendored locally, so solar calculations do not depend on a CDN.

### Development and tests

```sh
npm ci
npm test              # Playwright browser regression tests
npm run validate:html # HTML validation
```

The tests mock the weather, geocoding and IP APIs. They do not call live
services. On a workstation with Google Chrome installed, Playwright uses that
Chrome channel; CI installs its own Chromium.

### Optional: CARTO basemap key

The satellite map works with **no key** (keyless Esri imagery). To use CARTO's
basemap instead, add a `CARTO_API` repository secret; the GitHub Actions
workflow injects it at deploy time and falls back to Esri when it is absent.
Set **Settings → Pages → Source** to **GitHub Actions** so the workflow is the
live source, and push to `main`. The workflow runs HTML validation and the
browser regression tests before it publishes, then smoke-tests the deployed URL.

⚠️ The key is **public** in the served page — a browser map can't hide it.
Restrict the CARTO key to your site's domain in the CARTO dashboard; the secret
only keeps the literal out of the git history.

## Licence

[GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). Fork freely,
modify, and distribute — provided your modifications, including any offered over
a network, remain open source under the same licence.
