import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const BANGKOK = { latitude: 13.7563, longitude: 100.5018 };

// Every browser test gets deterministic geography. A test that needs a
// different response registers its own route after this one (Playwright
// resolves the newest matching route first).
test.beforeEach(async ({ page }) => {
  await page.route("**/overpass-api.de/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ elements: [] })
    })
  );
  await page.route("**/v1/elevation**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ elevation: new Array(51).fill(5) })
    })
  );
});

function hoursFrom(baseMs, back = 24, forward = 96) {
  const start = Math.floor(baseMs / 3_600_000) * 3_600 - back * 3_600;
  const out = [];
  for (let i = 0; i <= back + forward; i++) out.push(start + i * 3_600);
  return out;
}

function fill(times, value) {
  return times.map(() => value);
}

function forecastFixture(overrides = {}, baseMs = Date.now()) {
  const times = hoursFrom(baseMs);
  const values = {
    cloud_cover: 100,
    cloud_cover_low: 1,
    cloud_cover_mid: 34,
    cloud_cover_high: 100,
    relative_humidity_2m: 73,
    visibility: 19_700,
    precipitation: 0,
    weather_code: 3,
    ...overrides
  };
  return {
    latitude: BANGKOK.latitude,
    longitude: BANGKOK.longitude,
    elevation: 4,
    timezone: "Asia/Bangkok",
    utc_offset_seconds: 25_200,
    hourly: {
      time: times,
      cloud_cover: fill(times, values.cloud_cover),
      cloud_cover_low: fill(times, values.cloud_cover_low),
      cloud_cover_mid: fill(times, values.cloud_cover_mid),
      cloud_cover_high: fill(times, values.cloud_cover_high),
      relative_humidity_2m: fill(times, values.relative_humidity_2m),
      visibility: fill(times, values.visibility),
      precipitation: fill(times, values.precipitation),
      weather_code: fill(times, values.weather_code)
    }
  };
}

function airQualityFixture(aod = 0.19, baseMs = Date.now()) {
  const times = hoursFrom(baseMs);
  return {
    latitude: BANGKOK.latitude,
    longitude: BANGKOK.longitude,
    timezone: "GMT",
    utc_offset_seconds: 0,
    hourly: { time: times, aerosol_optical_depth: fill(times, aod) }
  };
}

async function mockIp(page, coords = BANGKOK) {
  await page.route("**/ipapi.co/**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({
        latitude: coords.latitude,
        longitude: coords.longitude,
        city: "Bangkok",
        region: "Bangkok",
        country_name: "Thailand"
      })
    })
  );
}

// The app now requests the observer point and the three corridor points in
// one batched call (comma-separated latitude/longitude), so Open-Meteo's
// real response — and this mock — is an array of four per-point results in
// that order. All four get the same fixture unless the caller varies it.
function forecastBatch(forecast) {
  var point = forecast || forecastFixture();
  return [point, point, point, point];
}

async function mockWeather(page, { forecast, aq } = {}) {
  await page.route("**/v1/air-quality**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(aq || airQualityFixture())
    })
  );
  await page.route("**/v1/forecast**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(forecastBatch(forecast))
    })
  );
}

async function mockSearch(page, results) {
  await page.route("**/v1/search**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ results })
    })
  );
}

// Shape of a real BigDataCloud client reverse-geocode response for Bangkok.
// "Bangkok" and "Krung Thep Maha Nakhon" are the same area under two names.
function placeFixture(overrides = {}) {
  return {
    latitude: BANGKOK.latitude,
    longitude: BANGKOK.longitude,
    lookupSource: "coordinates",
    locality: "Bowon Niwet",
    city: "Bangkok",
    principalSubdivision: "Krung Thep Maha Nakhon",
    countryName: "Thailand",
    localityInfo: {
      administrative: [
        { name: "Thailand", wikidataId: "Q869" },
        { name: "Bangkok", wikidataId: "Q1861" },
        { name: "Krung Thep Maha Nakhon", wikidataId: "Q1861" },
        { name: "Phra Nakhon", wikidataId: "Q1525441" },
        { name: "Bowon Niwet", wikidataId: "Q1600000" }
      ]
    },
    ...overrides
  };
}

async function mockPlace(page, place) {
  await page.route("**/reverse-geocode-client**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(place || placeFixture())
    })
  );
}

async function grantBrowserLocation(page, context, accuracy = 35) {
  await context.grantPermissions(["geolocation"], { origin: "http://127.0.0.1:4173" });
  const client = await context.newCDPSession(page);
  await client.send("Emulation.setGeolocationOverride", {
    latitude: BANGKOK.latitude,
    longitude: BANGKOK.longitude,
    accuracy
  });
}

async function load(page, { chooseIp = true } = {}) {
  await page.goto("/");
  if (chooseIp) await page.locator("#ip-btn").click();
  await expect(page.locator("#timeline-section")).toBeVisible();
}

// --- Deterministic geography fixtures for the browser tests -------------
const GEO_SUNRISE_TIME = new Date("2026-11-30T23:10:00Z"); // 06:10 Bangkok
const GEO_SUNRISE_BEARING = 112;
// The module rounds an IP location to three decimals before querying.
const GEO_ORIGIN = { latitude: 13.756, longitude: 100.502 };

function destPoint(lat, lon, bearingDeg, distanceM) {
  const angular = distanceM / 6_371_000;
  const bearing = (bearingDeg * Math.PI) / 180;
  const p1 = (lat * Math.PI) / 180;
  const l1 = (lon * Math.PI) / 180;
  const sinP2 = Math.sin(p1) * Math.cos(angular) +
    Math.cos(p1) * Math.sin(angular) * Math.cos(bearing);
  const p2 = Math.asin(Math.max(-1, Math.min(1, sinP2)));
  const l2 = l1 + Math.atan2(
    Math.sin(bearing) * Math.sin(angular) * Math.cos(p1),
    Math.cos(angular) - Math.sin(p1) * Math.sin(p2)
  );
  return { lat: (p2 * 180) / Math.PI, lon: ((l2 * 180) / Math.PI + 540) % 360 - 180 };
}

function geoRect(bearing, distance, lengthM = 90, depthM = 50) {
  const centre = destPoint(GEO_ORIGIN.latitude, GEO_ORIGIN.longitude, bearing, distance);
  const b = (bearing * Math.PI) / 180;
  const along = { x: Math.sin(b), y: Math.cos(b) };
  const perp = { x: Math.cos(b), y: -Math.sin(b) };
  const corners = [
    [-depthM / 2, -lengthM / 2],
    [-depthM / 2, lengthM / 2],
    [depthM / 2, lengthM / 2],
    [depthM / 2, -lengthM / 2]
  ].map(([da, dp]) => {
    const east = along.x * da + perp.x * dp;
    const north = along.y * da + perp.y * dp;
    return {
      lat: centre.lat + north / 110540,
      lon: centre.lon + east / (111320 * Math.cos((GEO_ORIGIN.latitude * Math.PI) / 180))
    };
  });
  corners.push({ ...corners[0] });
  return corners;
}

function geoBuilding({ id, name, bearing, distance, height = null, levels = null }) {
  const tags = { building: "yes" };
  if (name) tags.name = name;
  if (height !== null) tags.height = String(height);
  if (levels !== null) tags["building:levels"] = String(levels);
  return { type: "way", id, tags, geometry: geoRect(bearing, distance) };
}

function geoPayload(buildings) {
  return { elements: buildings };
}

async function mockGeo(page, buildings, { delayMs = 0, status = 200 } = {}) {
  await page.route("**/overpass-api.de/**", async (route) => {
    if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs));
    return route.fulfill({
      status,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: status === 200 ? JSON.stringify(geoPayload(buildings)) : "{}"
    });
  });
}

async function fastGeo(page) {
  // The real requestIdleCallback can wait two seconds under Playwright's fake
  // clock. Fall back to the module's setTimeout path so tests stay quick.
  await page.addInitScript(() => { window.requestIdleCallback = undefined; });
}

async function mockLeaflet(page) {
  await page.addInitScript(() => {
    const append = Node.prototype.appendChild;
    Node.prototype.appendChild = function (node) {
      if (node && node.tagName === "SCRIPT" && node.src && node.src.indexOf("leaflet") !== -1) {
        node.removeAttribute("integrity");
      }
      if (node && node.tagName === "LINK" && node.href && node.href.indexOf("leaflet") !== -1) {
        node.removeAttribute("integrity");
      }
      return append.call(this, node);
    };
  });
  await page.route("**/leaflet.min.css", (route) =>
    route.fulfill({ status: 200, contentType: "text/css", body: ".leaflet-container{height:100%}" })
  );
  await page.route("**/leaflet.min.js", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/javascript",
      body: `window.L = (function () {
        function layer() {
          return {
            addTo: function () { return this; },
            bindPopup: function () { return this; },
            bindTooltip: function () { return this; },
            clearLayers: function () {}
          };
        }
        function map() {
          return {
            setView: function () { return this; },
            addLayer: function () { return this; },
            fitBounds: function () { return this; },
            invalidateSize: function () {},
            getZoom: function () { return 14; },
            removeLayer: function () {}
          };
        }
        return {
          map: map,
          tileLayer: layer,
          layerGroup: layer,
          circle: layer,
          circleMarker: layer,
          polygon: layer,
          polyline: layer,
          latLngBounds: function () {
            return { extend: function () { return this; }, isValid: function () { return true; } };
          }
        };
      })();`
    })
  );
}

test("does not request IP or geolocation until the user chooses a location", async ({ page }) => {
  let ipRequests = 0;
  await page.route("**/ipapi.co/**", (route) => {
    ipRequests++;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({ latitude: 13.7563, longitude: 100.5018, city: "Bangkok" })
    });
  });
  await mockWeather(page);
  await page.goto("/");

  await expect(page.locator("#status-text")).toContainText("Choose a location");
  await expect(page.locator("#timeline-section")).toBeHidden();
  expect(ipRequests).toBe(0);

  await page.locator("#ip-btn").click();
  await expect(page.locator("#timeline-section")).toBeVisible();
  expect(ipRequests).toBe(1);
  await expect(page.locator("#location-detail")).toContainText("Approximate IP");
  await expect(page.locator("#location-detail")).toContainText("Asia/Bangkok");
});

test("uses an already-granted browser location and shows accuracy", async ({ page, context }) => {
  await grantBrowserLocation(page, context, 120);
  await mockPlace(page);
  await mockWeather(page);

  await page.goto("/");
  await expect(page.locator("#status-text")).toContainText("Browser location");
  await expect(page.locator("#status-text")).toContainText("120 m");
  await expect(page.locator("#location-detail")).toContainText("Browser location");
  await expect(page.locator("#location-detail")).toContainText("a city block");
  await expect(page.locator("#timeline-section")).toBeVisible();
});

test("names the neighbourhood and explains the accuracy for a browser fix", async ({ page, context }) => {
  await grantBrowserLocation(page, context, 35);
  await mockPlace(page);
  await mockWeather(page);

  await page.goto("/");
  const status = page.locator("#status-text");
  await expect(status).toContainText("Bowon Niwet");
  await expect(status).toContainText("Bangkok, Thailand");
  await expect(status).toContainText("35 m");
  // The official name of Bangkok is the same area, not a second place.
  await expect(status).not.toContainText("Krung Thep Maha Nakhon");

  const detail = page.locator("#location-detail");
  await expect(detail).toContainText("a street or two");
  await expect(detail).toContainText("13.7563° N, 100.5018° E");
  await expect(detail).toContainText("Asia/Bangkok");

  const link = detail.getByRole("link", { name: /OpenStreetMap/ });
  await expect(link).toHaveAttribute("href", /mlat=13\.7563/);
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(detail).toContainText("opens in a new tab");

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});

test("does not claim a neighbourhood when the browser fix is coarse", async ({ page, context }) => {
  await grantBrowserLocation(page, context, 5000);
  await mockPlace(page);
  await mockWeather(page);

  await page.goto("/");
  const status = page.locator("#status-text");
  await expect(status).toContainText("Bangkok, Thailand");
  await expect(status).not.toContainText("Bowon Niwet");
  await expect(page.locator("#location-detail")).toContainText("a district or town");
});

test("a failed place lookup still leaves the fix and coordinates usable", async ({ page, context }) => {
  await grantBrowserLocation(page, context, 35);
  await page.route("**/reverse-geocode-client**", (route) => route.abort());
  await mockWeather(page);

  await page.goto("/");
  await expect(page.locator("#status-text")).toContainText("Browser location");
  await expect(page.locator("#status-text")).toContainText("35 m");
  await expect(page.locator("#location-detail")).toContainText("My location");
  await expect(page.locator("#location-detail")).toContainText("13.7563° N, 100.5018° E");
  await expect(page.locator("#app-alert")).toBeHidden();
});

test("place names are only looked up for a browser fix, not an IP location", async ({ page }) => {
  let placeRequests = 0;
  await page.route("**/reverse-geocode-client**", (route) => {
    placeRequests++;
    return route.abort();
  });
  await mockIp(page);
  await mockWeather(page);
  await load(page);

  await expect(page.locator("#location-detail")).toContainText("Approximate IP");
  expect(placeRequests).toBe(0);
});

test("shows a 72-hour outlook with both event types", async ({ page }) => {
  await mockIp(page);
  await mockWeather(page);
  await load(page);

  await expect(page.locator("#outlook-section")).toBeVisible();
  await expect(page.locator("#outlook-list li")).not.toHaveCount(0);
  await expect(page.locator("#outlook-list")).toContainText("Sunsight (sunrise)");
  await expect(page.locator("#outlook-list")).toContainText("Sunclipse (sunset)");
});

test.describe("timezone mismatch", () => {
  test.use({ timezoneId: "America/Toronto" });

  test("warns when an IP-derived location is in another timezone", async ({ page }) => {
    await mockIp(page);
    await mockWeather(page);
    await load(page);

    await expect(page.locator("#tz-warning")).toBeVisible();
    await expect(page.locator("#tz-warning-text")).toContainText("Asia/Bangkok");
    await expect(page.locator("#tz-warning-text")).toContainText("America/Toronto");

    await page.locator("#tz-change-btn").click();
    await expect(page.locator("#timeline-section")).toBeHidden();
    await expect(page.locator("#status-text")).toContainText("Choose a location");
  });
});

test("default page has no axe violations or uncaught errors", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await mockIp(page);
  await mockWeather(page);
  await load(page);

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
  expect(errors).toEqual([]);
});

test("all-null weather shows insufficient data, not a fabricated score", async ({ page }) => {
  await mockIp(page);
  await mockWeather(page, {
    forecast: forecastFixture({
      cloud_cover: null,
      cloud_cover_low: null,
      cloud_cover_mid: null,
      cloud_cover_high: null,
      relative_humidity_2m: null,
      visibility: null
    }),
    aq: airQualityFixture(null)
  });

  await load(page);
  await expect(page.locator("#score-badge")).toHaveText("Insufficient data");
  await expect(page.locator("#radial-number")).toHaveText("–");
  await expect(page.locator("#score-summary")).toContainText("essential cloud or visibility fields");
});

test("local obstruction soft-caps the v2 quality score", async ({ page }) => {
  await mockIp(page);
  await mockWeather(page, {
    forecast: forecastFixture({
      cloud_cover: 100,
      cloud_cover_low: 100,
      cloud_cover_mid: 0,
      cloud_cover_high: 100,
      relative_humidity_2m: 50,
      visibility: 20_000
    })
  });

  await load(page);
  await expect(page.locator("#score-badge")).toContainText("Low");
  const score = Number(await page.locator("#radial-number").textContent());
  expect(score).toBeLessThan(45);
});

test("near-total cloud lowers evidence quality and names the uncertainty", async ({ page }) => {
  await mockIp(page);
  await mockWeather(page);

  await load(page);
  await expect(page.locator("#evidence-note")).toContainText("Evidence quality: lower");
  await expect(page.locator("#evidence-note")).toContainText("optical thickness");
});

for (const field of ["relative_humidity_2m", "visibility"]) {
  test(`missing ${field} is insufficient, not favourable`, async ({ page }) => {
    await mockIp(page);
    await mockWeather(page, {
      forecast: forecastFixture({ [field]: null })
    });

    await load(page);
    await expect(page.locator("#score-badge")).toHaveText("Insufficient data");
    await expect(page.locator("#radial-number")).toHaveText("–");
  });
}

test("a failed forecast clears the previous location result", async ({ page }) => {
  let fail = false;
  await mockIp(page);
  await page.route("**/v1/air-quality**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(airQualityFixture())
    })
  );
  await page.route("**/v1/forecast**", (route) =>
    fail
      ? route.fulfill({
          status: 500,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: "{}"
        })
      : route.fulfill({
          status: 200,
          contentType: "application/json",
          headers: { "access-control-allow-origin": "*" },
          body: JSON.stringify(forecastBatch())
        })
  );
  await mockSearch(page, [
    { name: "Toronto", admin1: "Ontario", country: "Canada", latitude: 43.6532, longitude: -79.3832 }
  ]);

  await load(page);
  await expect(page.locator("#score-badge")).toContainText("colour potential");
  fail = true;

  await page.fill("#loc-input", "Toronto");
  await page.press("#loc-input", "Enter");
  await page.getByRole("button", { name: /Toronto/ }).click();

  await expect(page.locator("#app-alert")).toContainText("couldn’t load the weather forecast");
  await expect(page.locator("#score-section")).toBeHidden();
  await expect(page.locator("#data-section")).toBeHidden();
  await expect(page.locator("#timeline-section")).toBeVisible();
  await expect(page.locator("#countdown-value")).not.toHaveText("00:00");
  await expect(page.locator("#retry-btn")).toBeVisible();

  fail = false;
  await page.locator("#retry-btn").click();
  await expect(page.locator("#score-badge")).toContainText("colour potential");
});

test("a delayed response for place A cannot overwrite place B", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sunclipse.savedPlaces", JSON.stringify([
      { name: "Place A", lat: 13.75, lon: 100.5 },
      { name: "Place B", lat: 45.42, lon: -75.7 }
    ]));
  });
  await mockIp(page);
  await page.route("**/v1/air-quality**", (route) =>
    route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(airQualityFixture())
    })
  );
  await page.route("**/v1/forecast**", async (route) => {
    const url = new URL(route.request().url());
    // The observer point is the first of the four comma-joined coordinates.
    const lat = Number(url.searchParams.get("latitude").split(",")[0]);
    const isA = lat < 30;
    if (isA) await new Promise((resolve) => setTimeout(resolve, 1500));
    const values = isA
      ? { cloud_cover_mid: 90, cloud_cover_high: 90, relative_humidity_2m: 10 }
      : { cloud_cover_mid: 5, cloud_cover_high: 5, relative_humidity_2m: 95 };
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(forecastBatch(forecastFixture(values)))
    });
  });

  await load(page);
  await expect(page.locator("#saved-wrap")).toBeVisible();
  await page.getByRole("button", { name: "Place A", exact: true }).click();
  await page.getByRole("button", { name: "Place B", exact: true }).click();

  await expect(page.locator("#status-text")).toContainText("Saved: Place B");
  await expect(page.locator("#m-mid")).toHaveText("5%");
  await expect(page.locator("#m-humidity")).toHaveText("95%");
});

test("a peak-window countdown never shows 00:00 against a past start", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-29T23:10:00Z") }); // 06:10 Bangkok
  await mockIp(page);
  await mockWeather(page, {
    forecast: forecastFixture({}, Date.parse("2026-11-29T23:10:00Z")),
    aq: airQualityFixture(0.19, Date.parse("2026-11-29T23:10:00Z"))
  });

  await load(page);
  await expect(page.locator("#countdown-value")).not.toHaveText("00:00");
  await expect(page.locator("#countdown-label")).toContainText("left in Estimated Colour Peak");
});

test("search results use a separate live region and restore focus", async ({ page }) => {
  await mockIp(page);
  await mockWeather(page);
  await mockSearch(page, [
    { name: "Toronto", admin1: "Ontario", country: "Canada", latitude: 43.6532, longitude: -79.3832 }
  ]);

  await load(page);
  await page.fill("#loc-input", "Toronto");
  await page.press("#loc-input", "Enter");
  await expect(page.locator("#loc-results button")).toHaveCount(1);
  await expect(page.locator("#loc-results [role=status]")).toHaveCount(0);
  await expect(page.locator("#search-status")).toContainText("1 place found");

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);

  await page.locator("#loc-results button").click();
  await expect(page.locator("#main")).toBeFocused();
});

test("a delayed IP response cannot replace a saved-place selection", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("sunclipse.savedPlaces", JSON.stringify([
      { name: "Ottawa, Ontario, Canada", lat: 45.4215, lon: -75.6972 }
    ]));
  });
  await page.route("**/ipapi.co/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2000));
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify({
        latitude: 13.7563, longitude: 100.5018,
        city: "Bangkok", region: "Bangkok", country_name: "Thailand"
      })
    });
  });
  await mockWeather(page);

  await page.goto("/");
  await expect(page.locator("#saved-wrap")).toBeVisible();
  await page.locator("#ip-btn").click();
  await page.getByRole("button", { name: "Ottawa, Ontario, Canada", exact: true }).click();
  await expect(page.locator("#status-text")).toContainText("Saved: Ottawa");
  await page.waitForTimeout(2300);
  await expect(page.locator("#status-text")).toContainText("Saved: Ottawa");
  await expect(page.locator("#status-text")).not.toContainText("Bangkok");
});

test("a denied geolocation permission is reported as blocked, not timed out", async ({ page }) => {
  await mockIp(page);
  await mockWeather(page);
  await page.addInitScript(() => {
    navigator.geolocation.getCurrentPosition = (ok, fail) =>
      fail({ code: 1, message: "User denied Geolocation" });
  });

  await load(page);
  await page.locator("#gps-btn").click();
  await expect(page.locator("#app-alert")).toContainText("Location is blocked");
  await expect(page.locator("#app-alert")).not.toContainText("timed out");
  await expect(page.locator("#gps-btn")).toBeEnabled();
});

test("a failed map library leaves the map hidden and resets the toggle", async ({ page }) => {
  await page.route("**/leaflet.min.js", (route) => route.abort());
  await mockIp(page);
  await mockWeather(page);
  await load(page);

  await page.locator("#map-toggle").click();
  await expect(page.locator("#app-alert")).toContainText("Couldn’t load the map library");
  await expect(page.locator("#cloud-map")).toBeHidden();
  await expect(page.locator("#map-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#map-toggle-text")).toHaveText("Show satellite cloud map");
});

test("skip link moves focus to the main landmark", async ({ page }) => {
  await mockIp(page);
  await mockWeather(page);
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.locator(".skip-link")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.locator("#main")).toBeFocused();
});

test("an expired viewing window rolls over to the next opportunity", async ({ page }) => {
  const base = Date.parse("2026-11-29T23:10:00Z"); // 06:10 Bangkok
  await page.clock.install({ time: new Date(base) });
  await mockIp(page);
  await mockWeather(page, { forecast: forecastFixture({}, base), aq: airQualityFixture(0.19, base) });

  await load(page);
  await expect(page.locator('input[name="mode"][value="sunrise"]')).toBeChecked();

  await page.clock.fastForward(50 * 60 * 1000); // past the 06:51 cutoff
  await expect(page.locator('input[name="mode"][value="sunset"]')).toBeChecked();
  await expect(page.locator("#timeline-note")).toContainText("Next sunclipse");
});

test("does not request geography before the user chooses a location", async ({ page }) => {
  let geographyRequests = 0;
  page.on("request", (request) => {
    const url = request.url();
    if (url.includes("overpass-api.de") || url.includes("/v1/elevation")) {
      geographyRequests++;
    }
  });
  await page.goto("/");
  await page.waitForTimeout(600);
  expect(geographyRequests).toBe(0);
});

test("adds a named landmark without delaying the forecast", async ({ page }) => {
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await mockGeo(page, [
    geoBuilding({ id: 1, name: "Sentry Tower", bearing: 112, distance: 500, height: 60 })
  ], { delayMs: 1500 });

  await page.goto("/");
  await page.locator("#ip-btn").click();
  await expect(page.locator("#timeline-section")).toBeVisible();
  await expect(page.locator("#score-section")).toBeVisible();
  await page.clock.runFor(400);

  // The compass and the atmospheric forecast are already usable while the
  // optional geographic request is still in flight.
  await expect(page.locator("#where-primary")).toHaveText(/Look ESE/);
  await expect(page.locator("#score-section")).toContainText(/colour potential/);

  await expect(page.locator("#where-primary")).toContainText("Sentry Tower", { timeout: 10_000 });
  await expect(page.locator("#where-obstruction")).toContainText("may hide the Sun");
  await expect(page.locator("#where-data")).toContainText("OpenStreetMap");
});

test("a failed landmark lookup falls back to the compass without an error", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await mockGeo(page, [], { status: 504 });

  await load(page);
  await page.clock.runFor(400);
  await expect(page.locator("#where-primary")).toContainText("Look ESE");
  await expect(page.locator("#where-status")).toContainText("unavailable");
  await expect(page.locator("#where-data")).toContainText("unavailable");
  await expect(page.locator("#timeline-section")).toBeVisible();
  await expect(page.locator("#score-section")).toBeVisible();
  expect(errors).toEqual([]);
});

test("countdown ticks do not request geography again", async ({ page }) => {
  let geographyRequests = 0;
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await page.route("**/overpass-api.de/**", (route) => {
    geographyRequests++;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(geoPayload([
        geoBuilding({ id: 1, name: "Sentry Tower", bearing: 112, distance: 500, height: 60 })
      ]))
    });
  });

  await load(page);
  await expect(page.locator("#where-primary")).toContainText("Sentry Tower", { timeout: 10_000 });
  const afterFirst = geographyRequests;
  await page.clock.runFor(5 * 60 * 1000);
  expect(geographyRequests).toBe(afterFirst);
});

test("a reload reuses cached building geometry", async ({ page }) => {
  let geographyRequests = 0;
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await page.route("**/overpass-api.de/**", (route) => {
    geographyRequests++;
    return route.fulfill({
      status: 200,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: JSON.stringify(geoPayload([
        geoBuilding({ id: 1, name: "Sentry Tower", bearing: 112, distance: 500, height: 60 })
      ]))
    });
  });

  await load(page);
  await expect(page.locator("#where-primary")).toContainText("Sentry Tower", { timeout: 10_000 });
  expect(geographyRequests).toBe(1);

  await page.reload();
  await page.locator("#ip-btn").click();
  await expect(page.locator("#where-primary")).toContainText("Sentry Tower", { timeout: 10_000 });
  expect(geographyRequests).toBe(1);
});

test("a coarse IP location gives a broad direction, not a side claim", async ({ page }) => {
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await mockGeo(page, [
    geoBuilding({ id: 1, name: "Far Tower", bearing: 120, distance: 400, height: 60 })
  ]);

  await load(page);
  await expect(page.locator("#where-primary")).toContainText("Far Tower", { timeout: 10_000 });
  await expect(page.locator("#where-primary")).toContainText("in the direction of");
  await expect(page.locator("#where-accuracy")).toContainText("broad direction");
});

test("the viewing-direction map is opt-in and has a text alternative", async ({ page }) => {
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await mockGeo(page, [
    geoBuilding({ id: 1, name: "Sentry Tower", bearing: 112, distance: 500, height: 60 }),
    geoBuilding({ id: 2, name: "Left Tower", bearing: 104, distance: 420, height: 20 }),
    geoBuilding({ id: 3, name: "Right Tower", bearing: 120, distance: 460, height: 20 })
  ]);
  await mockLeaflet(page);

  await load(page);
  await expect(page.locator("#where-primary")).toContainText("Sentry Tower", { timeout: 10_000 });

  await expect(page.locator("#view-map")).toBeHidden();
  await expect(page.locator("#view-map-toggle")).toHaveAttribute("aria-expanded", "false");
  await expect(page.locator("#view-map-text")).toBeHidden();
  await expect(page.locator("#view-map-text li")).not.toHaveCount(0);

  await page.locator("#view-map-toggle").click();
  await expect(page.locator("#view-map")).toBeVisible();
  await expect(page.locator("#view-map-text")).toBeVisible();
  await expect(page.locator("#view-map-heading")).toBeVisible();
  await expect(page.locator("#view-map-help")).toContainText("OpenStreetMap");
  await expect(page.locator("#view-map-toggle")).toHaveAttribute("aria-expanded", "true");
  await expect(page.locator("#view-map-text")).toContainText("Sentry Tower");

  const axe = await new AxeBuilder({ page }).analyze();
  expect(axe.violations).toEqual([]);
});

test("OSM names are treated as text, not HTML", async ({ page }) => {
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await mockGeo(page, [
    geoBuilding({
      id: 1,
      name: '<img src=x onerror="window.__osmXss = true">',
      bearing: 112,
      distance: 500,
      height: 60
    })
  ]);

  await load(page);
  await expect(page.locator("#where-primary")).toContainText("img src=x", { timeout: 10_000 });
  expect(await page.locator("#where-primary img").count()).toBe(0);
  expect(await page.evaluate(() => window.__osmXss)).toBeUndefined();
});

test("landmark geography does not change the atmospheric score", async ({ page }) => {
  await page.clock.install({ time: GEO_SUNRISE_TIME });
  await fastGeo(page);
  await mockIp(page);
  await mockWeather(page);
  await mockGeo(page, [
    geoBuilding({ id: 1, name: "Sentry Tower", bearing: 112, distance: 500, height: 60 })
  ]);

  await load(page);
  await expect(page.locator("#where-primary")).toContainText("Sentry Tower", { timeout: 10_000 });
  const withGeometry = await page.locator("#radial-number").textContent();

  await page.route("**/overpass-api.de/**", (route) =>
    route.fulfill({
      status: 504,
      contentType: "application/json",
      headers: { "access-control-allow-origin": "*" },
      body: "{}"
    })
  );
  // Clear the geography cache so the second load exercises the failure path
  // rather than reusing the first load's geometry.
  await page.evaluate(() => window.localStorage.clear());
  await page.reload();
  await page.locator("#ip-btn").click();
  await expect(page.locator("#where-status")).toContainText("unavailable", { timeout: 10_000 });
  await expect(page.locator("#score-section")).toBeVisible();
  const withoutGeometry = await page.locator("#radial-number").textContent();

  expect(withoutGeometry).toBe(withGeometry);
  await expect(page.locator("#where-primary")).toContainText("Look ESE");
});
