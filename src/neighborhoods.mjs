// The neighborhood of a Herzliya address, for the interest report. It is worked out when the report is read,
// so forms from before this list get a neighborhood too, and a correction here reaches every form.
// Nothing about the family leaves the Worker: the list is here, and no address is sent to another service.
//
// `streets` maps a street name to its neighborhood. A street that crosses several neighborhoods maps to
// ranges of house numbers instead: [[from, to, "neighborhood"], ...], checked in order.
//   "סוקולוב": "מרכז",
//   "בן גוריון": [[1, 40, "מרכז"], [41, 120, "נווה ישראל"]],
// `node src/fill-neighborhoods.mjs` fills it from a geocoding service. A correction by hand stays when it runs again.
const streets = {
};

// src/fill-neighborhoods.mjs reads it, to keep streets that were filled by hand.
export const filledStreets = streets;

// Names as people type them: without quotes, geresh, niqqud, a "רחוב" in front or extra spaces.
export const placeKey = value => String(value ?? "").normalize("NFKC")
  .replace(/[\u0591-\u05c7"'`׳״’.,()-]/gu, " ").replace(/^\s*(?:רחוב|רח|שדרות|שד)\s+/u, "").replace(/\s+/gu, " ").trim();

const list = new Map(Object.entries(streets).map(([street, hood]) => [placeKey(street), hood]));
const herzliya = new Set(["הרצליה", "הרצליה פיתוח", "הרצליה ב", "הרצליה הצעירה"].map(placeKey));
export const unknownNeighborhood = "לא ידוע";

// "" outside Herzliya, the neighborhood when the list has the street, and "לא ידוע" when it does not.
export function neighborhoodOf(city, street, house) {
  if (!herzliya.has(placeKey(city))) return "";
  const hood = list.get(placeKey(street));
  if (typeof hood === "string") return hood;
  const number = Number.parseInt(String(house ?? "").match(/[0-9]+/)?.[0], 10);
  return (Array.isArray(hood) && Number.isFinite(number) && hood.find(([from, to]) => number >= from && number <= to)?.[2]) || unknownNeighborhood;
}
