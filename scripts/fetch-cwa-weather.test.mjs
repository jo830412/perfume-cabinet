import test from "node:test";
import assert from "node:assert/strict";
import { fetchForecast } from "./fetch-cwa-weather.mjs";

const key = ["weather", "example"].join("_");
const fields = ["溫度", "體感溫度", "相對濕度", "3小時降雨機率", "天氣現象"];

function fixture(value = "晴") {
  return {
    success: "true",
    records: {
      Locations: [{
        Location: [{
          LocationName: "淡水區",
          CityCode: "public",
          WeatherElement: fields.map(ElementName => ({
            ElementName,
            Time: [{
              DataTime: "2026-12-22T20:00:00+08:00",
              ElementValue: [ElementName === "天氣現象" ? { Weather: value } : { Temperature: "24" }]
            }]
          }))
        }]
      }]
    }
  };
}

test("publishes only weather data and transmits the authorization in the header", async () => {
  const output = await fetchForecast("F-D0047-069", ["淡水區"], key, async (url, options) => {
    assert.equal(url.hostname, "opendata.cwa.gov.tw");
    assert.equal(url.searchParams.has("Authorization"), false);
    assert.equal(options.headers.Authorization, key);
    assert.equal(options.redirect, "error");
    return {ok:true, json:async () => fixture()};
  });
  const snapshot = JSON.parse(output);
  assert.equal(snapshot.dataset, "F-D0047-069");
  assert.equal(snapshot.locations.length, 1);
  assert.equal(snapshot.locations[0].WeatherElement.length, 5);
  assert.equal(snapshot.locations[0].WeatherElement[4].Time[0].ElementValue[0].Weather, "晴");
  assert.equal(output.includes(key), false);
  assert.equal(output.includes("CityCode"), false);
});

test("refuses incomplete forecasts", async () => {
  await assert.rejects(fetchForecast("F-D0047-069", ["淡水區", "板橋區"], key,
    async () => ({ok:true, json:async () => fixture()})), /missing township/);
});

test("fails safely on authorization errors or a credential in upstream data", async () => {
  await assert.rejects(fetchForecast("F-D0047-069", ["淡水區"], key,
    async () => ({ok:false, status:401})), /HTTP 401/);
  await assert.rejects(fetchForecast("F-D0047-069", ["淡水區"], key,
    async () => ({ok:true, json:async () => fixture(key)})), /Unexpected credential/);
});
