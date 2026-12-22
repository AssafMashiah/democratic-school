import { execFileSync } from "node:child_process";
import { readFile, writeFile, readdir } from "node:fs/promises";

const header = await readFile(new URL("../public/header.html", import.meta.url), "utf8");
const routes = { "/event-template": "event.html", "/admin.js": "admin.js", "/admin.css": "admin.css", "/slides": "slides.html", "/slides.js": "slides.js", "/events/2026-12-27": "families.html", "/menu.js": "menu.js", "/parents": "parents.html", "/faculty": "faculty.html", "/calendar": "calendar.html",  "/analytics.js": "analytics.js", "/google-tag.js": "google-tag.js", "/": "index.html", "/pedagogy": "pedagogy.html", "/pedagogy.js": "pedagogy.js", "/interest": "interest.html", "/school-style-v14.css": "style.css", "/school-style-v15.css": "style.css", "/interest-form-v3.js": "form.js", "/interest-form-v4.js": "form.js", "/thanks": "thanks.html", "/thanks-v2.js": "thanks.js", "/llms.txt": "llms.txt", "/learning-motion.js": "learning-motion.js", "/form-growth.js": "form-growth.js", "/vendor/gsap-3.15.1.min.js": "vendor/gsap-3.15.1.min.js" };
const assets = Object.fromEntries(await Promise.all(Object.entries(routes).map(async ([route, file]) =>
  [route, await readFile(new URL("../public/" + file, import.meta.url), "utf8")],
)));
for (const [route, source] of Object.entries(assets)) {
  if (!source.includes("<!--navigation-->")) continue;
  const active = header.replace('<a href="' + route + '"', '<a aria-current="page" href="' + route + '"');
  assets[route] = source.replace("<!--navigation-->", active);
}
for (const file of ["presentation.webp", "sapling.webp", "families.webp", "lab.webp", "mentor.webp", "neighbors.webp", "meadow.webp", "school-garden.webp", "school-round-table.webp", "school-logo.webp", "learning-icons.webp", "og-school.jpg"]) {
  const image = await readFile(new URL("../public/" + file + ".b64", import.meta.url), "utf8");
  assets["/" + file] = image.trim();
}
// Build the local Slidev app and include only its browser assets.
execFileSync("../node_modules/.bin/slidev", ["build", "--base", "/deck/"], {
  cwd: new URL("../deck/", import.meta.url), stdio: "inherit",
});
const output = new URL("../deck/dist/", import.meta.url);
for (const name of await readdir(output, { recursive: true })) {
  if (name !== "index.html" && !/\.(css|js|webp)$/.test(name)) continue;
  const content = await readFile(new URL(name, output));
  assets[name === "index.html" ? "/deck/" : "/deck/" + name] =
    content.toString(name.endsWith(".webp") ? "base64" : "utf8");
}
await writeFile(new URL("./assets.mjs", import.meta.url), "export default " + JSON.stringify(assets) + ";\n");
