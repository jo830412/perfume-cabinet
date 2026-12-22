import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ELEMENTS = ["溫度", "體感溫度", "相對濕度", "3小時降雨機率", "天氣現象"];

export function forecastLocations(response, expectedTowns) {
  const locations = response?.records?.Locations?.flatMap(group => group.Location ?? []) ?? [];
  const byName = new Map(locations.map(location => [location.LocationName, location]));
  return expectedTowns.map(name => {
    const location = byName.get(name);
    if (!location) throw new Error(`Forecast is missing township: ${name}`);
    const weatherElements = ELEMENTS.map(elementName => {
      const element = location.WeatherElement?.find(item => item.ElementName === elementName);
      if (!Array.isArray(element?.Time) || !element.Time.length) {
        throw new Error(`Forecast is missing ${elementName} for ${name}`);
      }
      const time = element.Time.map(point => {
        const value = Object.values(point.ElementValue?.[0] ?? {})[0];
        const result = {
          ElementValue: [{ [elementName === "天氣現象" ? "Weather" : "Value"]: value ?? null }]
        };
        for (const field of ["DataTime", "StartTime", "EndTime"]) {
          if (typeof point[field] === "string") result[field] = point[field];
        }
        return result;
      });
      return { ElementName: elementName, Time: time };
    });
    return { LocationName: name, WeatherElement: weatherElements };
  });
}

export async function fetchForecast(dataset, expectedTowns, key, fetchData = fetch) {
  if (!/^F-D0047-[0-9]{3}$/.test(dataset)) throw new Error("Unexpected CWA dataset");
  const url = new URL(`https://opendata.cwa.gov.tw/api/v1/rest/datastore/${dataset}`);
  url.searchParams.set("ElementName", ELEMENTS.join(","));
  let response;
  let data;
  try {
    response = await fetchData(url, {
      headers: { Authorization: key },
      redirect: "error",
      signal: AbortSignal.timeout(25000)
    });
    if (response.ok) data = await response.json();
  } catch {
    throw new Error(`Unable to retrieve ${dataset}`);
  }
  if (!response.ok) throw new Error(`CWA returned HTTP ${response.status} for ${dataset}`);
  if (data?.success === false || data?.success === "false") {
    throw new Error(`CWA rejected ${dataset}`);
  }
  const snapshot = {
    dataset,
    generatedAt: new Date().toISOString(),
    locations: forecastLocations(data, expectedTowns)
  };
  const json = JSON.stringify(snapshot);
  if (json.includes(key)) throw new Error(`Unexpected credential in ${dataset} forecast`);
  return json;
}

async function main() {
  const key = process.env.CWA_API_KEY?.trim();
  if (!key) throw new Error("Repository secret CWA_API_KEY is missing");
  const output = process.argv[2];
  if (!output) throw new Error("Output directory is required");
  const towns = JSON.parse(await fs.readFile(new URL("../towns.json", import.meta.url), "utf8"));
  await fs.mkdir(output, { recursive: true });
  for (const [county, dataset] of Object.entries(towns.ds)) {
    const names = towns.towns.filter(town => town[0] === county).map(town => town[1]);
    const forecast = await fetchForecast(dataset, names, key);
    await fs.writeFile(path.join(output, `${dataset}.json`), forecast + "\n");
    console.log(`Updated ${dataset} (${names.length} townships)`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch(error => {
    // Only display our own messages. Network errors can include request details.
    console.error(error.message);
    process.exitCode = 1;
  });
}
