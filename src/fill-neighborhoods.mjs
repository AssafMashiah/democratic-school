// Fills the street list of src/neighborhoods.mjs, once, from a geocoding service. Run it on a computer:
//
//   node src/fill-neighborhoods.mjs                      # OpenStreetMap's free geocoder, one street a second
//   GOOGLE_MAPS_KEY=... node src/fill-neighborhoods.mjs  # Google's geocoder, usually better for Israeli neighborhoods
//
// Only street names of Herzliya go to the service: never a house number or anything from a form.
// The streets come from the government list that the interest form already uses (data.gov.il).
// It rewrites the `streets` list and keeps streets that were filled by hand. Read the change before you commit it:
// a street that crosses several neighborhoods gets the one the service picks for the street as a whole.
import { readFileSync, writeFileSync } from "node:fs";
import { placeKey } from "./neighborhoods.mjs";

const city = "הרצליה";
const file = new URL("./neighborhoods.mjs", import.meta.url);
const key = process.env.GOOGLE_MAPS_KEY;
const agent = "hertzel.co.il neighborhood list (https://hertzel.co.il)";
const pause = ms => new Promise(done => setTimeout(done, ms));

async function herzliyaStreets() {
  const url = new URL("https://data.gov.il/api/3/action/datastore_search");
  url.search = new URLSearchParams({
    resource_id: "9ad3862c-8391-4b2f-84a4-2d4c68625f4b",
    filters: JSON.stringify({ "שם_ישוב": city }), fields: "שם_רחוב", limit: "5000",
  });
  const data = await (await fetch(url, { headers: { "user-agent": agent } })).json();
  if (!data.success) throw new Error("The street list could not be read from data.gov.il");
  return [...new Set(data.result.records.map(row => String(row["שם_רחוב"]).trim()).filter(Boolean))]
    .filter(street => street !== city).sort((a, b) => a.localeCompare(b, "he"));
}

async function fromGoogle(street) {
  const url = new URL("https://maps.googleapis.com/maps/api/geocode/json");
  url.search = new URLSearchParams({ address: `${street}, ${city}, ישראל`, language: "iw", region: "il", key });
  const data = await (await fetch(url)).json();
  if (data.status === "REQUEST_DENIED") throw new Error("Google refused the key: " + data.error_message);
  const parts = data.results?.[0]?.address_components || [];
  if (!parts.some(part => part.types.includes("locality") && placeKey(part.long_name) === placeKey(city))) return "";
  return parts.find(part => part.types.includes("neighborhood"))?.long_name ||
    parts.find(part => part.types.includes("sublocality"))?.long_name || "";
}

async function fromOpenStreetMap(street) {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.search = new URLSearchParams({ street, city, country: "ישראל", format: "jsonv2", addressdetails: "1", "accept-language": "he", limit: "1" });
  const [place] = await (await fetch(url, { headers: { "user-agent": agent } })).json();
  await pause(1100); // The service allows one request a second.
  const address = place?.address || {};
  return address.neighbourhood || address.suburb || address.quarter || "";
}

const source = readFileSync(file, "utf8");
const start = source.indexOf("const streets = {");
const end = source.indexOf("\n};", start);
if (start < 0 || end < 0) throw new Error("The streets list was not found in src/neighborhoods.mjs");
const { streets: kept } = await import(file.href + "?kept").then(module => ({ streets: module.filledStreets }));

const found = { ...kept };
const missing = [];
const streets = await herzliyaStreets();
console.log(`${streets.length} streets of ${city}, asking ${key ? "Google" : "OpenStreetMap"}…`);
for (const street of streets) {
  if (Object.hasOwn(found, street)) continue;
  const hood = await (key ? fromGoogle : fromOpenStreetMap)(street).catch(error => {
    if (/refused the key/.test(error.message)) throw error;
    return "";
  });
  if (hood && placeKey(hood) !== placeKey(city)) found[street] = hood;
  else missing.push(street);
}

const lines = Object.entries(found).sort(([a], [b]) => a.localeCompare(b, "he"))
  .map(([street, hood]) => `  ${JSON.stringify(street)}: ${JSON.stringify(hood)},`);
writeFileSync(file, source.slice(0, start) + "const streets = {\n" + lines.join("\n") + source.slice(end));
const count = new Map();
for (const hood of Object.values(found)) if (typeof hood === "string") count.set(hood, (count.get(hood) || 0) + 1);
console.log(`Filled ${Object.keys(found).length} streets in ${count.size} neighborhoods. ${missing.length} without a neighborhood:`);
console.log(missing.join(", "));
for (const [hood, n] of [...count].sort((a, b) => b[1] - a[1])) console.log(`  ${hood}: ${n}`);
