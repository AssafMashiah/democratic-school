// Saved places for the event form, managed at /admin/locations.
import { audit } from "./admins.mjs";
import { text } from "./http.mjs";

export async function allLocations(env) {
  const { results } = await env.DB.prepare("SELECT id, name, google_address, map_url FROM locations ORDER BY name, id").bind().all();
  return results;
}

export const locationById = (env, id) =>
  env.DB.prepare("SELECT id, name, google_address, map_url FROM locations WHERE id = ?").bind(id).first();

// The links that Google Maps gives under "Share" and in the address bar. Visitors follow this link from the site,
// so nothing else is accepted.
export function isMapUrl(value) {
  if (!URL.canParse(value)) return false;
  const { protocol, hostname, pathname, username, password, port } = new URL(value);
  if (protocol !== "https:" || username || password || port) return false;
  if (hostname === "maps.app.goo.gl") return pathname.length > 1;
  if (hostname === "goo.gl") return pathname.startsWith("/maps/");
  if (/^maps\.google\.(com|co\.il)$/.test(hostname)) return true;
  return /^(www\.)?google\.(com|co\.il)$/.test(hostname) && /^\/maps(\/|$)/.test(pathname);
}

// The Google fields are the same for an event and for a saved place.
export function readGoogle(data) {
  const values = { google_address: text(data.get("google_address")), map_url: text(data.get("map_url")) };
  let error;
  if (values.google_address.length > 200) error = "המיקום בגוגל ארוך מ־200 תווים.";
  else if (values.map_url && (values.map_url.length > 1000 || !isMapUrl(values.map_url))) {
    error = "הקישור צריך להיות קישור של Google Maps שמתחיל ב־https, למשל https://maps.app.goo.gl/…";
  }
  return { values, error };
}

export function readLocation(data) {
  const google = readGoogle(data);
  const values = { name: text(data.get("name")), ...google.values };
  return { values, error: !values.name || values.name.length > 200 ? "יש למלא שם עד 200 תווים." : google.error };
}

// Creates a place, or updates the one with this id. Returns its id.
export async function saveLocation(env, user, values, id, source = "") {
  const fields = [values.name, values.google_address, values.map_url];
  const [saved] = await env.DB.batch(id ? [
    env.DB.prepare("UPDATE locations SET name = ?, google_address = ?, map_url = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?").bind(...fields, id),
    audit(env, user, source + "location.update", id),
  ] : [
    env.DB.prepare("INSERT INTO locations (name, google_address, map_url) VALUES (?, ?, ?)").bind(...fields),
    audit(env, user, source + "location.create"),
  ]);
  return id ?? saved.meta.last_row_id;
}
