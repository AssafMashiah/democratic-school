import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, readFile, rm, writeFile, readdir } from "node:fs/promises";

const header = await readFile(new URL("../public/header.html", import.meta.url), "utf8");
const footer = await readFile(new URL("../public/footer.html", import.meta.url), "utf8");
const routes = { "/event-template": "event.html", "/not-found": "not-found.html", "/school-template": "school.html", "/school-pages.css": "school-pages.css", "/admin.js": "admin.js", "/admin.css": "admin.css", "/slides": "slides.html", "/slides.js": "slides.js", "/events/2026-12-27": "families.html", "/menu.js": "menu.js", "/parents": "parents.html", "/faculty": "faculty.html", "/calendar": "calendar.html",  "/analytics.js": "analytics.js", "/google-tag.js": "google-tag.js", "/": "index.html", "/pedagogy": "pedagogy.html", "/pedagogy.js": "pedagogy.js", "/interest": "interest.html", "/school-style-v14.css": "style.css", "/school-style-v15.css": "style.css", "/interest-form-v3.js": "form.js", "/interest-form-v4.js": "form.js", "/thanks": "thanks.html", "/thanks-v2.js": "thanks.js", "/llms.txt": "llms.txt", "/learning-motion.js": "learning-motion.js", "/form-growth.js": "form-growth.js", "/vendor/gsap-3.15.1.min.js": "vendor/gsap-3.15.1.min.js" };
const assets = Object.fromEntries(await Promise.all(Object.entries(routes).map(async ([route, file]) =>
  [route, await readFile(new URL("../public/" + file, import.meta.url), "utf8")],
)));
for (const [route, source] of Object.entries(assets)) {
  if (!source.includes("<!--navigation-->")) continue;
  const active = part => part.replace('<a href="' + route + '"', '<a aria-current="page" href="' + route + '"');
  assets[route] = source.replace("<!--navigation-->", active(header)).replace("<!--footer-->", active(footer));
}
// Pages link to scripts and styles with a hash of their content. The Worker lets browsers keep those for a year.
const versions = Object.fromEntries(Object.entries(assets).filter(([route]) => /\.(css|js)$/.test(route))
  .map(([route, source]) => [route, createHash("sha256").update(source).digest("hex").slice(0, 10)]));
// An image in static/images/ with a "sizes" attribute also offers its smaller copies, such as lab-480.webp.
const images = await readdir(new URL("../static/images/", import.meta.url));
function withSmallerCopies(tag, name, width) {
  const copies = images.map(file => file.match(/^(.+)-(\d+)\.webp$/)).filter(match => match?.[1] === name)
    .map(match => +match[2]).sort((x, y) => x - y).map(size => `/images/${name}-${size}.webp ${size}w`);
  return tag.replace(" sizes=", ` srcset="${[...copies, `/images/${name}.webp ${width}w`].join(", ")}" sizes=`);
}
for (const [route, source] of Object.entries(assets)) {
  if (!source.startsWith("<!doctype html>")) continue;
  assets[route] = source
    .replace(/(href|src)="(\/[^"?]+\.(?:css|js))"/g, (link, name, file) => versions[file] ? `${name}="${file}?v=${versions[file]}"` : link)
    .replace(/<img[^>]* src="\/images\/([\w-]+)\.webp" width="(\d+)"[^>]* sizes=[^>]*>/g, withSmallerCopies);
}
// The brochure of an event (src/brochure.mjs) holds its fonts and images inside, so that printing it loads nothing.
const brochureFile = async (name, type) => `data:${type};base64,` + (await readFile(new URL("../brochure/" + name, import.meta.url))).toString("base64");
const face = async (script, range = "") => `@font-face{font-family:Rubik;font-weight:300 900;src:url(${await brochureFile(`rubik-${script}-wght-normal.woff2`, "font/woff2")})${range}}\n`;
const brochure = {
  style: await face("latin") + await face("hebrew", ";unicode-range:U+0307-0308,U+0590-05FF,U+200C-2010,U+20AA,U+25CC,U+FB1D-FB4F") +
    await readFile(new URL("../brochure/brochure.css", import.meta.url), "utf8"),
  logo: await brochureFile("logo.webp", "image/webp"),
  picture: await brochureFile("parents.jpg", "image/jpeg"),
};
// A changed design prints every brochure again.
brochure.version = createHash("sha256").update(JSON.stringify(brochure)).digest("hex").slice(0, 10);
await writeFile(new URL("./brochure-assets.mjs", import.meta.url), "export default " + JSON.stringify(brochure) + ";\n");
// Build the local Slidev app and include only its browser assets.
for (const [entry, base] of [["slides.md", "/deck/"], ["meeting.md", "/deck/meeting/"]]) {
  execFileSync("../node_modules/.bin/slidev", ["build", entry, "--base", base], {
    cwd: new URL("../deck/", import.meta.url), stdio: "inherit",
  });
  const output = new URL("../deck/dist/", import.meta.url);
  for (const name of await readdir(output, { recursive: true })) {
    if (name !== "index.html" && !/\.(css|js|webp)$/.test(name)) continue;
    if (entry === "meeting.md" && name.endsWith(".webp")) continue; // Served from static/deck/meeting/.
    const content = await readFile(new URL(name, output));
    assets[name === "index.html" ? base : base + name] =
      content.toString(name.endsWith(".webp") ? "base64" : "utf8");
  }
}
// The dev Worker serves static/ together with static-dev/, the files that must not reach production yet.
const devFiles = new URL("../dist/static-dev/", import.meta.url);
await rm(devFiles, { recursive: true, force: true });
for (const folder of ["../static/", "../static-dev/"]) await cp(new URL(folder, import.meta.url), devFiles, { recursive: true });
await writeFile(new URL("./assets.mjs", import.meta.url), "export const versions = " + JSON.stringify(versions) + ";\nexport default " + JSON.stringify(assets) + ";\n");
