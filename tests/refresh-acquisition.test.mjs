import test from "node:test";
import assert from "node:assert/strict";
import { createRefreshClient, buildLiveDataset, fetchWeatherBatch } from "../scripts/fetch-live-data.mjs";
import { parsePoiObservation } from "../scripts/dwd-stations.mjs";
import { GRID_SOURCE_URLS } from "../scripts/grid-sources.mjs";

const origin = "https://forecast.example.test/";
const epoch = Date.parse("2026-12-10T12:00:00Z");
function fixture(fetchImpl, timeoutMs) {
  let clock = epoch;
  const delays = [];
  const events = [];
  const client = createRefreshClient({
    fetchImpl, timeoutMs, now: () => clock, random: () => 0.25,
    wait: async (delay) => { clock += delay; delays.push(delay); },
    onDiagnostic: (event) => events.push(event)
  });
  return { client, events, delays };
}

test("connect timeout, 503 and truncated JSON retry only the failed endpoint with jitter", async () => {
  let calls = 0;
  const { client, delays, events } = fixture(async () => {
    calls++;
    if (calls === 1) throw new TypeError("fetch failed", { cause: { code: "UND_ERR_CONNECT_TIMEOUT" } });
    if (calls === 2) return new Response("unavailable", { status: 503 });
    if (calls === 3) return new Response("[");
    return Response.json(["ok"]);
  });
  const result = await client.request(origin, { source: "forecast", batchNumber: 3, decode: (response) => response.json() });
  assert.deepEqual(result, ["ok"]);
  assert.deepEqual(delays, [1750, 3250, 6250]);
  const retries = events.filter((event) => event.type === "retry");
  assert.deepEqual(retries.map((event) => event.code), ["UND_ERR_CONNECT_TIMEOUT", "HTTP_503", "INVALID_JSON"]);
  assert.ok(retries.every((event) => event.source === "forecast" && event.batchNumber === 3));
});

test("permanent HTTP errors stop immediately without storing the URL or body", async () => {
  const { client, delays, events } = fixture(async () => new Response("sensitive content", { status: 400 }));
  await assert.rejects(client.request(origin + "?secret=abc"), { code: "HTTP_400", attempt: 1 });
  assert.deepEqual(delays, []);
  assert.doesNotMatch(JSON.stringify(events), /secret|sensitive/);
});

test("429 respects both Retry-After formats and the per-host limit across models", async () => {
  let calls = 0;
  const { client, delays } = fixture(async () => {
    calls++;
    const value = calls === 1 ? "6" : new Date(epoch + 15_000).toUTCString();
    return new Response(null, { status: 429, headers: { "Retry-After": value } });
  });
  await assert.rejects(client.request(origin + "d2"), { code: "HTTP_429", attempt: 3, stopReason: "rate-limit" });
  await assert.rejects(client.request(origin + "seamless"), { code: "RATE_LIMIT_BUDGET" });
  assert.deepEqual(delays, [6250, 9000]);
  assert.equal(calls, 3);
});

test("a request cooling down cannot send after concurrent 429s exhaust its host budget", async () => {
  let time = epoch;
  let wake, finishThird;
  const cooldown = new Promise(resolve => { wake = resolve; });
  const third = new Promise(resolve => { finishThird = resolve; });
  let sent = 0;
  const client = createRefreshClient({
    now: () => time, random: () => 0, wait: () => cooldown,
    fetchImpl: async () => {
      if (++sent === 3) await third;
      return new Response(null, { status: 429, headers: { "Retry-After": "10" } });
    }
  });
  const start = () => assert.rejects(client.request(origin, { attempts: 1 }), { code: "HTTP_429" });
  const inFlight = [start(), start(), start()];
  await Promise.all(inFlight.slice(0, 2));
  const cooling = assert.rejects(client.request(origin, { repair: true, attempts: 1 }), { code: "RATE_LIMIT_BUDGET" });
  finishThird();
  await inFlight[2];
  time += 10_000;
  wake();
  await cooling;
  assert.equal(sent, 3);
});

test("time budget blocks oversized Retry-After and expires across consecutive calls", async () => {
  const { client, delays } = fixture(async () => new Response(null, { status: 429 }), 45_000);
  await assert.rejects(client.request(origin), { code: "HTTP_429", stopReason: "deadline" });
  assert.deepEqual(delays, []);
  const timed = fixture(async () => { throw new DOMException("timed out", "TimeoutError"); }, 3000);
  await assert.rejects(timed.client.request(origin), { code: "REQUEST_TIMEOUT", attempt: 2, stopReason: "deadline" });
  await assert.rejects(timed.client.pause(1500), { code: "REFRESH_TIMEOUT" });
});

test("a host cannot exhaust another provider's retry quota", async () => {
  const { client, events } = fixture(async (url) =>
    String(url).startsWith(origin) ? new Response(null, { status: 503 }) : new Response("ok"));
  for (let index = 0; index < 3; index++) {
    await assert.rejects(client.request(origin), { code: "HTTP_503", attempt: 5 });
  }
  await assert.rejects(client.request(origin), { code: "HTTP_503", attempt: 1, stopReason: "retries" });
  assert.equal(events.filter((event) => event.type === "retry").length, 12);
  assert.equal(await (await client.request("https://other.example.test/")).text(), "ok");
});

const locations = [
  { id: "2080023460", latitude: 52.3, longitude: 10.1 },
  { id: "2080469900", latitude: 53.1, longitude: 11.1 }
];

function weather(url) {
  const count = url.searchParams.get("latitude").split(",").length;
  const ensemble = url.searchParams.has("models");
  const dates = Array.from({ length: 11 }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`)
    .slice(ensemble ? 4 : 0, ensemble ? 4 + Number(url.searchParams.get("forecast_days")) : 11);
  const hours = dates.flatMap(date => Array.from({ length: 24 }, (_, i) => date + "T" + String(i).padStart(2, "0") + ":00"));
  const fields = (name) => Object.fromEntries(url.searchParams.get(name).split(",")
    .map((field) => [field, (name === "daily" ? dates : hours).map(() => field.startsWith("soil_") ? 0.3 : 1)]));
  const units = name => Object.fromEntries(url.searchParams.get(name).split(",").map(field =>
    [field, field.startsWith("soil_") ? "m³/m³" : field.startsWith("vapour") ? "kPa" : field.includes("temperature") ? "°C" : "mm"]));
  return Array.from({ length: count }, () => ({
    latitude: 52, longitude: 10, daily: { time: dates, ...fields("daily") },
    hourly: { time: hours, ...fields("hourly") }, hourly_units: units("hourly"), daily_units: units("daily")
  }));
}

test("a new ensemble day across Berlin midnight is a window error before field repair", async () => {
  const { client, events } = fixture(async url => {
    const rows = weather(url);
    if (url.searchParams.has("models")) {
      const shift = time => new Date(Date.parse(time + (time.length === 10 ? "T00:00" : "") + "Z") + 86400000)
        .toISOString().slice(0, time.length);
      for (const row of rows) {
        row.daily.time = row.daily.time.map(shift);
        row.hourly.time = row.hourly.time.map(shift);
      }
    }
    return Response.json(rows);
  });
  await assert.rejects(fetchWeatherBatch(locations, client, 1, 1), { code: "DATE_WINDOW", basinId: locations[0].id });
  assert.equal(events.filter(event => event.type === "request").length, 3);
  assert.equal(events.some(event => event.type === "repair"), false);
});

test("incomplete soil layers are not hidden by otherwise finite daily means", async () => {
  const { client, events } = fixture(async url => {
    const payload = weather(url);
    if (!url.searchParams.has("models")) payload[0].hourly.soil_moisture_9_to_27cm[97] = null;
    return Response.json(payload);
  });
  await assert.rejects(fetchWeatherBatch(locations, client, 2, 7), {
    code: "MISSING_FIELDS", date: "2026-12-05", basinId: locations[0].id,
    missingFields: ["soil_moisture_9_to_27cm"]
  });
  assert.equal(events.filter(event => event.type === "repair").length, 1);
});

test("broken hourly alignment and point ordering cannot silently reassign weather", async () => {
  for (const change of [point => { point.hourly.time[24] = point.hourly.time[23]; },
      point => { point.location_id = 4; }]) {
    const { client } = fixture(async url => {
      const payload = weather(url);
      if (!url.searchParams.has("models")) change(payload[0]);
      return Response.json(payload);
    });
    await assert.rejects(fetchWeatherBatch(locations, client, 5, 7),
      { code: "INCOMPLETE_BATCH", source: "forecast", attempt: 5, basinId: locations[0].id });
  }
});

test("wrong weather units stop at the offending field, without retrying", async () => {
  const { client } = fixture(async url => {
    const payload = weather(url);
    payload[0].hourly_units.precipitation = "inch";
    return Response.json(payload);
  });
  await assert.rejects(fetchWeatherBatch(locations, client, 1, 7), {
    code: "WEATHER_UNIT", field: "precipitation", basinId: locations[0].id, attempt: 1
  });
});

test("body read recovery and elapsed decode budget apply to JSON and binary responses", async () => {
  for (const reader of ["json", "arrayBuffer"]) {
    let attempts = 0;
    const { client } = fixture(async () => ++attempts === 1 ? { ok: true, [reader]: async () => {
      throw new TypeError("terminated", { cause: { code: "UND_ERR_SOCKET" } });
    } } : Response.json({ ok: true }));
    await client.request(origin, { decode: response => response[reader]() });
    assert.equal(attempts, 2);
  }
  let time = epoch;
  const client = createRefreshClient({ fetchImpl: async () => new Response("OK"), now: () => time, timeoutMs: 2000 });
  await assert.rejects(client.request(origin, { decode: async () => { time += 2100; } }), { code: "REFRESH_TIMEOUT" });
});

test("a missing forecast is repaired for its basin only and retains the other model responses", async () => {
  const { client, events } = fixture(async (url) => {
    const payload = weather(url);
    if (!url.searchParams.has("models") && payload.length > 1) payload[1].daily.temperature_2m_max[4] = null;
    if (payload.length === 1) {
      assert.equal(url.searchParams.get("latitude"), "53.10000");
      return Response.json(payload[0]);
    }
    return Response.json(payload);
  });
  const result = await fetchWeatherBatch(locations, client, 4, 7);
  assert.deepEqual(result.map((basin) => basin.days[2].tmaxC), [1, 1]);
  assert.deepEqual(events.filter((event) => event.type === "request").map((event) => event.source),
    ["forecast", "ensembleD2", "ensembleSeamless", "forecast"]);
  const repair = events.find((event) => event.type === "repair");
  assert.equal(repair.basinId, "2080469900");
  assert.equal(repair.batchNumber, 4);
  assert.deepEqual(repair.missingFields, ["tmaxC"]);
});

test("persistent gaps remain fatal after a targeted repair with source, day, field and basin", async () => {
  const { client } = fixture(async (url) => {
    const payload = weather(url);
    if (url.searchParams.has("models")) payload.at(-1).daily.precipitation_sum[0] = null;
    return Response.json(payload);
  });
  await assert.rejects(fetchWeatherBatch(locations, client, 3, 7), {
    code: "MISSING_FIELDS", source: "ensembleSeamless", batchNumber: 3, batchCount: 7,
    basinId: "2080469900", date: "2026-12-05", missingFields: ["ensembleDailyPrecipitationMeanMm"]
  });
});

test("a short vector retries just that model and incomplete D2 uses complete seamless values", async () => {
  let calls = 0;
  const { client, events } = fixture(async (url) => {
    const payload = weather(url);
    if (url.searchParams.get("forecast_days") === "2") {
      if (++calls === 1) return Response.json([payload[0]]);
      payload[0].hourly.temperature_2m_spread[0] = null;
    }
    return Response.json(payload);
  });
  const result = await fetchWeatherBatch(locations, client, 1, 7);
  assert.deepEqual(result.map((basin) => basin.days[2].ensembleMemberCount), [40, 20]);
  assert.deepEqual(events.filter((event) => event.type === "retry").map((event) => event.source), ["ensembleD2"]);
  assert.equal(events.filter((event) => event.type === "request").length, 4);
});

test("sparse hourly ensemble data use seamless when D2 drops below 75 percent", async () => {
  const { client } = fixture(async url => {
    const payload = weather(url);
    if (url.searchParams.get("forecast_days") === "2") {
      payload[0].hourly.precipitation_spread.fill(null, 0, 7);
      payload[1].hourly.precipitation_spread.fill(null, 0, 6);
    }
    return Response.json(payload);
  });
  const rows = await fetchWeatherBatch(locations, client, 1, 7);
  assert.deepEqual(rows.map(row => row.days[2].ensembleMemberCount), [40, 20]);
  assert.equal(rows[1].days[2].ensembleCompleteness, 75);
});

test("incomplete observations for 2080023460 abort before any forecast requests", async () => {
  const validAt = new Date().toISOString();
  const mapOf = (items, values) => new Map(items.map(({ id }) => [id, values(id)]));
  for (const [source, field, code] of [
    ["ufz", "ufzTopsoilSmi", "NO_VALID_GRID_CELL"],
    ["radolan", "radolanPrecipitation24hMm", "NO_VALID_GRID_CELL"],
    ["dwdTemperature", "dwdLatestTemperatureC", "MISSING_FIELDS"]
  ]) {
    const { client, events } = fixture(async () => new Response(`callback({"time":"${validAt}","warnings":{}})`));
    const value = (id, name) => id === "2080023460" && name === source ? null : 0;
    await assert.rejects(buildLiveDataset({
      client, onDiagnostic: client.onDiagnostic,
      loadGrids: async (items) => ({
        ufz: { status: "available", validAt, basins: mapOf(items, (id) => ({ ufzTopsoilSmi: value(id, "ufz") })) },
        dwdSoil: { status: "available", validAt, basins: new Map() },
        radolan: { status: "available", periodEnd: validAt,
          basins: mapOf(items, (id) => ({ radolanPrecipitation24hMm: value(id, "radolan") })) }
      }),
      loadStations: async (items) => ({ status: "available", observedAt: validAt,
        basins: mapOf(items, (id) => ({ dwdLatestTemperatureC: value(id, "dwdTemperature") })) })
    }), { code, source, basinId: "2080023460", missingFields: [field] });
    assert.equal(events.find((event) => event.type === "context")[field], null);
    assert.deepEqual(events.filter((event) => event.type === "request").map((event) => event.source), ["warnings"]);
  }
});

test("a broken grid body is retried and tagged with the failing UFZ component", async () => {
  const { client, events } = fixture(async (url) => {
    if (url !== GRID_SOURCE_URLS.ufzTopsoil) return new Response(null, { status: 404 });
    return { ok: true, arrayBuffer: async () => {
      throw new TypeError("terminated", { cause: { code: "UND_ERR_SOCKET" } });
    } };
  });
  await assert.rejects(buildLiveDataset({
    client, loadGrids: async (items, get) => get(GRID_SOURCE_URLS.ufzTopsoil),
    loadStations: async () => ({ status: "available", observedAt: new Date().toISOString() })
  }), { source: "ufz", component: "ufzTopsoil", code: "UND_ERR_SOCKET", attempt: 5 });
  assert.equal(events.filter((event) => event.type === "retry").length, 4);
});

test("station blanks are missing, while a genuine zero stays valid", () => {
  const rows = [
    "station;time;dry_bulb_temperature_at_2_meter_above_ground;maximum_of_temperature_for_previous_day",
    "units", "headers", "11.12.26;12:00;  ;", "11.12.26;11:00;;  "
  ];
  assert.throws(() => parsePoiObservation(rows.join("\n")), /no current temperature/);
  const station = parsePoiObservation([...rows, "11.12.26;10:00;-2,8;0"].join("\n"));
  assert.equal(station.observedAt, "2026-12-11T10:00:00.000Z");
  assert.equal(station.latestTemperatureC, -2.8);
  assert.equal(station.currentDay.maximumSoFarC, -2.8);
  assert.equal(station.previousDay.maximumC, 0);
});

test("a full offline refresh preserves 614 basins, nine dates and per-model quota accounting", async () => {
  const validAt = new Date().toISOString();
  const { client, events } = fixture(async (url) => {
    if (new URL(url).hostname === "www.dwd.de") return new Response(null, { status: 404 });
    return Response.json(weather(url));
  });
  const grid = (items, values) => ({
    status: "available", validAt, basins: new Map(items.map(({ id }) => [id, values]))
  });
  const dataset = await buildLiveDataset({
    client, onDiagnostic: client.onDiagnostic,
    loadGrids: async (items) => ({
      ufz: {
        ...grid(items, { ufzTopsoilSmi: 0.1, ufzTotalSmi: 0.2, ufzPlantAvailableWaterPct: 60 }),
        componentDates: { topsoil: validAt, total: validAt, plantAvailable: validAt }
      },
      dwdSoil: grid(items, { dwdNfkDominantPct: 55, dwdNfkGrassPct: 50, dwdNfkMaizePct: 30, dwdNfkWinterWheatPct: 60 }),
      radolan: { ...grid(items, { radolanPrecipitation24hMm: 0 }), periodEnd: validAt }
    }),
    loadStations: async (items) => ({
      ...grid(items, { dwdLatestTemperatureC: 0, dwdStationDistanceKm: 1 }), observedAt: validAt
    })
  });
  assert.equal(dataset.warnings.status, "unavailable");
  assert.equal(dataset.basins.length, 614);
  assert.equal(dataset.forecast.dates.length, 9);
  for (const basin of dataset.basins) {
    assert.deepEqual(basin.days.map((day) => day.ensembleMemberCount), [null, null, 20, 20, 40, 40, 40, 40, 40]);
  }
  for (const source of ["forecast", "ensembleD2", "ensembleSeamless"]) {
    const calls = events.filter((event) => event.type === "request" && event.source === source);
    assert.equal(calls.reduce((sum, call) => sum + call.locationCount, 0), 614);
    assert.equal(calls.at(-1).batchNumber, calls[0].batchCount);
  }
});
