import test from "node:test";
import assert from "node:assert/strict";

import {
  analyzeAndGuide,
  analyzeTerrain,
  bearingBetween,
  bearingToCardinal,
  buildElevationUrl,
  buildOverpassQuery,
  buildTerrainPoints,
  buildWedgePolygon,
  cacheKey,
  createFeature,
  createLandmarkService,
  createMemoryStorage,
  destinationPoint,
  findGap,
  intervalContains,
  normalizeBearing,
  parseOverpass,
  pointInFeatureXY,
  pointInRingXY,
  rayFeatureDistance,
  ringBearingInterval,
  sampleSolarWindow,
  summarizeSolar,
  wrap180
} from "../../src/landmarks.js";

const LAT = 13.7317;
const LON = 100.5415;

function metersOffset(lat, lon, eastM, northM) {
  return {
    lat: lat + northM / 110540,
    lon: lon + eastM / (111320 * Math.cos((lat * Math.PI) / 180))
  };
}

/** A rectangle centred at a bearing/distance; shiftM moves it sideways. */
function orientedRect({
  bearing, distance, shiftM = 0, lengthM = 40, depthM = 40
}) {
  const centre = destinationPoint(LAT, LON, bearing, distance);
  const b = (bearing * Math.PI) / 180;
  const along = { x: Math.sin(b), y: Math.cos(b) };
  const perp = { x: Math.cos(b), y: -Math.sin(b) };
  const sx = perp.x * shiftM;
  const sy = perp.y * shiftM;
  const corners = [
    [-depthM / 2, -lengthM / 2],
    [-depthM / 2, lengthM / 2],
    [depthM / 2, lengthM / 2],
    [depthM / 2, -lengthM / 2]
  ].map(([da, dp]) => metersOffset(
    centre.lat, centre.lon,
    along.x * da + perp.x * dp + sx,
    along.y * da + perp.y * dp + sy
  ));
  corners.push({ ...corners[0] });
  return corners;
}

function featureAt({
  id = "way/1", bearing = 112, distance = 500, name = "Test Tower",
  height = "50", levels = null, shiftM = 0, lengthM = 40, depthM = 40,
  width = null, outer = null, inner = [], tags = {}
}) {
  const tagMap = { building: "yes", ...tags };
  if (name !== null) tagMap.name = name;
  if (height !== null) tagMap.height = String(height);
  if (levels !== null) tagMap["building:levels"] = String(levels);
  return createFeature({
    id,
    tags: tagMap,
    outer: outer || [orientedRect({
      bearing, distance, shiftM,
      lengthM: width === null ? lengthM : width,
      depthM: width === null ? depthM : Math.min(depthM, width)
    })],
    inner
  });
}

function makeSolar({ eventBearing = 112, width = 4, altitude = -0.833, samples = 7, stepToNorth = false } = {}) {
  const list = [];
  for (let i = 0; i < samples; i++) {
    const fraction = samples === 1 ? 0.5 : i / (samples - 1);
    const bearing = normalizeBearing(eventBearing - width / 2 + width * fraction);
    const altitudeDeg = altitude + fraction * 0.5;
    list.push({
      timeMs: i * 300000,
      bearingDeg: bearing,
      altitudeDeg,
      sunTopDeg: altitudeDeg + 0.833
    });
  }
  return summarizeSolar(list, eventBearing);
}

function run({
  features, solar = makeSolar(), bearing = 112, mode = "sunrise",
  accuracyM = 35, source = "browser", partial = false, status = "ok",
  terrain = null
}) {
  return analyzeAndGuide({
    features, lat: LAT, lon: LON, bearing, mode, solar, accuracyM, source,
    partial, status, terrain
  });
}

test("bearing helpers handle north wrap and compass labels", () => {
  assert.equal(bearingToCardinal(112.1), "ESE");
  assert.equal(bearingToCardinal(0), "N");
  assert.equal(bearingToCardinal(359), "N");
  assert.equal(wrap180(350 - 10), -20);
  assert.equal(wrap180(10 - 350), 20);
  assert.ok(Math.abs(bearingBetween(LAT, LON, LAT, LON + 0.01) - 90) < 0.2);
});

test("a building directly on the solar sightline is an obstruction candidate", () => {
  const building = featureAt({ distance: 500, name: "Sathorn Tower", height: 60 });
  const result = run({ features: [building] });
  assert.equal(result.analyses[0].distance !== null, true);
  assert.equal(result.analyses[0].likelyObstruction, true);
  assert.match(result.guidance.primary, /Sathorn Tower/);
  assert.match(result.guidance.obstruction, /may hide the Sun around sunsight/);
});

test("buildings left and right are identified facing the Sun", () => {
  const left = featureAt({ id: "way/1", bearing: 103, distance: 400, name: "Left Tower" });
  const right = featureAt({ id: "way/2", bearing: 121, distance: 450, name: "Right Tower" });
  const result = run({ features: [left, right] });
  const leftAnalysis = result.analyses.find((item) => item.feature.name === "Left Tower");
  const rightAnalysis = result.analyses.find((item) => item.feature.name === "Right Tower");
  assert.equal(leftAnalysis.side, "left");
  assert.equal(rightAnalysis.side, "right");
  const combined = result.guidance.primary + " " + result.guidance.detail;
  assert.match(combined, /left/);
  assert.match(combined, /right/);
});

test("a named landmark just right of the Sun uses grammatical side text", () => {
  const right = featureAt({ bearing: 120, distance: 400, name: "Right Tower", height: 60, width: 10, depthM: 10 });
  const result = run({ features: [right] });
  assert.match(result.guidance.primary, /just to the right of “Right Tower”/);
});

test("a localized name:xx tag is used when no English/local name exists", () => {
  const localized = createFeature({
    id: "way/1",
    tags: { building: "yes", "name:th": "อาคารทดสอบ", height: "20" },
    outer: [orientedRect({ bearing: 112, distance: 400 })]
  });
  assert.equal(localized.name, "อาคารทดสอบ");
});

test("a large footprint whose centre is outside the solar direction still intersects", () => {
  // Centred at 138°, but a long wall shifted 250 m sideways crosses 112°.
  const wall = featureAt({
    bearing: 112, distance: 500, shiftM: 250, lengthM: 800, depthM: 30,
    name: "Long Wall", height: 25
  });
  const result = run({ features: [wall] });
  assert.equal(result.analyses[0].distance !== null, true,
    "the ray should hit the wall even though its centroid is off-axis");
  assert.equal(result.analyses[0].likelyObstruction, true);
});

test("unnamed footprints obstruct but are never named", () => {
  const unnamed = featureAt({ name: null, distance: 300, height: 40 });
  const result = run({ features: [unnamed] });
  assert.equal(result.analyses[0].unknownHeight, false);
  assert.equal(result.analyses[0].likelyObstruction, true);
  assert.equal(result.guidance.names.length, 0);
  assert.doesNotMatch(result.guidance.primary, /“/);
  assert.match(result.guidance.obstruction, /may hide the Sun/);
});

test("a low mapped building that crosses the direction is described accurately", () => {
  const low = featureAt({ distance: 500, name: "Low Shed", height: 2 });
  const result = run({ features: [low] });
  assert.equal(result.analyses[0].distance !== null, true);
  assert.equal(result.analyses[0].likelyObstruction, false);
  assert.match(result.guidance.obstruction, /tops are below the Sun/);
  assert.doesNotMatch(result.guidance.obstruction, /No mapped building footprint/);
});

test("missing height is unknown, never zero, and prevents a clear claim", () => {
  const noHeight = featureAt({ height: null, name: "Unrecorded Building", distance: 300 });
  const result = run({ features: [noHeight] });
  assert.equal(result.analyses[0].feature.heightM, null);
  assert.equal(result.analyses[0].topAngleDeg, null);
  assert.equal(result.analyses[0].unknownObstruction, true);
  assert.match(result.guidance.obstruction, /no recorded height/);
  assert.doesNotMatch(result.guidance.obstruction, /No mapped building footprint/);
});

test("building levels give an estimated height, marked as an estimate", () => {
  const levelsOnly = featureAt({ height: null, levels: 12, name: "Levels Tower" });
  assert.equal(levelsOnly.heightM, 36);
  assert.equal(levelsOnly.heightSource, "levels");
});

test("features beyond the configured radius are not used as landmarks", () => {
  const far = featureAt({ distance: 4000, name: "Far Tower", height: 80 });
  const result = run({ features: [far] });
  assert.equal(result.analyses.length, 0);
  assert.equal(result.guidance.names.length, 0);
  assert.match(result.guidance.primary, /^Look /);
});

test("overlapping footprints do not crash and still count as obstructions", () => {
  const a = featureAt({ id: "way/1", name: "A", distance: 400, height: 30 });
  const b = featureAt({ id: "way/2", name: "B", distance: 410, height: 35 });
  const result = run({ features: [a, b] });
  assert.equal(result.analyses.length, 2);
  assert.equal(result.guidance.obstructionCount, 2);
});

test("multipolygon relations with split outer ways and an inner hole are assembled", () => {
  const outer = orientedRect({ bearing: 112, distance: 500, lengthM: 200, depthM: 200 });
  const hole = orientedRect({ bearing: 112, distance: 500, lengthM: 60, depthM: 60 });
  const payload = {
    elements: [
      { type: "way", id: 1, tags: {}, geometry: [outer[0], outer[1], outer[2]] },
      { type: "way", id: 2, tags: {}, geometry: [outer[2], outer[3], outer[0]] },
      { type: "way", id: 3, tags: {}, geometry: hole },
      {
        type: "relation", id: 10,
        tags: { type: "multipolygon", building: "yes", name: "Courtyard Tower", height: "40" },
        members: [
          { type: "way", ref: 1, role: "outer", geometry: [outer[0], outer[1], outer[2]] },
          { type: "way", ref: 2, role: "outer", geometry: [outer[2], outer[3], outer[0]] },
          { type: "way", ref: 3, role: "inner", geometry: hole }
        ]
      }
    ]
  };
  const parsed = parseOverpass(payload);
  assert.equal(parsed.features.length, 1);
  const feature = parsed.features[0];
  assert.equal(feature.name, "Courtyard Tower");
  assert.equal(feature.outer.length, 1);
  assert.equal(feature.inner.length, 1);
  assert.equal(feature.outer[0].length >= 4, true);
  assert.equal(feature.inner[0].length >= 4, true);

  const toXY = (ring) => ring.map((point) => ({
    x: (point.lon - LON) * 111320 * Math.cos((LAT * Math.PI) / 180),
    y: (point.lat - LAT) * 110540
  }));
  const ringsXY = {
    outer: feature.outer.map(toXY),
    inner: feature.inner.map(toXY)
  };
  // The courtyard is not solid; the surrounding building ring is.
  const holeCentre = destinationPoint(LAT, LON, 112, 500);
  const holeLocal = {
    x: (holeCentre.lon - LON) * 111320 * Math.cos((LAT * Math.PI) / 180),
    y: (holeCentre.lat - LAT) * 110540
  };
  assert.equal(pointInFeatureXY(holeLocal, ringsXY), false);
  assert.equal(pointInFeatureXY({ x: 0, y: 0 }, ringsXY), false);
  // From outside, the building facade is still an obstruction.
  assert.notEqual(rayFeatureDistance({ x: 0, y: 0 }, 112, ringsXY), null);
});

test("building:part prisms are parsed separately and parent height is not inflated", () => {
  const parentOuter = orientedRect({ bearing: 112, distance: 500, lengthM: 120, depthM: 120 });
  const partOuter = orientedRect({ bearing: 112, distance: 500, lengthM: 40, depthM: 40 });
  const payload = {
    elements: [
      { type: "way", id: 1, tags: { building: "yes", name: "Podium", height: "30" }, geometry: parentOuter },
      { type: "way", id: 2, tags: { "building:part": "yes", height: "90" }, geometry: partOuter }
    ]
  };
  const parsed = parseOverpass(payload);
  const parent = parsed.features.find((feature) => feature.name === "Podium");
  const part = parsed.features.find((feature) => feature.isPart);
  assert.equal(parsed.partCount, 1);
  assert.equal(parent.heightM, 30);
  assert.equal(parent.hasParts, true);
  assert.equal(part.heightM, 90);
  assert.equal(part.parentId, parent.id);
});

test("an observer inside a footprint suppresses the obstruction claim", () => {
  const around = [
    { lat: LAT - 0.001, lon: LON - 0.001 },
    { lat: LAT - 0.001, lon: LON + 0.001 },
    { lat: LAT + 0.001, lon: LON + 0.001 },
    { lat: LAT + 0.001, lon: LON - 0.001 },
    { lat: LAT - 0.001, lon: LON - 0.001 }
  ];
  const inside = featureAt({ name: "Your Building", outer: [around] });
  const result = run({ features: [inside] });
  assert.equal(result.observerInside, true);
  assert.match(result.guidance.obstruction, /inside a mapped building/);
});

test("46 m uncertainty suppresses a side claim for a close building", () => {
  const close = featureAt({ bearing: 118, distance: 150, name: "Close Tower", width: 10, depthM: 10 });
  const result = run({ features: [close], accuracyM: 46 });
  assert.equal(result.analyses[0].sideResolvable, false);
  assert.match(result.guidance.primary, /in the direction of/);
});

test("a coarse IP location never produces a precise side claim", () => {
  const building = featureAt({ bearing: 120, distance: 400, name: "Far Tower" });
  const result = run({ features: [building], accuracyM: null, source: "ip" });
  assert.equal(result.coarse, true);
  assert.match(result.guidance.primary, /in the direction of/);
  assert.match(result.guidance.accuracy, /approximate/);
});

test("solar bearings crossing north are summarised and kept circular", () => {
  const solar = makeSolar({ eventBearing: 2, width: 10, samples: 7 });
  assert.equal(solar.crossesNorth, true);
  const blockers = [
    featureAt({ id: "way/1", bearing: 357, distance: 400, name: "West", width: 20, height: 30 }),
    featureAt({ id: "way/2", bearing: 7, distance: 400, name: "East", width: 20, height: 30 })
  ];
  const gap = findGap({
    analyses: run({ features: blockers, solar, bearing: 2 }).analyses,
    solar
  });
  const summary = run({ features: blockers, solar, bearing: 2 });
  assert.ok(summary.analyses[0].visibleIntervals.length >= 1);
  assert.ok(gap === null || gap.startBearing >= 0);
});

test("changing solar trajectory is sampled across the window", () => {
  const samples = sampleSolarWindow({
    sunPosition: (ms) => ({
      azimuth: ((112 + (ms / 3600000) * 2 - 180) * Math.PI) / 180,
      altitude: ((-0.833 + (ms / 3600000) * 4) * Math.PI) / 180
    }),
    startMs: 0,
    endMs: 3600000,
    eventMs: 1800000,
    stepMinutes: 10
  });
  assert.equal(samples.length >= 7, true);
  const summary = summarizeSolar(samples, 114);
  assert.ok(summary.widthDeg >= 1.9 && summary.widthDeg <= 2.1);
  assert.ok(summary.maxSunTopDeg > summary.minSunTopDeg);
});

test("partial data forbids a credible gap and a clear-horizon claim", () => {
  const left = featureAt({ id: "way/1", bearing: 105, distance: 400, name: "Left", width: 10, height: 40 });
  const right = featureAt({ id: "way/2", bearing: 119, distance: 400, name: "Right", width: 10, height: 40 });
  const solar = makeSolar({ eventBearing: 112, width: 8 });
  const result = run({ features: [left, right], solar, partial: true, status: "partial" });
  assert.equal(result.gap.credible, false);
  assert.match(result.guidance.obstruction, /may be incomplete/);
});

test("a gap between two known-height named buildings can be credible", () => {
  const left = featureAt({ id: "way/1", bearing: 108, distance: 400, name: "Left", width: 8, height: 5 });
  const right = featureAt({ id: "way/2", bearing: 116, distance: 400, name: "Right", width: 8, height: 5 });
  const solar = makeSolar({ eventBearing: 112, width: 6, altitude: 2 });
  const result = run({ features: [left, right], solar });
  assert.equal(result.gap.credible, true);
  assert.match(result.guidance.primary, /between/);
  assert.match(result.guidance.primary, /Left/);
  assert.match(result.guidance.primary, /Right/);
});

test("a coarse location cannot produce a credible gap", () => {
  const left = featureAt({ id: "way/1", bearing: 108, distance: 400, name: "Left", width: 8, height: 5 });
  const right = featureAt({ id: "way/2", bearing: 116, distance: 400, name: "Right", width: 8, height: 5 });
  const solar = makeSolar({ eventBearing: 112, width: 6, altitude: 2 });
  const result = run({ features: [left, right], solar, accuracyM: null, source: "ip" });
  assert.equal(result.coarse, true);
  assert.equal(result.gap.credible, false);
  assert.doesNotMatch(result.guidance.detail, /The map shows a gap/);
});

test("truncated Overpass output is marked partial", () => {
  const payload = {
    remark: "runtime error: Query timed out",
    elements: [{
      type: "way", id: 1, tags: { building: "yes" },
      geometry: [
        { lat: LAT, lon: LON },
        { lat: LAT + 0.001, lon: LON },
        { lat: LAT + 0.001, lon: LON + 0.001 }
      ]
    }]
  };
  const parsed = parseOverpass(payload, { limit: 1 });
  assert.equal(parsed.partial, true);
  assert.match(parsed.remark, /timed out/);
});

test("malformed Overpass payload is partial and empty", () => {
  const parsed = parseOverpass({ elements: "nope" });
  assert.equal(parsed.partial, true);
  assert.equal(parsed.features.length, 0);
});

test("rural and remote locations fall back to compass text", () => {
  const rural = run({ features: [], status: "ok" });
  assert.match(rural.guidance.primary, /^Look /);
  assert.equal(rural.guidance.names.length, 0);
  const remote = run({ features: [], status: "unavailable" });
  assert.match(remote.guidance.primary, /^Look /);
  assert.match(remote.guidance.status, /unavailable/);
});

test("a rural location with one low named building still gets a reference", () => {
  const barn = featureAt({ bearing: 108, distance: 600, name: "Hill Barn", height: 6, width: 12, depthM: 12 });
  const result = run({ features: [barn] });
  assert.match(result.guidance.primary, /Hill Barn/);
  assert.equal(result.observerInside, false);
  assert.equal(result.guidance.obstructionCount, 0);
});

test("terrain analysis applies curvature and can describe a ridge", () => {
  const solar = makeSolar({ eventBearing: 270, width: 4 });
  const points = buildTerrainPoints({ lat: LAT, lon: LON, solar });
  assert.equal(points.points.length, 1 + 5 * 10);
  const groups = points.groups.map((group) => ({ ...group, distances: [300, 600, 1000, 1500, 2200, 3200, 4500, 6000, 7200, 8000] }));
  const elevations = new Array(points.points.length).fill(5);
  // Put a 300 m ridge at 3.2 km on the middle ray.
  const ridgeIndex = groups[2].indices[5];
  elevations[ridgeIndex] = 300;
  const terrain = analyzeTerrain({ groups, elevations, originElevationM: 5 });
  assert.ok(terrain.maxAngleDeg > 1);
  const result = run({ features: [], solar, bearing: 270, terrain });
  assert.match(result.guidance.terrain, /rises about/);
});

test("flat terrain suppresses the terrain sentence", () => {
  const solar = makeSolar({ eventBearing: 270, width: 4 });
  const points = buildTerrainPoints({ lat: LAT, lon: LON, solar });
  const groups = points.groups.map((group) => ({ ...group, distances: [300, 600, 1000, 1500, 2200, 3200, 4500, 6000, 7200, 8000] }));
  const elevations = new Array(points.points.length).fill(5);
  const terrain = analyzeTerrain({ groups, elevations, originElevationM: 5 });
  const result = run({ features: [], solar, bearing: 270, terrain });
  assert.equal(result.guidance.terrain, "");
});

test("wedge query includes the observer, an arc, and the bounded out clause", () => {
  const polygon = buildWedgePolygon({ lat: LAT, lon: LON, bearing: 112, radiusM: 1500 });
  assert.ok(polygon.length >= 8);
  assert.equal(polygon[0].lat, LAT);
  const query = buildOverpassQuery({ lat: LAT, lon: LON, bearing: 112, radiusM: 1500 });
  assert.match(query, /^\[out:json\]\[timeout:15\];/);
  assert.match(query, /out body geom 900;/);
  assert.match(query, /way\["building:part"\]/);
  assert.doesNotMatch(query, /around:/);
});

test("elevation URL carries multiple points in one request", () => {
  const solar = makeSolar({ eventBearing: 270, width: 4 });
  const points = buildTerrainPoints({ lat: LAT, lon: LON, solar });
  const url = buildElevationUrl(points.points);
  assert.match(url, /latitude=/);
  assert.match(url, /longitude=/);
  assert.ok(url.split("%2C").length > 20);
});

/* ============================================================
   Service tests (injected fetch and storage; no live API)
============================================================ */

function overpassPayload(featureName = "Service Tower") {
  return {
    elements: [{
      type: "way",
      id: 99,
      tags: { building: "yes", name: featureName, height: "55" },
      geometry: orientedRect({ bearing: 112, distance: 500, lengthM: 40, depthM: 40 })
    }]
  };
}

function fakeResponse(body, { ok = true, status = 200 } = {}) {
  const text = typeof body === "string" ? body : JSON.stringify(body);
  return {
    ok,
    status,
    headers: { get: () => String(text.length) },
    text: async () => text,
    json: async () => (typeof body === "string" ? JSON.parse(body) : body)
  };
}

function serviceHarness({ overpassResponse, elevationResponse, now = () => 1_700_000_000_000 } = {}) {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes("overpass-api.de")) {
      if (typeof overpassResponse === "function") return overpassResponse(url, calls);
      return overpassResponse || fakeResponse(overpassPayload());
    }
    if (url.includes("/v1/elevation")) {
      if (typeof elevationResponse === "function") return elevationResponse(url, calls);
      return elevationResponse || fakeResponse({ elevation: new Array(51).fill(5) });
    }
    throw new Error("Unexpected URL " + url);
  };
  const storage = createMemoryStorage();
  const service = createLandmarkService({ fetchImpl, storage, now });
  return { service, storage, calls };
}

test("service caches Overpass and elevation data and reuses it", async () => {
  const harness = serviceHarness();
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  const first = await harness.service.lookup({
    lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar,
    accuracyM: 35, source: "browser"
  });
  assert.equal(first.status, "ok");
  assert.match(first.guidance.primary, /Service Tower/);
  assert.equal(harness.calls.filter((url) => url.includes("overpass")).length, 1);
  assert.equal(harness.calls.filter((url) => url.includes("elevation")).length, 1);

  const second = await harness.service.lookup({
    lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar,
    accuracyM: 35, source: "browser"
  });
  assert.equal(second.source, "cache");
  assert.equal(harness.calls.filter((url) => url.includes("overpass")).length, 1);
  assert.equal(harness.calls.filter((url) => url.includes("elevation")).length, 1);
});

test("stale building geometry is refreshed after the TTL", async () => {
  let clock = 1_700_000_000_000;
  const harness = serviceHarness({ now: () => clock });
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  await harness.service.lookup({ lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35 });
  clock += 8 * 24 * 60 * 60 * 1000;
  const second = await harness.service.lookup({ lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35 });
  assert.equal(second.status, "ok");
  assert.equal(harness.calls.filter((url) => url.includes("overpass")).length, 2);
});

test("service does not refetch for a sunset echo within cached coverage", async () => {
  const harness = serviceHarness();
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  await harness.service.lookup({ lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35 });
  const echo = makeSolar({ eventBearing: 114, width: 4 });
  const second = await harness.service.lookup({ lat: LAT, lon: LON, bearing: 114, mode: "sunrise", solar: echo, accuracyM: 35 });
  assert.equal(second.source, "cache");
  assert.equal(harness.calls.filter((url) => url.includes("overpass")).length, 1);
});

test("service returns unavailable on Overpass 500 and does not loop", async () => {
  const harness = serviceHarness({
    overpassResponse: fakeResponse("{}", { ok: false, status: 500 })
  });
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  const first = await harness.service.lookup({ lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35 });
  assert.equal(first.status, "unavailable");
  const second = await harness.service.lookup({ lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35 });
  assert.equal(second.status, "unavailable");
  assert.equal(harness.calls.filter((url) => url.includes("overpass")).length, 1,
    "a failure cooldown must prevent a retry loop");
});

test("service treats a timeout as unavailable without retrying", async () => {
  const harness = serviceHarness({
    overpassResponse: () => new Promise(() => {})
  });
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  const result = await harness.service.lookup({
    lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar,
    accuracyM: 35, timeoutMs: 10
  });
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "timeout");
});

test("elevation failure does not remove building guidance", async () => {
  const harness = serviceHarness({
    elevationResponse: fakeResponse("{}", { ok: false, status: 500 })
  });
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  const result = await harness.service.lookup({ lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35 });
  assert.equal(result.status, "ok");
  assert.equal(result.terrain, null);
  assert.match(result.guidance.primary, /Service Tower/);
});

test("service marks a truncated Overpass response as partial", async () => {
  const payload = overpassPayload("Partial Tower");
  payload.remark = "runtime error: Query timed out";
  const harness = serviceHarness({ overpassResponse: fakeResponse(payload) });
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  const result = await harness.service.lookup({ lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35 });
  assert.equal(result.status, "partial");
  assert.match(result.guidance.obstruction, /may be incomplete/);
});

test("service respects the daily request budget", async () => {
  const harness = serviceHarness();
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  for (let i = 0; i < 4; i++) {
    await harness.service.lookup({
      lat: LAT + i * 0.01, lon: LON + i * 0.01, bearing: 112,
      mode: "sunrise", solar, accuracyM: 35
    });
  }
  assert.equal(harness.calls.filter((url) => url.includes("overpass")).length, 3);
});

test("service tolerates a malformed cached object", async () => {
  const harness = serviceHarness();
  harness.storage.setItem("sunclipse.geo.v1", JSON.stringify({ schema: 1 }));
  harness.storage.setItem("sunclipse.geo.dem.v1", JSON.stringify({ schema: 1 }));
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  const result = await harness.service.lookup({
    lat: LAT, lon: LON, bearing: 112, mode: "sunrise", solar, accuracyM: 35
  });
  assert.equal(result.status, "ok");
  assert.match(result.guidance.primary, /Service Tower/);
});

test("the daily budget is kept in memory when storage is unavailable", async () => {
  const calls = [];
  const fetchImpl = async (url) => {
    calls.push(url);
    if (url.includes("overpass-api.de")) {
      return fakeResponse(overpassPayload("Memory Tower"));
    }
    return fakeResponse({ elevation: new Array(51).fill(5) });
  };
  const service = createLandmarkService({ fetchImpl, storage: null, now: () => 1_700_000_000_000 });
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  for (let i = 0; i < 4; i++) {
    await service.lookup({
      lat: LAT + i * 0.01, lon: LON + i * 0.01, bearing: 112,
      mode: "sunrise", solar, accuracyM: 35
    });
  }
  assert.equal(calls.filter((url) => url.includes("overpass")).length, 3);
});

test("cache keys round coordinates", () => {
  assert.equal(cacheKey(13.73174, 100.54154, 1500), "13.7317,100.5415|r1500");
  assert.equal(cacheKey(13.73174, 100.54154, 1500, 3), "13.732,100.542|r1500");
});

test("analysis does not mutate the solar or landmark inputs", () => {
  const solar = makeSolar({ eventBearing: 112, width: 6 });
  const before = JSON.stringify(solar);
  const building = featureAt({ name: "Immutable", distance: 500 });
  run({ features: [building], solar });
  assert.equal(JSON.stringify(solar), before);
});
