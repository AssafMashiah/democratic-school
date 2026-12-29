// The plain text of an event as HTML: web addresses become links, and lines that start with an hour become a schedule.
// The text is escaped here, piece by piece, so nothing in it can add markup.

// With https:// or www., or a bare name with a common ending. The part after the name may hold any letters, also Hebrew.
const address = /(?<![\p{L}\p{N}@._/-])(?:[\w.+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+|(?:https?:\/\/|www\.)[^\s<>"]+|(?:[a-z0-9-]+\.)+(?:com|org|net|info|app|google|io|me|il)(?![\p{L}\p{N}-])(?:[/?#][^\s<>"]*)?)/giu;

// What to call a link that stands alone in its line. Other links show their address.
const named = [
  [/^calendar\.(?:app\.)?google(?:\.com)?$/, "פתיחה ביומן Google"],
  [/^(?:maps\.app\.goo\.gl|maps\.google\.com)$/, "ניווט במפות Google"],
  [/^(?:chat\.whatsapp\.com|wa\.me)$/, "פתיחה בוואטסאפ"],
  [/^(?:[\w-]+\.)?zoom\.us$/, "כניסה ל־Zoom"],
];

// A dot, a comma or a quote after an address belongs to the sentence, and so does a bracket that was opened before it.
function trim(found) {
  let end = found.replace(/[.,;:!?'"׳״…*]+$/u, "");
  while (/[)\]]$/.test(end) && !/[([]/.test(end)) end = end.slice(0, -1).replace(/[.,;:!?'"׳״…*]+$/u, "");
  return end;
}

function target(found) {
  if (/^[^/]+@/.test(found)) return { href: "mailto:" + found };
  try {
    const url = new URL("https://" + found.replace(/^https?:\/\//i, "")); // The site links to https only.
    return url.hostname.includes(".") && !url.username ? { href: url.href, host: url.hostname } : null;
  } catch {
    return null;
  }
}

export function withLinks(value, escape) {
  let html = "";
  let from = 0;
  for (const match of value.matchAll(address)) {
    const found = trim(match[0]);
    const link = target(found);
    if (!link) continue;
    html += escape(value.slice(from, match.index)) +
      `<a href="${escape(link.href)}"><bdi dir="ltr">${escape(found.replace(/^https?:\/\//i, "").replace(/\/$/, ""))}</bdi></a>`;
    from = match.index + found.length;
  }
  return html + escape(value.slice(from));
}

// A line that starts with an hour, as its hour and what happens then.
export function scheduleLine(line) {
  const [, hour, what] = line.match(/^(\d{1,2}:\d{2})\s*[·•:–—-]\s*(\S.*)$/u) || [];
  return hour ? { hour, what } : null;
}

// The first line of an event's text goes under its title, unless it is long, a link alone or part of the schedule.
export function splitIntro(value = "") {
  const [first, ...rest] = value.trim().split("\n").map(line => line.trim());
  const plain = first && first.length <= 200 && withoutLinks(first).trim() && !/^\d{1,2}:\d{2}/.test(first);
  return plain ? { intro: first, rest: rest.join("\n").trim() } : { intro: "", rest: value };
}

function lonely(line, escape) {
  const link = /^https?:\/\/\S+$/i.test(line) && target(line);
  const name = link && named.find(([host]) => host.test(link.host))?.[1];
  return name ? `<p><a class="secondary" href="${escape(link.href)}">${name} ↗</a></p>` : "";
}

export function richText(value, escape) {
  const blocks = [];
  for (const line of value.split("\n").map(line => line.trim())) {
    const last = blocks.at(-1);
    const { hour, what } = scheduleLine(line) || {};
    const button = lonely(line, escape);
    if (!line) blocks.push({});
    else if (button) blocks.push({ html: button });
    else if (hour) {
      const row = `<li><time>${hour}</time><span>${withLinks(what, escape)}</span></li>`;
      last?.rows ? last.rows.push(row) : blocks.push({ rows: [row] });
    } else last?.lines ? last.lines.push(withLinks(line, escape)) : blocks.push({ lines: [withLinks(line, escape)] });
  }
  return blocks.map(({ html, rows, lines }) =>
    html ?? (rows ? `<ol class="schedule">${rows.join("")}</ol>` : lines ? `<p>${lines.join("<br>")}</p>` : "")).join("");
}

// For the short text of a shared link, where an address only takes the place of words.
export const withoutLinks = value => value.replace(address, found => found.slice(trim(found).length));
