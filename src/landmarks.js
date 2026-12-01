/**
 * Sunclipse landmark guidance — pure geospatial module.
 *
 * This file has no DOM or network dependencies at import time. The browser
 * loads it with a dynamic `import()`; Node's test runner imports it directly.
 * Network and storage are injected by the caller, so every test is offline.
 *
 * Design limits (see docs/reviews/landmark-reconciliation.md):
 * - one bounded Overpass wedge per location, never a full circle;
 * - no retry loop, no background refresh, no request on countdown ticks;
 * - missing height is unknown, never zero;
 * - a mapped footprint is an obstruction candidate, not confirmed visibility;
 * - no clock-time obstruction prediction while observer height is unknown.
 */

export const GEO_SCHEMA_VERSION = 1;
export const DEFAULT_RADIUS_M = 1500;
export const DEFAULT_HALF_WIDTH_DEG = 18;
export const MAX_OVERPASS_ELEMENTS = 900;
export const MAX_RESPONSE_BYTES = 2_000_000;
export const MAX_DAILY_REQUESTS = 3;
export const BUILDING_TTL_MS = 7 * 24 * 60 * 60 * 1000;
export const DEM_TTL_MS = 30 * 24 * 60 * 60 * 1000;
export const FAILURE_COOLDOWN_MS = 10 * 60 * 1000;
export const CACHE_KEY = "sunclipse.geo.v1";
export const DEM_CACHE_KEY = "sunclipse.geo.dem.v1";
export const BUDGET_KEY = "sunclipse.geo.budget.v1";
export const MAX_CACHE_PLACES = 3;
export const MAX_CACHE_CHARS = 1_500_000;
export const EYE_HEIGHT_M = 1.7;
export const EARTH_RADIUS_M = 6_371_000;
export const REFRACTION_FACTOR = 7 / 6;
export const COMPASS_16 = [
  "N", "NNE", "NE", "ENE", "E", "ESE", "SE", "SSE",
  "S", "SSW", "SW", "WSW", "W", "WNW", "NW", "NNW"
];

const OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter";
const ELEVATION_ENDPOINT = "https://api.open-meteo.com/v1/elevation";
const TERRAIN_DISTANCES_M = [300, 600, 1000, 1500, 2200, 3200, 4500, 6000, 7200, 8000];

/* ============================================================
   Small numeric helpers
============================================================ */

export function clamp(value, lo, hi) {
  return Math.max(lo, Math.min(hi, value));
}

export function deg2rad(deg) {
  return (deg * Math.PI) / 180;
}

export function rad2deg(rad) {
  return (rad * 180) / Math.PI;
}

export function normalizeBearing(deg) {
  if (!Number.isFinite(deg)) return NaN;
  return ((deg % 360) + 360) % 360;
}

/** Signed difference in (−180, 180]. Negative means left of the reference. */
export function wrap180(deg) {
  if (!Number.isFinite(deg)) return NaN;
  let value = ((deg + 180) % 360 + 360) % 360 - 180;
  if (value === -180) value = 180;
  return value;
}

export function bearingToCardinal(deg) {
  if (!Number.isFinite(deg)) return "";
  return COMPASS_16[Math.round(normalizeBearing(deg) / 22.5) % 16];
}

/** Great-circle distance in metres. */
export function haversineMeters(lat1, lon1, lat2, lon2) {
  const p1 = deg2rad(lat1);
  const p2 = deg2rad(lat2);
  const dp = p2 - p1;
  const dl = deg2rad(lon2 - lon1);
  const a = Math.sin(dp / 2) ** 2 +
    Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/** Initial compass bearing from point 1 to point 2. */
export function bearingBetween(lat1, lon1, lat2, lon2) {
  const p1 = deg2rad(lat1);
  const p2 = deg2rad(lat2);
  const dl = deg2rad(lon2 - lon1);
  const y = Math.sin(dl) * Math.cos(p2);
  const x = Math.cos(p1) * Math.sin(p2) -
    Math.sin(p1) * Math.cos(p2) * Math.cos(dl);
  return normalizeBearing(rad2deg(Math.atan2(y, x)));
}

/** Destination point on a sphere. */
export function destinationPoint(lat, lon, bearingDeg, distanceM) {
  const angular = distanceM / EARTH_RADIUS_M;
  const bearing = deg2rad(bearingDeg);
  const p1 = deg2rad(lat);
  const l1 = deg2rad(lon);
  const sinP2 = Math.sin(p1) * Math.cos(angular) +
    Math.cos(p1) * Math.sin(angular) * Math.cos(bearing);
  const p2 = Math.asin(clamp(sinP2, -1, 1));
  const l2 = l1 + Math.atan2(
    Math.sin(bearing) * Math.sin(angular) * Math.cos(p1),
    Math.cos(angular) - Math.sin(p1) * Math.sin(p2)
  );
  return {
    lat: rad2deg(p2),
    lon: ((rad2deg(l2) + 540) % 360) - 180
  };
}

/** Local east/north metres in a tangent plane centred on `origin`. */
export function localPoint(origin, lat, lon) {
  const x = (lon - origin.lon) * 111320 * Math.cos(deg2rad(origin.lat));
  const y = (lat - origin.lat) * 110540;
  return { x, y };
}

export function roundTo(value, decimals) {
  const f = 10 ** decimals;
  return Math.round(value * f) / f;
}

export function formatDistance(metres) {
  if (!Number.isFinite(metres) || metres < 0) return "unknown distance";
  if (metres < 1000) return Math.max(10, Math.round(metres / 10) * 10) + " m";
  return (metres / 1000).toFixed(1) + " km";
}

/* ============================================================
   Circular angular intervals
   An interval is { start: 0..360, width: 0..360 } and runs clockwise.
============================================================ */

export function makeInterval(start, width) {
  if (!Number.isFinite(start) || !Number.isFinite(width) || width <= 0) return null;
  return { start: normalizeBearing(start), width: clamp(width, 0, 360) };
}

export function intervalContains(interval, bearing) {
  if (!interval || interval.width <= 0 || !Number.isFinite(bearing)) return false;
  if (interval.width >= 360) return true;
  const delta = normalizeBearing(bearing - interval.start);
  return delta <= interval.width + 1e-9;
}

function intervalToLinear(interval) {
  if (!interval || interval.width <= 0) return [];
  const start = normalizeBearing(interval.start);
  if (interval.width >= 360) return [[0, 360]];
  const end = start + interval.width;
  return end <= 360 ? [[start, end]] : [[start, 360], [0, end - 360]];
}

/** Union of circular intervals, returning the smallest set. */
export function unionIntervals(intervals) {
  const segments = [];
  (intervals || []).forEach((interval) => {
    intervalToLinear(interval).forEach((segment) => segments.push(segment));
  });
  if (!segments.length) return [];
  segments.sort((a, b) => a[0] - b[0]);
  const merged = [];
  segments.forEach(([start, end]) => {
    const last = merged[merged.length - 1];
    if (last && start <= last[1] + 1e-9) {
      last[1] = Math.max(last[1], end);
    } else {
      merged.push([start, end]);
    }
  });
  if (merged.length > 1 &&
      merged[0][0] <= 1e-9 &&
      merged[merged.length - 1][1] >= 360 - 1e-9) {
    const first = merged.shift();
    const last = merged.pop();
    merged.push([last[0], 360 + first[1]]);
  }
  return merged.map(([start, end]) => makeInterval(start, end - start)).filter(Boolean);
}

/** Subtract circular intervals from `base`. */
export function subtractIntervals(base, holes) {
  const baseLinear = intervalToLinear(base);
  const holeLinear = [];
  (holes || []).forEach((hole) => {
    intervalToLinear(hole).forEach((segment) => holeLinear.push(segment));
  });
  if (!baseLinear.length) return [];
  if (!holeLinear.length) return unionIntervals([base]);

  const pieces = [];
  baseLinear.forEach(([start, end]) => {
    let cursor = start;
    const overlaps = holeLinear
      .filter(([hs, he]) => he > start && hs < end)
      .sort((a, b) => a[0] - b[0]);
    overlaps.forEach(([hs, he]) => {
      if (hs > cursor) pieces.push([cursor, Math.min(hs, end)]);
      cursor = Math.max(cursor, he);
    });
    if (cursor < end) pieces.push([cursor, end]);
  });
  return unionIntervals(pieces.map(([s, e]) => makeInterval(s, e - s)).filter(Boolean));
}

export function intervalDistance(a, b) {
  if (!a || !b) return Infinity;
  if (a.width >= 360 || b.width >= 360) return 0;
  const pointsA = [a.start, a.start + a.width];
  const pointsB = [b.start, b.start + b.width];
  let best = Infinity;
  pointsA.forEach((pa) => {
    pointsB.forEach((pb) => {
      best = Math.min(best, Math.abs(wrap180(pa - pb)));
    });
  });
  if (intervalContains(a, b.start) || intervalContains(b, a.start)) return 0;
  return best;
}

export function intervalWidth(intervals) {
  return (intervals || []).reduce((sum, interval) => sum + interval.width, 0);
}

/* ============================================================
   Point-in-polygon, ray casting, silhouette
============================================================ */

export function pointInRingXY(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i].x, yi = ring[i].y;
    const xj = ring[j].x, yj = ring[j].y;
    const intersects = ((yi > point.y) !== (yj > point.y)) &&
      (point.x < ((xj - xi) * (point.y - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

export function pointInFeatureXY(point, feature) {
  const outers = feature.outer || [];
  const inners = feature.inner || [];
  let inside = false;
  for (const ring of outers) {
    if (pointInRingXY(point, ring)) { inside = true; break; }
  }
  if (!inside) return false;
  for (const ring of inners) {
    if (pointInRingXY(point, ring)) return false;
  }
  return true;
}

function ringToXY(origin, ring) {
  return ring.map((point) => localPoint(origin, point.lat, point.lon));
}

function featureRingsToXY(origin, feature) {
  return {
    outer: (feature.outer || []).map((ring) => ringToXY(origin, ring)),
    inner: (feature.inner || []).map((ring) => ringToXY(origin, ring))
  };
}

/** Distance along a ray (metres) to the first filled part of the footprint. */
export function rayFeatureDistance(originXY, bearingDeg, ringsXY) {
  const dx = Math.sin(deg2rad(bearingDeg));
  const dy = Math.cos(deg2rad(bearingDeg));
  const allRings = (ringsXY.outer || []).concat(ringsXY.inner || []);
  const originPoint = { x: originXY.x, y: originXY.y };
  if (pointInFeatureXY(originPoint, ringsXY)) return 0;

  const hits = [];
  allRings.forEach((ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const ax = ring[j].x, ay = ring[j].y;
      const bx = ring[i].x, by = ring[i].y;
      const ex = bx - ax, ey = by - ay;
      const den = dx * ey - dy * ex;
      if (Math.abs(den) < 1e-12) continue;
      const t = (ax * ey - ay * ex) / den;
      const u = (ax * dy - ay * dx) / den;
      if (t >= -1e-9 && u >= -1e-9 && u <= 1 + 1e-9) hits.push(Math.max(0, t));
    }
  });
  if (!hits.length) return null;
  hits.sort((a, b) => a - b);
  const unique = [];
  hits.forEach((t) => {
    if (!unique.length || Math.abs(t - unique[unique.length - 1]) > 1e-6) unique.push(t);
  });
  for (let i = 0; i < unique.length; i++) {
    const next = i + 1 < unique.length ? unique[i + 1] : unique[i] + 50;
    const mid = (unique[i] + next) / 2;
    const probe = { x: dx * mid, y: dy * mid };
    if (pointInFeatureXY(probe, ringsXY)) return unique[i];
  }
  return null;
}

function pointSegmentDistance(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq > 0 ? clamp(((px - ax) * dx + (py - ay) * dy) / lengthSq, 0, 1) : 0;
  const qx = ax + t * dx, qy = ay + t * dy;
  return { distance: Math.hypot(px - qx, py - qy), x: qx, y: qy };
}

export function nearestPointOnFeature(originXY, ringsXY) {
  let best = null;
  (ringsXY.outer || []).concat(ringsXY.inner || []).forEach((ring) => {
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const result = pointSegmentDistance(
        originXY.x, originXY.y, ring[j].x, ring[j].y, ring[i].x, ring[i].y
      );
      if (!best || result.distance < best.distance) best = result;
    }
  });
  return best;
}

/**
 * Angular silhouette of a closed ring as seen from the origin.
 * Uses the largest gap between vertex bearings; this is correct for a simple
 * ring that does not contain the origin. A ring containing the origin returns
 * a full circle and is handled separately.
 */
export function ringBearingInterval(origin, ring) {
  if (!Array.isArray(ring) || ring.length < 3) return null;
  const xy = ringToXY(origin, ring);
  if (pointInRingXY({ x: 0, y: 0 }, xy)) return { start: 0, width: 360 };
  const bearings = xy.map((point) => normalizeBearing(rad2deg(Math.atan2(point.x, point.y))));
  bearings.sort((a, b) => a - b);
  let largestGap = -1;
  let gapIndex = 0;
  for (let i = 0; i < bearings.length; i++) {
    const next = i + 1 < bearings.length ? bearings[i + 1] : bearings[0] + 360;
    const gap = next - bearings[i];
    if (gap > largestGap) { largestGap = gap; gapIndex = i; }
  }
  const start = bearings[(gapIndex + 1) % bearings.length];
  const width = 360 - largestGap;
  return width > 1e-9 ? { start: normalizeBearing(start), width } : null;
}

/**
 * Obstruction silhouette of a footprint as seen from the origin.
 *
 * Inner rings (courtyards) are deliberately NOT subtracted here. A closed
 * courtyard does not create a horizon gap for an observer outside the building:
 * the ray reaches the facade before the courtyard. Point-in-polygon and ray
 * casting still use the holes, so an observer standing in a courtyard is not
 * mistaken for someone inside the building. An open passage is represented by
 * separate outer rings, which the union handles.
 */
export function featureBearingIntervals(origin, feature) {
  return unionIntervals(
    (feature.outer || []).map((ring) => ringBearingInterval(origin, ring)).filter(Boolean)
  );
}

/* ============================================================
   Solar trajectory
============================================================ */

/**
 * Refraction + solar radius, in degrees, added to the geometric altitude to
 * obtain the apparent top limb. At the standard apparent horizon (−0.833°)
 * this is zero, which is what a building top must exceed to hide the disc.
 */
export function apparentSunTopDeg(altitudeDeg) {
  if (!Number.isFinite(altitudeDeg)) return NaN;
  return altitudeDeg + 0.833;
}

/**
 * Sample the Sun across the supplied viewing window. `sunPosition(ms)` returns
 * SunCalc's `{ azimuth, altitude }` in radians.
 */
export function sampleSolarWindow({ sunPosition, startMs, endMs, eventMs, stepMinutes = 5 }) {
  if (typeof sunPosition !== "function") return [];
  const step = Math.max(1, stepMinutes) * 60000;
  const times = [];
  for (let t = startMs; t <= endMs; t += step) times.push(t);
  if (Number.isFinite(eventMs) && !times.includes(eventMs)) times.push(eventMs);
  times.sort((a, b) => a - b);
  const samples = [];
  let previous = null;
  times.forEach((timeMs) => {
    if (previous !== null && timeMs - previous < 1000) return;
    previous = timeMs;
    const position = sunPosition(timeMs);
    if (!position || !Number.isFinite(position.azimuth) || !Number.isFinite(position.altitude)) {
      return;
    }
    const bearingDeg = normalizeBearing(rad2deg(position.azimuth) + 180);
    const altitudeDeg = rad2deg(position.altitude);
    samples.push({
      timeMs,
      bearingDeg,
      altitudeDeg,
      sunTopDeg: apparentSunTopDeg(altitudeDeg)
    });
  });
  return samples;
}

/** Circular summary of a solar sample set. */
export function summarizeSolar(samples, eventBearing) {
  if (!Array.isArray(samples) || !samples.length) return null;
  const bearings = samples.map((sample) => sample.bearingDeg).sort((a, b) => a - b);
  let largestGap = -1;
  let gapIndex = 0;
  for (let i = 0; i < bearings.length; i++) {
    const next = i + 1 < bearings.length ? bearings[i + 1] : bearings[0] + 360;
    const gap = next - bearings[i];
    if (gap > largestGap) { largestGap = gap; gapIndex = i; }
  }
  const startBearing = bearings[(gapIndex + 1) % bearings.length];
  const widthDeg = 360 - largestGap;
  const eventSample = pickEventSample(samples, eventBearing);
  return {
    startBearing,
    widthDeg,
    endBearing: normalizeBearing(startBearing + widthDeg),
    crossesNorth: startBearing + widthDeg > 360,
    eventBearing: Number.isFinite(eventBearing) ? normalizeBearing(eventBearing)
      : (eventSample ? eventSample.bearingDeg : startBearing),
    eventSunTopDeg: eventSample ? eventSample.sunTopDeg : 0,
    minSunTopDeg: Math.min(...samples.map((sample) => sample.sunTopDeg)),
    maxSunTopDeg: Math.max(...samples.map((sample) => sample.sunTopDeg)),
    samples
  };
}

function pickEventSample(samples, eventBearing) {
  if (!samples.length) return null;
  if (!Number.isFinite(eventBearing)) return samples[Math.floor(samples.length / 2)];
  let best = samples[0];
  let bestDistance = Infinity;
  samples.forEach((sample) => {
    const distance = Math.abs(wrap180(sample.bearingDeg - eventBearing));
    if (distance < bestDistance) { bestDistance = distance; best = sample; }
  });
  return best;
}

/* ============================================================
   Overpass query and parsing
============================================================ */

/** Sector polygon with the observer at the apex and arc vertices every 5°. */
export function buildWedgePolygon({ lat, lon, bearing, radiusM, halfWidthDeg = DEFAULT_HALF_WIDTH_DEG }) {
  const points = [{ lat, lon }];
  const start = bearing - halfWidthDeg;
  const step = 5;
  for (let offset = 0; offset <= halfWidthDeg * 2 + 1e-9; offset += step) {
    points.push(destinationPoint(lat, lon, start + offset, radiusM));
  }
  if (points[points.length - 1] && Math.abs(
    wrap180((start + halfWidthDeg * 2) - (start + Math.floor(halfWidthDeg * 2 / step) * step))
  ) > 1e-6) {
    points.push(destinationPoint(lat, lon, bearing + halfWidthDeg, radiusM));
  }
  return points;
}

export function buildOverpassQuery({ lat, lon, bearing, radiusM = DEFAULT_RADIUS_M, halfWidthDeg = DEFAULT_HALF_WIDTH_DEG }) {
  const poly = buildWedgePolygon({ lat, lon, bearing, radiusM, halfWidthDeg })
    .map((point) => `${point.lat.toFixed(6)} ${point.lon.toFixed(6)}`)
    .join(" ");
  return `[out:json][timeout:15];(` +
    `way["building"](poly:"${poly}");` +
    `relation["building"](poly:"${poly}");` +
    `way["building:part"](poly:"${poly}");` +
    `);out body geom ${MAX_OVERPASS_ELEMENTS};`;
}

function parseLength(value) {
  if (value === null || value === undefined) return null;
  const text = String(value).trim().replace(",", ".");
  if (!text) return null;
  const match = text.match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  let number = Number(match[0]);
  if (!Number.isFinite(number) || number <= 0) return null;
  if (/(^|\d)\s*(ft|feet|foot)\b/i.test(text) || /'/.test(text)) {
    number *= 0.3048;
  }
  return number;
}

function parseLevels(value) {
  if (value === null || value === undefined) return null;
  const match = String(value).match(/\d+(\.\d+)?/);
  if (!match) return null;
  const number = Number(match[0]);
  return Number.isFinite(number) && number > 0 ? number : null;
}

function pickName(tags) {
  const candidates = [
    tags["name:en"], tags.name, tags.int_name, tags.loc_name, tags.alt_name
  ];
  // Keep a localized `name:*` fallback for places where the local name is the
  // only useful one (for example a Thai-only building name).
  const localized = Object.keys(tags || {}).find((key) =>
    key.indexOf("name:") === 0 && typeof tags[key] === "string" && tags[key].trim()
  );
  if (localized) candidates.push(tags[localized]);
  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.trim()) {
      return candidate.trim().replace(/\s+/g, " ").slice(0, 90);
    }
  }
  return null;
}

const KEPT_TAGS = new Set([
  "building", "building:part", "name", "name:en", "int_name", "loc_name",
  "alt_name", "height", "min_height", "building:levels", "building:min_level",
  "roof:height", "roof:levels", "man_made", "amenity", "tourism", "office",
  "shop", "layer", "bridge", "tunnel", "location", "construction",
  "building:levels:underground"
]);

function filterTags(tags) {
  const out = {};
  Object.keys(tags || {}).forEach((key) => {
    if (KEPT_TAGS.has(key)) out[key] = String(tags[key]).slice(0, 120);
  });
  return out;
}

function isUndergroundOrBridge(tags) {
  if (tags.location === "underground" || tags.tunnel === "yes" || tags.bridge === "yes") return true;
  const layer = Number(tags.layer);
  return Number.isFinite(layer) && layer < 0;
}

function normalizePoint(point) {
  if (!point) return null;
  const lat = Number(point.lat);
  const lon = Number(point.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) ||
      lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

function samePoint(a, b, tolerance = 1e-7) {
  return a && b && Math.abs(a.lat - b.lat) <= tolerance && Math.abs(a.lon - b.lon) <= tolerance;
}

function dedupeConsecutive(points) {
  const out = [];
  points.forEach((point) => {
    if (!out.length || !samePoint(out[out.length - 1], point)) out.push(point);
  });
  return out;
}

/** Join split multipolygon member ways into closed rings. */
export function assembleRings(segments) {
  const remaining = (segments || [])
    .map((segment) => dedupeConsecutive((segment || []).map(normalizePoint).filter(Boolean)))
    .filter((segment) => segment.length >= 2);
  const rings = [];
  let incomplete = false;

  while (remaining.length) {
    let ring = remaining.shift().slice();
    let changed = true;
    while (changed && !samePoint(ring[0], ring[ring.length - 1])) {
      changed = false;
      for (let i = 0; i < remaining.length; i++) {
        const segment = remaining[i];
        const first = segment[0];
        const last = segment[segment.length - 1];
        if (samePoint(ring[ring.length - 1], first)) {
          ring = ring.concat(segment.slice(1));
        } else if (samePoint(ring[ring.length - 1], last)) {
          ring = ring.concat(segment.slice().reverse().slice(1));
        } else if (samePoint(ring[0], last)) {
          ring = segment.slice(0, -1).concat(ring);
        } else if (samePoint(ring[0], first)) {
          ring = segment.slice().reverse().slice(0, -1).concat(ring);
        } else {
          continue;
        }
        remaining.splice(i, 1);
        changed = true;
        break;
      }
    }
    if (ring.length >= 4 && samePoint(ring[0], ring[ring.length - 1])) {
      rings.push(ring);
    } else {
      incomplete = true;
      if (ring.length >= 3) rings.push(ring);
    }
  }
  return { rings, incomplete };
}

/** Ramer–Douglas–Peucker in local metres; keeps rings small for caching. */
function simplifyRing(ring, toleranceM = 0.75, maxPoints = 40) {
  if (!Array.isArray(ring) || ring.length <= 3) return ring;
  const closed = samePoint(ring[0], ring[ring.length - 1]);
  const points = closed ? ring.slice(0, -1) : ring.slice();
  if (points.length <= 3) return ring;

  const lat0 = points[0].lat;
  const lon0 = points[0].lon;
  const projected = points.map((point) => ({
    lat: point.lat,
    lon: point.lon,
    x: (point.lon - lon0) * 111320 * Math.cos(deg2rad(lat0)),
    y: (point.lat - lat0) * 110540
  }));

  function rdp(list) {
    if (list.length <= 2) return list;
    const first = list[0];
    const last = list[list.length - 1];
    let index = -1;
    let maxDistance = 0;
    for (let i = 1; i < list.length - 1; i++) {
      const distance = pointSegmentDistance(
        list[i].x, list[i].y, first.x, first.y, last.x, last.y
      ).distance;
      if (distance > maxDistance) { maxDistance = distance; index = i; }
    }
    if (maxDistance > toleranceM && index > 0) {
      const left = rdp(list.slice(0, index + 1));
      const right = rdp(list.slice(index));
      return left.slice(0, -1).concat(right);
    }
    return [first, last];
  }

  let simplified = rdp(projected);
  if (simplified.length > maxPoints) {
    const step = Math.ceil(simplified.length / maxPoints);
    simplified = simplified.filter((_, index) => index % step === 0);
    if (simplified[simplified.length - 1] !== projected[projected.length - 1]) {
      simplified.push(projected[projected.length - 1]);
    }
  }
  const result = simplified.map((point) => ({ lat: point.lat, lon: point.lon }));
  if (closed) result.push({ ...result[0] });
  return result.length >= 4 ? result : ring;
}

/** Normalise a feature from parsed OSM tags/rings (also used by tests). */
export function createFeature({
  id, osmType = "way", osmId = null, tags = {}, outer = [], inner = [],
  incomplete = false, isPart = false, parentId = null
}) {
  const cleanTags = filterTags(tags);
  const name = pickName(tags);
  const localName = cleanTags.name && cleanTags.name !== name ? cleanTags.name : null;
  let heightM = parseLength(tags.height);
  let heightSource = heightM !== null ? "tag" : "unknown";
  const levels = parseLevels(tags["building:levels"]);
  if (heightM === null && levels !== null) {
    heightM = levels * 3.0;
    heightSource = "levels";
  }
  let minHeightM = parseLength(tags.min_height);
  if (minHeightM === null) {
    const minLevels = parseLevels(tags["building:min_level"]);
    if (minLevels !== null) minHeightM = minLevels * 3.0;
  }
  if (!Number.isFinite(minHeightM) || minHeightM < 0) minHeightM = 0;

  const cleanOuter = (outer || [])
    .map((ring) => simplifyRing(dedupeConsecutive((ring || []).map(normalizePoint).filter(Boolean))))
    .filter((ring) => ring.length >= 3);
  const cleanInner = (inner || [])
    .map((ring) => simplifyRing(dedupeConsecutive((ring || []).map(normalizePoint).filter(Boolean))))
    .filter((ring) => ring.length >= 3);

  return {
    id: id || `${osmType}/${osmId}`,
    osmType,
    osmId,
    name,
    localName,
    heightM,
    heightSource,
    levels,
    minHeightM,
    elevated: minHeightM > EYE_HEIGHT_M + 3,
    isPart: !!isPart,
    parentId,
    hasParts: false,
    incomplete: !!incomplete,
    underConstruction: tags.building === "construction" || tags.building === "proposed",
    tags: cleanTags,
    outer: cleanOuter,
    inner: cleanInner
  };
}

function elementRings(element) {
  if (!Array.isArray(element.geometry)) return null;
  const points = dedupeConsecutive(element.geometry.map(normalizePoint).filter(Boolean));
  return points.length >= 3 ? [points] : null;
}

function relationRings(element) {
  const outerSegments = [];
  const innerSegments = [];
  (element.members || []).forEach((member) => {
    if (member.type !== "way" || !Array.isArray(member.geometry)) return;
    const points = dedupeConsecutive(member.geometry.map(normalizePoint).filter(Boolean));
    if (points.length < 2) return;
    if (member.role === "inner") innerSegments.push(points);
    else if (member.role === "outer" || !member.role) outerSegments.push(points);
  });
  const outer = assembleRings(outerSegments);
  const inner = assembleRings(innerSegments);
  return {
    outer: outer.rings,
    inner: inner.rings,
    incomplete: outer.incomplete || inner.incomplete
  };
}

function ringCentroid(ring) {
  if (!ring || !ring.length) return null;
  const lat = ring.reduce((sum, point) => sum + point.lat, 0) / ring.length;
  const lon = ring.reduce((sum, point) => sum + point.lon, 0) / ring.length;
  return { lat, lon };
}

export function featureCentroid(feature) {
  return feature && feature.outer && feature.outer[0] ? ringCentroid(feature.outer[0]) : null;
}

/**
 * Parse an Overpass `out body geom` response. Never treats missing height as 0.
 * Returns `partial: true` for a server remark, a saturated element limit, or
 * malformed/truncated content.
 */
export function parseOverpass(payload, { limit = MAX_OVERPASS_ELEMENTS } = {}) {
  const result = {
    features: [],
    partial: false,
    remark: null,
    reason: null,
    elementCount: 0,
    relationCount: 0,
    partCount: 0
  };
  if (!payload || !Array.isArray(payload.elements)) {
    result.partial = true;
    result.reason = "malformed";
    return result;
  }
  if (typeof payload.remark === "string" && payload.remark.trim()) {
    result.partial = true;
    result.remark = payload.remark.trim().slice(0, 300);
    result.reason = "remark";
  }
  result.elementCount = payload.elements.length;
  if (limit && payload.elements.length >= limit) {
    result.partial = true;
    result.reason = result.reason || "limit";
  }

  const features = [];
  const coveredMemberIds = new Set();

  // Relations first: a relation carries the assembled multipolygon, so its
  // outer member ways must not also appear as separate buildings.
  payload.elements.forEach((element) => {
    if (!element || element.type !== "relation") return;
    const tags = element.tags || {};
    const isBuilding = tags.building && tags.building !== "no";
    const isPart = tags["building:part"] && tags["building:part"] !== "no";
    if (!isBuilding && !isPart) return;
    if (tags.type !== "multipolygon") return;
    if (isUndergroundOrBridge(tags)) return;
    result.relationCount++;
    const rings = relationRings(element);
    if (!rings || !rings.outer.length) return;
    (element.members || []).forEach((member) => {
      if (member.type === "way" && member.ref !== undefined) {
        coveredMemberIds.add(String(member.ref));
      }
    });
    features.push(createFeature({
      id: `relation/${element.id}`,
      osmType: "relation",
      osmId: element.id,
      tags,
      outer: rings.outer,
      inner: rings.inner,
      incomplete: rings.incomplete,
      isPart
    }));
  });

  payload.elements.forEach((element) => {
    if (!element || element.type !== "way") return;
    const tags = element.tags || {};
    const isBuilding = tags.building && tags.building !== "no";
    const isPart = tags["building:part"] && tags["building:part"] !== "no";
    if (!isBuilding && !isPart) return;
    if (isUndergroundOrBridge(tags)) return;
    const wayId = String(element.id);
    // Member ways of a successfully assembled building relation are duplicates,
    // except when they are independent building:part prisms.
    if (coveredMemberIds.has(wayId) && !isPart) return;
    const rings = elementRings(element);
    if (!rings) return;
    features.push(createFeature({
      id: `way/${element.id}`,
      osmType: "way",
      osmId: element.id,
      tags,
      outer: rings,
      isPart
    }));
  });

  // Attach parts to a parent whose outer ring contains the part centroid.
  const parts = features.filter((feature) => feature.isPart);
  const parents = features.filter((feature) => !feature.isPart);
  result.partCount = parts.length;
  parts.forEach((part) => {
    const centroid = part.outer[0] ? ringCentroid(part.outer[0]) : null;
    if (!centroid) return;
    const parent = parents.find((candidate) =>
      candidate.outer.some((ring) => pointInRingLatLon(centroid, ring))
    );
    if (!parent) return;
    part.parentId = parent.id;
    parent.hasParts = true;
    if (part.heightM === null && parent.heightM !== null) {
      part.heightM = parent.heightM;
      part.heightSource = parent.heightSource === "tag" ? "parent-tag" : "parent-levels";
    }
  });

  result.features = features;
  return result;
}

function pointInRingLatLon(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const yi = ring[i].lat, xi = ring[i].lon;
    const yj = ring[j].lat, xj = ring[j].lon;
    const intersects = ((yi > point.lat) !== (yj > point.lat)) &&
      (point.lon < ((xj - xi) * (point.lat - yi)) / ((yj - yi) || 1e-12) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}

/* ============================================================
   Alignment analysis
============================================================ */

function featureDistanceToSweep(feature, solar) {
  if (!solar) return Infinity;
  let best = Infinity;
  (feature.visibleIntervals || []).forEach((interval) => {
    const distance = intervalDistance(interval, {
      start: solar.startBearing,
      width: solar.widthDeg
    });
    if (distance < best) best = distance;
  });
  return best;
}

/**
 * Analyse footprints against the solar sweep. Pure; all distances are metres.
 */
export function analyzeFeatures({
  features, lat, lon, bearing, solar, accuracyM = null, radiusM = DEFAULT_RADIUS_M
}) {
  const origin = { lat, lon };
  const originXY = { x: 0, y: 0 };
  const eventBearing = solar && Number.isFinite(solar.eventBearing)
    ? solar.eventBearing : bearing;
  const effectiveAccuracy = effectiveAccuracyFor(accuracyM, null);
  const sideResolvableAccuracy = effectiveAccuracy <= 250;

  return (features || []).map((feature) => {
    const ringsXY = featureRingsToXY(origin, feature);
    const visibleIntervals = featureBearingIntervals(origin, feature);
    const inside = pointInFeatureXY(originXY, ringsXY);
    const distance = rayFeatureDistance(originXY, eventBearing, ringsXY);
    const nearest = nearestPointOnFeature(originXY, ringsXY);
    const nearestDistance = distance !== null ? distance : (nearest ? nearest.distance : Infinity);
    const nearestBearing = nearest
      ? normalizeBearing(rad2deg(Math.atan2(nearest.x, nearest.y)))
      : null;
    const sideDelta = nearestBearing === null ? null : wrap180(nearestBearing - eventBearing);
    const topAngleDeg = feature.heightM !== null && Number.isFinite(nearestDistance)
      ? rad2deg(Math.atan2(Math.max(0, feature.heightM - EYE_HEIGHT_M), Math.max(1, nearestDistance)))
      : null;
    const unknownHeight = feature.heightM === null;
    const likelyObstruction = !feature.elevated && distance !== null &&
      topAngleDeg !== null &&
      topAngleDeg > (solar ? solar.eventSunTopDeg : 0) + 0.25;
    const unknownObstruction = !feature.elevated && unknownHeight && distance !== null;
    const angularWidthDeg = intervalWidth(visibleIntervals);
    const distanceToSweepDeg = featureDistanceToSweep({ visibleIntervals }, solar);
    const sideResolvable = sideResolvableAccuracy &&
      Number.isFinite(nearestDistance) &&
      nearestDistance >= 5 * Math.max(effectiveAccuracy, 1);
    const angularUncertaintyDeg = Number.isFinite(nearestDistance) && nearestDistance > 0
      ? rad2deg(Math.atan2(effectiveAccuracy, nearestDistance)) : null;

    // Defensive radius filter: the Overpass query is bounded, but a cached
    // sector or a mis-sized response must not introduce a landmark kilometres
    // away. A 5% margin keeps a building that straddles the query edge.
    if (Number.isFinite(nearestDistance) && nearestDistance > radiusM * 1.05) {
      return null;
    }

    return {
      feature,
      visibleIntervals,
      inside,
      distance,
      nearestDistance,
      nearestBearing,
      sideDelta,
      side: sideDelta === null ? null : (sideDelta < 0 ? "left" : (sideDelta > 0 ? "right" : "inline")),
      sideResolvable,
      angularUncertaintyDeg,
      topAngleDeg,
      unknownHeight,
      likelyObstruction,
      unknownObstruction,
      angularWidthDeg,
      distanceToSweepDeg
    };
  }).filter(Boolean);
}

export function effectiveAccuracyFor(accuracyM, source) {
  if (Number.isFinite(accuracyM) && accuracyM > 0) return accuracyM;
  if (source === "ip") return 3000;
  if (source === "search" || source === "saved") return 1000;
  return 500;
}

/**
 * Find a possible gap between mapped footprints. A credible gap requires
 * complete data, known/estimated heights on both edges, no unknown-height
 * footprint in the gap, at least 1.5°, and a sampled Sun above both tops.
 */
export function findGap({ analyses, solar, partial = false, coarse = false, minWidthDeg = 1.5 }) {
  if (!solar || !analyses || !analyses.length) return null;
  const candidates = analyses.filter((item) =>
    !item.inside && !item.feature.elevated
  );
  const blocked = unionIntervals(candidates.flatMap((item) => item.visibleIntervals));
  const solarInterval = { start: solar.startBearing, width: solar.widthDeg };
  const gaps = subtractIntervals(solarInterval, blocked);

  let best = null;
  gaps.forEach((gap) => {
    if (gap.width < minWidthDeg) return;
    const startBearing = normalizeBearing(gap.start);
    const endBearing = normalizeBearing(gap.start + gap.width);
    const leftEdge = findEdge(candidates, startBearing, -1);
    const rightEdge = findEdge(candidates, endBearing, 1);
    const unknownInGap = candidates.some((item) =>
      item.unknownHeight && item.visibleIntervals.some((interval) =>
        intervalDistance(interval, gap) === 0
      )
    );
    const sunSamplesInGap = (solar.samples || []).filter((sample) =>
      intervalContains(gap, sample.bearingDeg)
    );
    const edgeTop = Math.max(
      leftEdge && leftEdge.topAngleDeg !== null ? leftEdge.topAngleDeg : 0,
      rightEdge && rightEdge.topAngleDeg !== null ? rightEdge.topAngleDeg : 0
    );
    const sunPasses = sunSamplesInGap.some((sample) => sample.sunTopDeg > edgeTop + 0.5);
    const credible = !partial && !coarse && !!leftEdge && !!rightEdge &&
      leftEdge.topAngleDeg !== null && rightEdge.topAngleDeg !== null &&
      !unknownInGap && sunPasses && !leftEdge.feature.incomplete &&
      !rightEdge.feature.incomplete;

    let reason = null;
    if (coarse) reason = "coarse-location";
    else if (partial) reason = "partial-data";
    else if (!leftEdge || !rightEdge) reason = "unnamed-edge";
    else if (leftEdge.topAngleDeg === null || rightEdge.topAngleDeg === null) reason = "unknown-height";
    else if (unknownInGap) reason = "unknown-height-in-gap";
    else if (!sunPasses) reason = "sun-below-edge";

    const candidate = {
      startBearing,
      endBearing,
      widthDeg: gap.width,
      left: leftEdge,
      right: rightEdge,
      credible,
      reason,
      sunPasses
    };
    if (!best ||
        (candidate.credible && !best.credible) ||
        (candidate.credible === best.credible && candidate.widthDeg > best.widthDeg)) {
      best = candidate;
    }
  });
  return best;
}

function findEdge(candidates, bearing, direction) {
  let best = null;
  let bestDistance = Infinity;
  candidates.forEach((item) => {
    item.visibleIntervals.forEach((interval) => {
      // A gap's left edge is the clockwise end of the left footprint; its
      // right edge is the counter-clockwise start of the right footprint.
      const edgeBearing = direction < 0
        ? normalizeBearing(interval.start + interval.width)
        : interval.start;
      const distance = Math.abs(wrap180(edgeBearing - bearing));
      if (distance < bestDistance) { bestDistance = distance; best = item; }
    });
  });
  return bestDistance <= 1.0 ? best : null;
}

function landmarkScore(item, solar, halfWidthDeg) {
  const feature = item.feature;
  const proximity = clamp(1 - item.distanceToSweepDeg / Math.max(1, halfWidthDeg), 0, 1);
  const heightScore = item.topAngleDeg === null
    ? 0.35
    : clamp(item.topAngleDeg / 12, 0, 1);
  const widthScore = clamp(item.angularWidthDeg / 10, 0, 1);
  const prominence = heightScore * 0.6 + widthScore * 0.4;
  const dataScore = feature.incomplete ? 0.2 : (item.topAngleDeg === null ? 0.55 : 1);
  const distanceScore = clamp(1 - item.nearestDistance / DEFAULT_RADIUS_M, 0, 1);
  const constructionPenalty = feature.underConstruction ? 0.6 : 1;
  return (1.2 * proximity + 0.8 * prominence + 0.5 * dataScore + 0.3 * distanceScore) *
    constructionPenalty;
}

/**
 * Choose at most three named landmarks: a primary reference plus at most two
 * supporting landmarks. Unnamed footprints are never named.
 */
export function selectLandmarks({ analyses, solar, gap, halfWidthDeg = DEFAULT_HALF_WIDTH_DEG, coarse = false }) {
  if (!solar) return { primary: [], secondary: [], named: [], gap, obstruction: null };
  const named = analyses
    .filter((item) => item.feature.name && !item.inside && !item.feature.elevated &&
      !item.feature.incomplete)
    .filter((item) => item.distanceToSweepDeg <= halfWidthDeg)
    .map((item) => ({ item, score: landmarkScore(item, solar, halfWidthDeg) }))
    .sort((a, b) => b.score - a.score);

  const obstructing = analyses.filter((item) =>
    !item.inside && (item.likelyObstruction || item.unknownObstruction)
  );
  const primary = [];
  if (gap && gap.credible) {
    if (gap.left && gap.left.feature.name) primary.push(gap.left);
    if (gap.right && gap.right.feature.name &&
        (!primary.length || primary[0].feature.id !== gap.right.feature.id)) {
      primary.push(gap.right);
    }
  }

  if (!primary.length) {
    const blocker = named.find(({ item }) =>
      item.likelyObstruction || item.unknownObstruction
    );
    if (blocker) {
      primary.push(blocker.item);
    } else {
      const nearEvent = named
        .filter(({ item }) => Math.abs(wrap180((item.nearestBearing || solar.eventBearing) - solar.eventBearing)) <= 6)
        .sort((a, b) => a.item.distanceToSweepDeg - b.item.distanceToSweepDeg)[0];
      if (nearEvent) primary.push(nearEvent.item);
      else if (named.length) primary.push(named[0].item);
    }
  }

  const used = new Set(primary.map((item) => item.feature.id));
  const secondary = [];
  if (primary.length < 3) {
    const remaining = named.filter(({ item }) => !used.has(item.feature.id));
    const left = remaining.find(({ item }) => item.side === "left" && item.sideResolvable);
    const right = remaining.find(({ item }) => item.side === "right" && item.sideResolvable);
    if (left) { secondary.push(left.item); used.add(left.item.feature.id); }
    if (right && secondary.length < 2) { secondary.push(right.item); used.add(right.item.feature.id); }
    if (secondary.length < 2 && !coarse) {
      for (const entry of remaining) {
        if (secondary.length >= 2) break;
        if (used.has(entry.item.feature.id)) continue;
        secondary.push(entry.item);
        used.add(entry.item.feature.id);
      }
    }
  }

  const namedOut = primary.concat(secondary).slice(0, 3);
  return {
    primary,
    secondary,
    named: namedOut,
    gap,
    obstruction: obstructing
  };
}

/* ============================================================
   Terrain (Copernicus DEM via Open-Meteo elevation)
============================================================ */

export function buildTerrainPoints({ lat, lon, solar, distancesM = TERRAIN_DISTANCES_M, rays = 5 }) {
  if (!solar) return { points: [], groups: [] };
  const start = solar.startBearing;
  const width = solar.widthDeg;
  // Index 0 is the observer's own ground elevation; the groups start at 1.
  const points = [{ lat, lon, distance: 0, bearing: solar.eventBearing }];
  const groups = [];
  for (let i = 0; i < rays; i++) {
    const fraction = rays === 1 ? 0.5 : i / (rays - 1);
    const bearing = normalizeBearing(start + width * fraction);
    const group = { bearing, indices: [] };
    distancesM.forEach((distance) => {
      const point = destinationPoint(lat, lon, bearing, distance);
      group.indices.push(points.length);
      points.push({ lat: point.lat, lon: point.lon, distance, bearing });
    });
    groups.push(group);
  }
  return { points, groups };
}

export function buildElevationUrl(points) {
  const lat = points.map((point) => point.lat.toFixed(5)).join(",");
  const lon = points.map((point) => point.lon.toFixed(5)).join(",");
  return `${ELEVATION_ENDPOINT}?latitude=${encodeURIComponent(lat)}&longitude=${encodeURIComponent(lon)}`;
}

export function parseElevationResponse(payload) {
  if (!payload || !Array.isArray(payload.elevation)) return null;
  return payload.elevation.map((value) =>
    typeof value === "number" && Number.isFinite(value) ? value : null
  );
}

/**
 * Maximum apparent surface-elevation angle along each transect. Copernicus
 * GLO-90 is a surface model (buildings and vegetation included); the returned
 * angle is therefore labelled as surface elevation, not bare terrain.
 */
export function analyzeTerrain({ groups, elevations, originElevationM, eyeHeightM = EYE_HEIGHT_M }) {
  if (!Array.isArray(groups) || !Array.isArray(elevations) || !groups.length) return null;
  const base = Number.isFinite(originElevationM) ? originElevationM : null;
  let maxAngleDeg = -Infinity;
  let maxDistanceM = null;
  let maxBearing = null;
  let validCount = 0;
  const transects = [];

  groups.forEach((group) => {
    let groupMax = -Infinity;
    let groupMaxDistance = null;
    group.indices.forEach((index, position) => {
      const height = elevations[index];
      if (!Number.isFinite(height)) return;
      validCount++;
      const distance = group.distances ? group.distances[position] : null;
      if (!Number.isFinite(distance) || distance <= 0) return;
      const drop = (distance * distance) / (2 * EARTH_RADIUS_M * REFRACTION_FACTOR);
      const observer = (base === null ? 0 : base) + eyeHeightM;
      const angle = rad2deg(Math.atan2((height - observer) - drop, distance));
      if (angle > groupMax) { groupMax = angle; groupMaxDistance = distance; }
      if (angle > maxAngleDeg) {
        maxAngleDeg = angle;
        maxDistanceM = distance;
        maxBearing = group.bearing;
      }
    });
    transects.push({ bearing: group.bearing, maxAngleDeg: groupMax, maxDistanceM: groupMaxDistance });
  });

  if (maxAngleDeg === -Infinity) return null;
  return {
    maxAngleDeg,
    maxDistanceM,
    maxBearing,
    validCount,
    transects,
    source: "Copernicus DEM GLO-90 via Open-Meteo",
    resolutionM: 90
  };
}

/* ============================================================
   Cache and budget
============================================================ */

export function cacheKey(lat, lon, radiusM, decimals = 4) {
  return `${roundTo(lat, decimals)},${roundTo(lon, decimals)}|r${Math.round(radiusM)}`;
}

export function readJSON(storage, key, fallback) {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch (error) {
    return fallback;
  }
}

export function writeJSON(storage, key, value) {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch (error) {
    return false;
  }
}

export function createMemoryStorage() {
  const data = new Map();
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => { data.set(key, String(value)); },
    removeItem: (key) => { data.delete(key); },
    clear: () => { data.clear(); },
    _data: data
  };
}

export function coverageCovers(entry, solar) {
  if (!entry || !solar || !Array.isArray(entry.coverage)) return false;
  const remaining = subtractIntervals(
    { start: solar.startBearing, width: solar.widthDeg },
    entry.coverage
  );
  return remaining.length === 0;
}

export function pruneCache(cache, nowMs) {
  if (!cache || !cache.places) return cache;
  const entries = Object.entries(cache.places)
    .sort((a, b) => (b[1].fetchedAt || 0) - (a[1].fetchedAt || 0));
  const kept = {};
  entries.slice(0, MAX_CACHE_PLACES).forEach(([key, value]) => { kept[key] = value; });
  cache.places = kept;
  let serialized = "";
  try { serialized = JSON.stringify(cache); } catch (error) { serialized = ""; }
  if (serialized.length > MAX_CACHE_CHARS) {
    const keys = Object.keys(kept);
    while (keys.length > 1 && JSON.stringify(cache).length > MAX_CACHE_CHARS) {
      delete kept[keys.pop()];
    }
  }
  cache.savedAt = nowMs;
  return cache;
}

export function readBudget(storage, nowMs) {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const budget = readJSON(storage, BUDGET_KEY, { day, count: 0 });
  if (budget.day !== day || !Number.isFinite(budget.count)) return { day, count: 0 };
  return budget;
}

export function canSpendBudget(storage, nowMs, limit = MAX_DAILY_REQUESTS) {
  return readBudget(storage, nowMs).count < limit;
}

export function spendBudget(storage, nowMs) {
  const budget = readBudget(storage, nowMs);
  budget.count += 1;
  writeJSON(storage, BUDGET_KEY, budget);
  return budget;
}

/* ============================================================
   Guidance text
============================================================ */

function quote(name) {
  return name ? `“${name}”` : "";
}

function featureSideText(item, coarse, solar) {
  if (coarse || !item.sideResolvable) return "in the direction of";
  if (item.side === "left") return "just to the left of";
  if (item.side === "right") return "just to the right of";
  if (item.side === "inline") return "almost exactly in line with";
  return "in the direction of";
}

function featureDistanceText(item) {
  return item.nearestDistance !== null && Number.isFinite(item.nearestDistance)
    ? `about ${formatDistance(item.nearestDistance)} away` : "at an unknown distance";
}

function namesIn(items) {
  return items.map((item) => item.feature.name).filter(Boolean);
}

/**
 * Turn the geometry result into user-facing text. The compass sentence is
 * always present; every landmark sentence is additive and qualified.
 */
export function buildGuidance({
  mode = "sunrise", bearing, cardinal, accuracyM, source, coarse,
  solar, analyses, gap, landmarks, partial, stale, observerInside,
  terrain, retrievedAt, cachedAt, status
}) {
  const around = mode === "sunrise" ? "around sunsight" : "around sunclipse";
  const base = `Look ${cardinal} (${Math.round(bearing)}°).`;
  const primary = [];
  const primaryItems = (landmarks && landmarks.primary) || [];
  const secondaryItems = (landmarks && landmarks.secondary) || [];
  const allNamed = (landmarks && landmarks.named) || [];
  const gapInfo = gap && gap.widthDeg >= 1.5 ? gap : null;

  if (gapInfo && gapInfo.credible) {
    const leftName = gapInfo.left && gapInfo.left.feature.name;
    const rightName = gapInfo.right && gapInfo.right.feature.name;
    if (leftName && rightName && leftName !== rightName) {
      primary.push(`Look ${cardinal} (${Math.round(bearing)}°), between ${quote(leftName)} and ${quote(rightName)}, where the mapped buildings leave a gap of about ${gapInfo.widthDeg.toFixed(1)}°; the Sun may appear in that gap.`);
    } else if (leftName || rightName) {
      const item = gapInfo.left && gapInfo.left.feature.name ? gapInfo.left : gapInfo.right;
      primary.push(`Look ${cardinal} (${Math.round(bearing)}°), ${featureSideText(item, coarse, solar)} ${quote(item.feature.name)}, toward a gap in the mapped buildings.`);
    }
  }

  if (!primary.length && primaryItems.length) {
    const item = primaryItems[0];
    const name = item.feature.name;
    if (item.likelyObstruction || item.unknownObstruction) {
      primary.push(`Look ${cardinal} (${Math.round(bearing)}°). ${quote(name)} is across the Sun's direction, ${featureDistanceText(item)}.`);
    } else if (coarse || !item.sideResolvable) {
      primary.push(`Look ${cardinal} (${Math.round(bearing)}°), in the direction of ${quote(name)}, ${featureDistanceText(item)}.`);
    } else {
      primary.push(`Look ${cardinal} (${Math.round(bearing)}°), ${featureSideText(item, coarse, solar)} ${quote(name)}, ${featureDistanceText(item)}.`);
    }
  }

  if (!primary.length) primary.push(base);

  const accuracyText = coarse
    ? "Your location is approximate, so this is a broad direction rather than a precise sightline."
    : (Number.isFinite(accuracyM)
      ? `Your location is accurate to about ${Math.round(accuracyM)} m, so bearings to nearby buildings may be off by a few degrees.`
      : "");

  const secondaryText = [];
  if (secondaryItems.length) {
    secondaryItems.slice(0, 2).forEach((item) => {
      const side = item.side === "left" ? "left" : (item.side === "right" ? "right" : "in line");
      if (coarse || !item.sideResolvable) {
        secondaryText.push(`${quote(item.feature.name)} is about ${formatDistance(item.nearestDistance)} away, in the same general direction.`);
      } else {
        secondaryText.push(`Facing the Sun, ${quote(item.feature.name)} is about ${formatDistance(item.nearestDistance)} to your ${side}.`);
      }
    });
  }

  const obstructionItems = analyses ? analyses.filter((item) =>
    !item.inside && (item.likelyObstruction || item.unknownObstruction)
  ) : [];
  const crossingItems = analyses ? analyses.filter((item) =>
    !item.inside && item.distance !== null
  ) : [];
  const knownObstruction = obstructionItems.some((item) => item.likelyObstruction);
  const unknownObstruction = obstructionItems.some((item) => item.unknownObstruction && !item.likelyObstruction);

  let obstructionText = "";
  if (observerInside) {
    obstructionText = "The selected point is inside a mapped building, so this guidance assumes a viewpoint outside it.";
  } else if (partial) {
    obstructionText = `Landmark data may be incomplete, so a clear horizon is not confirmed. Mapped buildings may still hide the Sun ${around}; colour can still develop above them.`;
  } else if (knownObstruction) {
    obstructionText = `Mapped buildings may hide the Sun ${around} from ground level; from an upper floor they appear lower. Colour can still develop above them, and golden light can occur after sunsight or before sunclipse.`;
  } else if (unknownObstruction) {
    obstructionText = `Some mapped buildings in this direction have no recorded height, so they may hide the Sun ${around} from ground level; from an upper floor they appear lower. Colour can still develop above them, and golden light can occur after sunsight or before sunclipse.`;
  } else if (crossingItems.length) {
    obstructionText = "Mapped buildings cross the Sun's direction, but their recorded or estimated tops are below the Sun at the horizon from ground level. Colour can still develop above them.";
  } else if (status === "ok" && (analyses || []).length) {
    obstructionText = "No mapped building footprint in this sample crosses the Sun's direction. Trees, walls, temporary structures and unmapped buildings are not included.";
  }

  let terrainText = "";
  if (terrain && Number.isFinite(terrain.maxAngleDeg)) {
    if (terrain.maxAngleDeg >= 0.5) {
      terrainText = `Surface elevation to the ${cardinal} rises about ${terrain.maxAngleDeg.toFixed(1)}° above the horizontal from ground level within 8 km; hills or ridges there may obscure the Sun ${around}. The model is 90 m and includes buildings and vegetation, and from an upper floor the angle would be lower.`;
    }
    // Below 0.5° the 90 m surface model cannot support a useful claim; stay
    // silent rather than adding a paragraph that says nothing.
  }

  const detailParts = secondaryText.slice();
  if (gapInfo && gapInfo.credible && !gapInfo.left?.feature?.name && !gapInfo.right?.feature?.name) {
    detailParts.push(`The map shows a gap of about ${gapInfo.widthDeg.toFixed(1)}° in the mapped buildings; the Sun may appear in it.`);
  }
  if (gapInfo && !gapInfo.credible && !coarse) {
    const leftName = gapInfo.left && gapInfo.left.feature.name;
    const rightName = gapInfo.right && gapInfo.right.feature.name;
    if (leftName && rightName) {
      detailParts.push(`The map shows a gap of about ${gapInfo.widthDeg.toFixed(1)}° between ${quote(leftName)} and ${quote(rightName)}, but trees, walls, unmapped or height-unknown buildings may still block the Sun.`);
    } else if (!leftName && !rightName) {
      detailParts.push(`The map shows a gap of about ${gapInfo.widthDeg.toFixed(1)}° in the mapped buildings, but trees, walls, unmapped or height-unknown buildings may still block the Sun.`);
    }
  }

  const dataBits = [];
  if (retrievedAt) {
    dataBits.push(`Mapped data: © OpenStreetMap contributors (ODbL), retrieved ${formatDate(retrievedAt)}${cachedAt && cachedAt !== retrievedAt ? ` (cached ${formatDate(cachedAt)})` : ""}.`);
  } else {
    dataBits.push("Mapped data: © OpenStreetMap contributors (ODbL).");
  }
  if (terrain) dataBits.push("Surface elevation: Copernicus DEM GLO-90 via Open-Meteo.");
  dataBits.push("Heights are mapped or estimated from building levels; trees, walls, temporary and unmapped structures are not included.");
  if (partial) dataBits.push("The building sample may be incomplete.");

  const statusText = status === "unavailable"
    ? "Landmark lookup is unavailable right now; the compass bearing remains the guidance."
    : (status === "partial"
      ? "Landmark guidance added from partial data; some buildings may be missing."
      : (status === "coarse"
        ? "Landmark guidance added as a broad direction because the location is approximate."
        : (status === "ok" ? "Landmark guidance added." : "")));

  return {
    primary: primary[0],
    detail: detailParts.join(" "),
    obstruction: obstructionText,
    terrain: terrainText,
    dataNote: dataBits.join(" "),
    status: statusText,
    accuracy: accuracyText,
    names: namesIn(allNamed),
    namedItems: allNamed,
    primaryItems,
    secondaryItems,
    gap: gapInfo,
    obstructionCount: obstructionItems.length,
    knownObstruction,
    unknownObstruction
  };
}

function formatDate(ms) {
  try {
    return new Date(ms).toLocaleDateString("en-GB", {
      day: "numeric", month: "short", year: "numeric", timeZone: "UTC"
    });
  } catch (error) {
    return new Date(ms).toISOString().slice(0, 10);
  }
}

/* ============================================================
   End-to-end pure analysis
============================================================ */

/**
 * Pure end-to-end analysis for tests and the browser service.
 */
export function analyzeAndGuide({
  features, lat, lon, bearing, mode, solar, accuracyM, source,
  partial = false, stale = false, terrain = null, retrievedAt = null,
  cachedAt = null, status = "ok", halfWidthDeg = DEFAULT_HALF_WIDTH_DEG,
  radiusM = DEFAULT_RADIUS_M
}) {
  const effectiveAccuracy = effectiveAccuracyFor(accuracyM, source);
  const coarse = effectiveAccuracy > 250;
  const analyses = analyzeFeatures({
    features, lat, lon, bearing, solar, accuracyM: effectiveAccuracy, radiusM
  });
  const observerInside = analyses.some((item) => item.inside);
  const gap = findGap({ analyses, solar, partial, coarse });
  const landmarks = selectLandmarks({ analyses, solar, gap, halfWidthDeg, coarse });
  const guidance = buildGuidance({
    mode, bearing, cardinal: bearingToCardinal(bearing), accuracyM: effectiveAccuracy,
    source, coarse, solar, analyses, gap, landmarks, partial, stale, observerInside,
    terrain, retrievedAt, cachedAt, status
  });
  return {
    status, partial, stale, coarse, effectiveAccuracy,
    analyses, gap, landmarks, guidance, terrain, observerInside,
    mapModel: buildMapModel({
      analyses, landmarks, gap, solar, lat, lon, accuracyM: effectiveAccuracy,
      partial, stale, terrain
    })
  };
}

/** Data for the optional viewing-direction map and its textual equivalent. */
export function buildMapModel({
  analyses, landmarks, gap, solar, lat, lon, accuracyM, partial, stale, terrain
}) {
  const named = (landmarks && landmarks.named) || [];
  const footprintItems = (analyses || [])
    .filter((item) => item.distanceToSweepDeg <= 25 && Number.isFinite(item.nearestDistance))
    .sort((a, b) => a.nearestDistance - b.nearestDistance)
    .slice(0, 40);
  const lines = [];
  if (Number.isFinite(accuracyM)) {
    lines.push(`Selected viewing point; location accuracy about ${Math.round(accuracyM)} m (an estimate, not a probability).`);
  }
  if (solar) {
    lines.push(`Solar bearing ${Math.round(solar.eventBearing)}° ${bearingToCardinal(solar.eventBearing)}; the Sun's bearing moves from ${Math.round(solar.startBearing)}° to ${Math.round(solar.endBearing)}° across the viewing window.`);
  }
  named.forEach((item) => {
    const side = item.sideResolvable
      ? (item.side === "left" ? "left of" : (item.side === "right" ? "right of" : "in line with"))
      : "in the direction of";
    let height = ", height not recorded";
    if (item.feature.heightM !== null) {
      height = item.feature.heightSource === "levels" || item.feature.heightSource === "parent-levels"
        ? `, about ${Math.round(item.feature.heightM)} m estimated from levels`
        : `, ${Math.round(item.feature.heightM)} m recorded`;
    }
    lines.push(`${item.feature.name} — bearing ${Math.round(item.nearestBearing)}°, about ${formatDistance(item.nearestDistance)} away${height}, ${side} the Sun.`);
  });
  if (!named.length) lines.push("No named landmark met the data-confidence threshold.");
  lines.push(`${footprintItems.length} mapped building footprint${footprintItems.length === 1 ? "" : "s"} in or near the viewing direction are shown.`);
  if (partial || stale) lines.push("The building sample is partial or cached; some footprints may be missing.");
  if (terrain && Number.isFinite(terrain.maxAngleDeg) && terrain.maxAngleDeg >= 0.5) {
    lines.push(`Surface elevation (90 m model): maximum apparent rise about ${terrain.maxAngleDeg.toFixed(1)}°.`);
  }
  return {
    observer: { lat, lon, accuracyM },
    solar: solar ? {
      startBearing: solar.startBearing,
      endBearing: solar.endBearing,
      eventBearing: solar.eventBearing,
      widthDeg: solar.widthDeg
    } : null,
    landmarks: named.map((item) => {
      const centroid = featureCentroid(item.feature);
      return {
        name: item.feature.name,
        lat: centroid ? centroid.lat : null,
        lon: centroid ? centroid.lon : null,
        bearing: item.nearestBearing,
        distanceM: item.nearestDistance,
        side: item.side
      };
    }),
    footprints: footprintItems.map((item) => ({
      id: item.feature.id,
      name: item.feature.name,
      rings: item.feature.outer,
      likely: item.likelyObstruction,
      unknown: item.unknownObstruction
    })),
    gap: gap ? {
      startBearing: gap.startBearing,
      endBearing: gap.endBearing,
      widthDeg: gap.widthDeg,
      credible: gap.credible
    } : null,
    lines
  };
}

/* ============================================================
   Network service (injected fetch/storage; no retries)
============================================================ */

function abortError() {
  if (typeof DOMException === "function") {
    return new DOMException("Aborted", "AbortError");
  }
  const error = new Error("Aborted");
  error.name = "AbortError";
  return error;
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs, signal) {
  const controller = new AbortController();
  let timedOut = false;
  let onAbort = null;
  if (signal) {
    if (signal.aborted) throw abortError();
    onAbort = () => controller.abort();
    signal.addEventListener("abort", onAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  let timeoutHandle = null;
  const timeoutPromise = new Promise((resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      const timeout = new Error("Landmark lookup timed out");
      timeout.code = "timeout";
      reject(timeout);
    }, timeoutMs + 1);
  });
  try {
    return await Promise.race([
      fetchImpl(url, { ...options, signal: controller.signal }),
      timeoutPromise
    ]);
  } catch (error) {
    if (timedOut || (error && error.code === "timeout")) {
      const timeout = new Error("Landmark lookup timed out");
      timeout.code = "timeout";
      throw timeout;
    }
    throw error;
  } finally {
    clearTimeout(timer);
    clearTimeout(timeoutHandle);
    if (onAbort) signal.removeEventListener("abort", onAbort);
  }
}

async function readCappedText(response, maxBytes) {
  const length = Number(response.headers && response.headers.get
    ? response.headers.get("content-length") : null);
  if (Number.isFinite(length) && length > maxBytes) {
    const error = new Error("Landmark response is too large");
    error.code = "too-large";
    throw error;
  }
  const text = await response.text();
  if (text.length > maxBytes) {
    const error = new Error("Landmark response is too large");
    error.code = "too-large";
    throw error;
  }
  return text;
}

function terrainCacheKey(points) {
  const text = points.map((point) =>
    `${point.lat.toFixed(4)},${point.lon.toFixed(4)},${Math.round(point.distance)}`
  ).join(";");
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0).toString(16);
}

async function loadTerrain({
  fetchImpl, storage, now, lat, lon, solar, timeoutMs, signal
}) {
  const points = buildTerrainPoints({ lat, lon, solar });
  if (!points.points.length) return null;
  const key = terrainCacheKey(points.points);
  const cache = readJSON(storage, DEM_CACHE_KEY, { schema: GEO_SCHEMA_VERSION, entries: {} });
  if (!cache.entries || typeof cache.entries !== "object" || Array.isArray(cache.entries)) {
    cache.entries = {};
  }
  const cached = cache.entries[key];
  if (cached && Number.isFinite(cached.fetchedAt) && now() - cached.fetchedAt <= DEM_TTL_MS) {
    return analyzeTerrain({
      groups: points.groups.map((group) => ({
        ...group,
        distances: TERRAIN_DISTANCES_M
      })),
      elevations: cached.elevations,
      originElevationM: cached.originElevationM
    });
  }
  const url = buildElevationUrl(points.points);
  try {
    const response = await fetchWithTimeout(fetchImpl, url, { method: "GET" }, timeoutMs, signal);
    if (!response.ok) return null;
    const payload = await response.json();
    const elevations = parseElevationResponse(payload);
    if (!elevations) return null;
    const originElevationM = elevations[0] !== null ? elevations[0] : null;
    // Without the observer's own ground elevation the apparent-angle
    // calculation would silently assume sea level. Return no terrain claim.
    if (originElevationM === null) return null;
    const groups = points.groups.map((group) => ({
      ...group,
      distances: TERRAIN_DISTANCES_M
    }));
    const terrain = analyzeTerrain({ groups, elevations, originElevationM });
    cache.entries[key] = {
      fetchedAt: now(),
      elevations,
      originElevationM
    };
    const keys = Object.keys(cache.entries);
    if (keys.length > 6) delete cache.entries[keys[0]];
    writeJSON(storage, DEM_CACHE_KEY, cache);
    return terrain;
  } catch (error) {
    if (error && error.name === "AbortError") throw error;
    return null;
  }
}

/**
 * Create a service with injected ports. One lookup = at most one Overpass
 * request and one elevation request; no retry loop.
 */
export function createLandmarkService({ fetchImpl, storage, now = Date.now } = {}) {
  if (typeof fetchImpl !== "function") throw new Error("fetchImpl is required");
  // If storage is unavailable (private mode, quota, disabled), keep the
  // per-session budget in memory rather than allowing unlimited requests.
  let memoryBudget = {
    day: new Date(now()).toISOString().slice(0, 10),
    count: 0
  };

  function ensureMemoryBudget() {
    const day = new Date(now()).toISOString().slice(0, 10);
    if (memoryBudget.day !== day) memoryBudget = { day, count: 0 };
  }

  function budgetAvailable() {
    ensureMemoryBudget();
    if (memoryBudget.count >= MAX_DAILY_REQUESTS) return false;
    // Keep the persisted budget too, so a reload does not reset the count.
    return storage ? canSpendBudget(storage, now()) : true;
  }

  function budgetSpend() {
    ensureMemoryBudget();
    memoryBudget.count += 1;
    // Even if the storage write fails (quota/private mode), the in-memory
    // count still caps this session.
    if (storage) spendBudget(storage, now());
  }

  async function lookup({
    lat, lon, bearing, mode, solar, accuracyM, source = "browser",
    signal, radiusM = DEFAULT_RADIUS_M, halfWidthDeg = DEFAULT_HALF_WIDTH_DEG,
    timeoutMs = 18000, force = false
  }) {
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || !solar) {
      return { status: "unavailable", reason: "insufficient-input", terrain: null };
    }
    const effectiveAccuracy = effectiveAccuracyFor(accuracyM, source);
    const coarse = effectiveAccuracy > 250;
    const rounded = {
      lat: roundTo(lat, coarse ? 3 : 4),
      lon: roundTo(lon, coarse ? 3 : 4)
    };
    const key = cacheKey(rounded.lat, rounded.lon, radiusM, coarse ? 3 : 4);
    const cache = readJSON(storage, CACHE_KEY, {
      schema: GEO_SCHEMA_VERSION, places: {}, savedAt: now()
    });
    if (!cache.places || typeof cache.places !== "object" || Array.isArray(cache.places)) {
      cache.places = {};
    }
    let entry = cache.places[key];
    let sourceKind = "cache";
    let networkError = null;
    let partial = false;

    let stale = !!entry && Number.isFinite(entry.fetchedAt) &&
      now() - entry.fetchedAt > BUILDING_TTL_MS;
    const covered = entry && coverageCovers(entry, solar);
    const needsNetwork = force || !entry || stale || !covered;

    if (needsNetwork) {
      const coolingDown = entry && Number.isFinite(entry.failedUntil) &&
        entry.failedUntil > now();
      if (!coolingDown && budgetAvailable()) {
        try {
          const query = buildOverpassQuery({
            lat: rounded.lat, lon: rounded.lon, bearing, radiusM, halfWidthDeg
          });
          const response = await fetchWithTimeout(
            fetchImpl,
            OVERPASS_ENDPOINT,
            {
              method: "POST",
              headers: { "Content-Type": "application/x-www-form-urlencoded" },
              body: "data=" + encodeURIComponent(query)
            },
            timeoutMs,
            signal
          );
          if (!response.ok) {
            const error = new Error(`Overpass request failed (${response.status})`);
            error.code = "http";
            error.status = response.status;
            throw error;
          }
          const text = await readCappedText(response, MAX_RESPONSE_BYTES);
          budgetSpend();
          let payload;
          try {
            payload = JSON.parse(text);
          } catch (error) {
            const malformed = new Error("Overpass returned malformed JSON");
            malformed.code = "malformed";
            throw malformed;
          }
          const parsed = parseOverpass(payload);
          const previousFeatures = entry && Array.isArray(entry.features) ? entry.features : [];
          const merged = new Map();
          previousFeatures.forEach((feature) => merged.set(feature.id, feature));
          parsed.features.forEach((feature) => merged.set(feature.id, feature));
          const coverage = unionIntervals(
            (entry && entry.coverage ? entry.coverage : []).concat([
              { start: bearing - halfWidthDeg, width: halfWidthDeg * 2 }
            ])
          );
          entry = {
            schema: GEO_SCHEMA_VERSION,
            key,
            lat: rounded.lat,
            lon: rounded.lon,
            radiusM,
            features: Array.from(merged.values()),
            coverage,
            fetchedAt: now(),
            partial: parsed.partial,
            reason: parsed.reason,
            failedUntil: null
          };
          partial = parsed.partial;
          stale = false;
          sourceKind = "network";
        } catch (error) {
          if (error && error.name === "AbortError") throw error;
          networkError = error;
          if (entry) {
            entry.failedUntil = now() + FAILURE_COOLDOWN_MS;
            cache.places[key] = entry;
            writeJSON(storage, CACHE_KEY, pruneCache(cache, now()));
            sourceKind = "cache-stale";
            partial = true;
          } else {
            sourceKind = "failed";
            // Remember the cooldown even without geometry so a re-render does
            // not hammer a failing public service.
            const failed = {
              schema: GEO_SCHEMA_VERSION, key, lat: rounded.lat, lon: rounded.lon,
              radiusM, features: [], coverage: [], fetchedAt: now(), partial: true,
              reason: "failed", failedUntil: now() + FAILURE_COOLDOWN_MS
            };
            cache.places[key] = failed;
            writeJSON(storage, CACHE_KEY, pruneCache(cache, now()));
          }
        }
      } else {
        sourceKind = "budget-or-cooldown";
      }
    }

    if (entry && sourceKind === "network") {
      cache.places[key] = entry;
      writeJSON(storage, CACHE_KEY, pruneCache(cache, now()));
    }
    if (entry && stale) partial = true;
    if (entry && !coverageCovers(entry, solar)) partial = true;
    if (entry && entry.partial) partial = true;

    const features = entry && Array.isArray(entry.features) ? entry.features : [];
    let terrain = null;
    // If the building lookup failed and there is no cached entry, do not add a
    // second third-party request just for terrain; fall back cleanly instead.
    const shouldLoadTerrain = !!entry || !networkError;
    if (shouldLoadTerrain) {
      try {
        terrain = await loadTerrain({
          fetchImpl, storage, now, lat: rounded.lat, lon: rounded.lon,
          solar, timeoutMs, signal
        });
      } catch (error) {
        if (error && error.name === "AbortError") throw error;
        terrain = null;
      }
    }

    if (!features.length) {
      const guidance = buildGuidance({
        mode, bearing, cardinal: bearingToCardinal(bearing), accuracyM: effectiveAccuracy,
        source, coarse, solar, analyses: [], gap: null,
        landmarks: { primary: [], secondary: [], named: [] },
        partial: true, stale: false, observerInside: false, terrain,
        retrievedAt: entry ? entry.fetchedAt : null,
        cachedAt: entry ? entry.fetchedAt : null,
        status: "unavailable"
      });
      return {
        status: "unavailable",
        reason: networkError ? (networkError.code || "network") : "no-data",
        source: sourceKind,
        partial: true,
        stale,
        coarse,
        effectiveAccuracy,
        features,
        terrain,
        guidance,
        mapModel: buildMapModel({
          analyses: [], landmarks: { named: [] }, gap: null, solar,
          lat: rounded.lat, lon: rounded.lon, accuracyM: effectiveAccuracy,
          partial: true, stale, terrain
        })
      };
    }

    const status = partial || stale ? "partial" : (coarse ? "coarse" : "ok");
    const analysed = analyzeAndGuide({
      features, lat: rounded.lat, lon: rounded.lon, bearing, mode, solar,
      accuracyM: effectiveAccuracy, source, partial, stale, terrain,
      retrievedAt: entry ? entry.fetchedAt : null,
      cachedAt: entry ? entry.fetchedAt : null,
      status, halfWidthDeg, radiusM
    });
    return {
      ...analysed,
      source: sourceKind,
      reason: networkError ? (networkError.code || "network") : null,
      features,
      rounded,
      radiusM
    };
  }

  function clearCache() {
    if (!storage) return;
    storage.removeItem(CACHE_KEY);
    storage.removeItem(DEM_CACHE_KEY);
  }

  return { lookup, clearCache };
}

export { OVERPASS_ENDPOINT, ELEVATION_ENDPOINT, TERRAIN_DISTANCES_M };
