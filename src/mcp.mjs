// The MCP server: Claude and other AI apps manage events, pages and the team for an admin, with the permissions of that person (src/admins.mjs).
// Changes go through the checks of the admin form and into admin_audit with "mcp." in front. There is no tool for registrations, forms,
// images or deleting, on purpose, also not for full admins.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { can } from "./admins.mjs";
import { isOver } from "./community.mjs";
import { audienceOf, audiences } from "./brochure.mjs";
import { allEvents, checkEvent, eventById, saveEvent } from "./events.mjs";
import { allGroups, groupById, readGroup, saveGroup } from "./groups.mjs";
import { json, readBytes, securityHeaders } from "./http.mjs";
import { allLocations, locationById, readLocation, saveLocation } from "./locations.mjs";
import { challenge, connectedAdmin } from "./mcp-auth.mjs";
import { allPages, pageById, pagePath, pagesOn, readPage, savePage } from "./pages.mjs";
import { allMembers, memberById, parts, readMember, saveMember } from "./team.mjs";

const source = "mcp.";
const maxBody = 512 * 1024;
const instructions = `Events, pages and team of the website of the democratic middle school initiative in Herzliya.
Everything on the site is in Hebrew, so write event text in Hebrew unless you are asked for something else.
Do not use the word "ליבה". Write "מקצועות היסוד" instead.
A new event is a draft that visitors cannot see. Publish an event, take it off the site or open its registration only when the person asks for it.
Pages are about the elementary school and the community. A change to a published event, page or person is on the site at once, so show the new text to the person first.
Dates and times are local to Israel. Registrations, forms, images and deleting are only in the admin pages of the site.
The tools you see are the ones that this person may use. For anything else they can ask the owner of the site for permission.`;

const id = z.int().positive();
const place = {
  google_address: z.string().describe("The name or address as Google Maps knows it, for navigation. Empty for none."),
  map_url: z.string().describe("A Google Maps link that starts with https, such as https://maps.app.goo.gl/… Empty for none."),
};
const eventInput = {
  title: z.string().describe("Up to 120 characters"),
  event_date: z.string().describe("YYYY-MM-DD"),
  event_time: z.string().describe("HH:MM, 24 hours. Empty when the time is not known yet."),
  location: z.string().describe("The place as visitors read it, up to 200 characters. When it changes, also send google_address and map_url, or navigation stays at the old place."),
  ...place,
  zoom_url: z.string().describe("The Zoom link of an online event, public on its page in place of the address and the map. Empty for none."),
  place_id: id.describe("A saved place from list_places. Fills in location, google_address and map_url."),
  details: z.string().describe("Plain text with line breaks, up to 2000 characters"),
  questions: z.array(z.strictObject({ question: z.string(), answer: z.string() }))
    .describe("Optional questions and answers on the page of the event, up to 20. Replaces the whole list. An empty list removes the section."),
  audience: z.enum(Object.keys(audiences)).describe("Who the event is for: elementary is kindergarten to sixth grade, middle is seventh grade and above. Sets the colour of its PDF brochure. Always send it for a new event."),
  capacity: z.int().nullable().describe("The number of places, or null for no limit"),
  whatsapp_group_id: id.nullable().describe("The WhatsApp group that the page of the event leads to, from list_whatsapp_groups. Null for the main group of the site."),
};
const optional = shape => Object.fromEntries(Object.entries(shape).map(([name, field]) => [name, field.optional()]));

// Fields are named one by one, so that nothing about registrations can slip out with a new column.
const shortEvent = event => ({
  id: event.id, title: event.title, event_date: event.event_date, event_time: event.event_time, location: event.location,
  published: Boolean(event.published), registration_open: Boolean(event.registration_open), page: event.url,
});
const fullEvent = event => ({
  ...shortEvent(event), google_address: event.google_address, map_url: event.map_url, zoom_url: event.zoom_url ?? "", details: event.details,
  audience: audienceOf(event), capacity: event.capacity, questions: event.questions,
  whatsapp_group_id: event.whatsapp_group_id ?? null,
});
const answer = data => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const refuse = text => ({ content: [{ type: "text", text }], isError: true });

// The arguments as the form of the admin page would send them, so that the same function checks both.
function asForm(values) {
  const form = new URLSearchParams();
  for (const [name, value] of Object.entries(values)) {
    if (name === "questions") {
      for (const pair of value) {
        form.append("question", pair.question);
        form.append("answer", pair.answer);
      }
    } else if (value !== null && value !== undefined && value !== false) {
      form.set(name, value === true ? "1" : String(value));
    }
  }
  return form;
}

async function storeEvent(env, user, current, { place_id, ...changes }, recap) {
  let chosen = {};
  if (place_id) {
    const saved = await locationById(env, place_id);
    if (!saved) return refuse("There is no saved place with this id");
    chosen = { location: saved.name, google_address: saved.google_address, map_url: saved.map_url };
  }
  const { values, error } = await checkEvent(env, asForm({ ...current, ...chosen, ...changes }), recap);
  if (error) return refuse(error);
  return answer(fullEvent(await eventById(env, await saveEvent(env, user, values, current.id, source))));
}

async function storePlace(env, user, current, changes) {
  const { values, error } = readLocation(asForm({ ...current, ...changes }));
  if (error) return refuse(error);
  return answer(await locationById(env, await saveLocation(env, user, values, current.id, source)));
}

async function storeGroup(env, user, current, changes) {
  const { values, error } = readGroup(asForm({ ...current, ...changes }));
  if (error) return refuse(error);
  return answer(await groupById(env, await saveGroup(env, user, values, current.id, source)));
}

const shortPage = page => ({ id: page.id, title: page.title, menu: page.menu, published: Boolean(page.published), page: pagePath(page.slug) });
const fullPage = page => ({ ...shortPage(page), intro: page.intro,
  sections: page.sections.map(({ title, kind, text, images }, at) => ({ number: at + 1, title, kind, text, images: images.length })) });
const imageLines = images => images.map(image => image.url + " | " + image.alt).join("\n");

// Only text changes. The photos, the order and the address stay as they are.
async function storePage(env, user, page, { sections = [], ...changes }) {
  if (sections.some(({ number }) => number > page.sections.length)) return refuse("There is no section with this number. Read the page again.");
  const form = asForm({ title: page.title, menu: page.menu, intro: page.intro, published: Boolean(page.published), ...changes });
  form.set("images", imageLines(page.images));
  page.sections.forEach((section, at) => {
    const next = { ...section, ...sections.find(({ number }) => number === at + 1) };
    form.append("section_title", next.title);
    form.append("section_kind", section.kind);
    form.append("section_text", next.text);
    form.append("section_images", imageLines(section.images));
  });
  const { values, error } = readPage(form, page.slug);
  if (error) return refuse(error);
  return answer(fullPage(await pageById(env, await savePage(env, user, values, page, source))));
}

const person = ({ id, name, role, about, part, published, images }) => ({ id, name, role, about, part, published: Boolean(published), has_photo: images.length > 0 });
async function storePerson(env, user, current, changes) {
  const { name = "", role = "", about = "", part = "", published } = current;
  const form = asForm({ name, role, about, part, published: Boolean(published), ...changes });
  form.set("images", imageLines(current.images ?? []));
  const { values, error } = readMember(form);
  if (error) return refuse(error);
  return answer(person(await memberById(env, await saveMember(env, user, values, current.id ? current : undefined, source))));
}

// The server is built for every request, from the permissions of that moment. A tool that the person may not use is not there at all.
function buildServer(env, user) {
  const server = new McpServer({ name: "democratic-school-events", title: "Democratic school events", version: "1.1.0" },
    { capabilities: { tools: { listChanged: false } }, instructions });
  const register = area => (name, title, description, input, annotations, run) => can(user, area, annotations.readOnlyHint ? "view" : "edit") && server.registerTool(name, {
    title, description, inputSchema: z.strictObject(input), annotations: { openWorldHint: false, ...annotations },
    _meta: { securitySchemes: [{ type: "oauth2", scopes: ["events"] }] }, // ChatGPT reads this
  }, async values => {
    try {
      return await run(values);
    } catch (error) {
      console.error(`MCP tool ${name} failed:`, error.message);
      return refuse("The site could not do this right now. Read the current state before you try again.");
    }
  });
  let tool = register("events");
  const reads = { readOnlyHint: true };
  const adds = { readOnlyHint: false, destructiveHint: false, idempotentHint: false };
  const changes = { readOnlyHint: false, destructiveHint: true, idempotentHint: true };

  tool("list_events", "List events", "Events on the site and drafts, by date. Past events only when asked for.",
    { include_past: z.boolean().optional() }, reads,
    async ({ include_past }) => answer((await allEvents(env)).filter(event => include_past || !isOver(event)).map(shortEvent)));

  tool("get_event", "Read an event", "Everything about one event, including its details and questions.", { id }, reads, async values => {
    const event = await eventById(env, values.id);
    return event ? answer(fullEvent(event)) : refuse("There is no event with this id");
  });

  const { title, event_date, ...rest } = eventInput;
  tool("create_event", "Create an event", "Saves a new event as a draft, with registration closed. Needs a location, a place_id or a zoom_url. Publish it with update_event.",
    { title, event_date, ...optional(rest) }, adds, values => storeEvent(env, user, {}, values));

  tool("update_event", "Update an event", "Changes only the fields that are sent. Changes to a published event are on the site at once.", {
    id, ...optional(eventInput),
    published: z.boolean().optional().describe("true puts the event on the site, false makes it a draft"),
    registration_open: z.boolean().optional().describe("true shows the registration form on the page of a published event"),
  }, changes, async ({ id, ...values }) => {
    const event = await eventById(env, id);
    if (!event) return refuse("There is no event with this id");
    const { id: _, page, ...current } = fullEvent(event);
    return storeEvent(env, user, { ...current, audience: event.audience, id }, values, event.recap);
  });

  tool("list_places", "List saved places", "Places that events can use.", {}, reads, async () => answer(await allLocations(env)));

  const name = z.string().describe("The place as visitors read it, up to 200 characters");
  tool("create_place", "Save a place", "Saves a place for events to use.", { name, ...optional(place) }, adds, values => storePlace(env, user, {}, values));

  tool("update_place", "Update a saved place", "Changes only the fields that are sent. Events that already use the place keep their own copy.",
    { id, ...optional({ name, ...place }) }, changes, async ({ id, ...values }) => {
      const current = await locationById(env, id);
      return current ? storePlace(env, user, current, values) : refuse("There is no saved place with this id");
    });

  tool("list_whatsapp_groups", "List WhatsApp groups", "Groups that events can lead to.", {}, reads,
    async () => answer(await allGroups(env)));

  const group = { name: z.string().describe("Up to 80 characters. Shown only in the admin."), url: z.string().describe("The invite link, such as https://chat.whatsapp.com/…") };
  tool("create_whatsapp_group", "Save a WhatsApp group", "Saves the invite link of an existing WhatsApp group for events to use.", group, adds, values => storeGroup(env, user, {}, values));

  tool("update_whatsapp_group", "Update a WhatsApp group", "Changes only the fields that are sent. A new link is at once on the pages of all events that use the group.",
    { id, ...optional(group) }, changes, async ({ id, ...values }) => {
      const current = await groupById(env, id);
      return current ? storeGroup(env, user, current, values) : refuse("There is no WhatsApp group with this id");
    });

  if (pagesOn(env)) {
    tool = register("pages");
    tool("list_pages", "List pages", "The pages of the elementary school and the community, with drafts.", {}, reads, async () => answer((await allPages(env)).map(shortPage)));

    tool("get_page", "Read a page", "The whole text of one page, by sections. Lines such as \"- item\", \"title | text\" and \"[text](address)\" have a meaning, so keep their form.",
      { id }, reads, async values => {
        const page = await pageById(env, values.id);
        return page ? answer(fullPage(page)) : refuse("There is no page with this id");
      });

    tool("update_page", "Update a page", "Changes only the fields that are sent. Adding, removing or moving sections, and photos, are only in the admin pages of the site.", {
      id, ...optional({
        title: z.string().describe("Up to 120 characters"),
        menu: z.string().describe("The name in the menu, up to 40 characters"),
        intro: z.string().describe("The opening below the title, up to 500 characters. Also shown in search and when the page is shared."),
        sections: z.array(z.strictObject({ number: id, title: z.string().min(1).optional(), text: z.string().min(1).optional() })).describe("Only the sections to change, by their number in get_page"),
        published: z.boolean().describe("true puts the page on the site, false makes it a draft"),
      }),
    }, changes, async ({ id, ...values }) => {
      const page = await pageById(env, id);
      return page ? storePage(env, user, page, values) : refuse("There is no page with this id");
    });
  }

  tool = register("team");
  const profile = {
    name: z.string().describe("Up to 80 characters"),
    role: z.string().describe("Up to 120 characters"),
    about: z.string().describe("Plain text, up to 600 characters"),
    part: z.enum(Object.keys(parts)).describe("Where the person shows: middle is the middle school, elementary is the elementary school"),
  };
  tool("list_team", "List the team", "The people of the team page, with drafts, in the order of the site.", {}, reads, async () => answer((await allMembers(env)).map(person)));

  const { name: personName, part, ...restOfProfile } = profile;
  tool("create_team_member", "Add a person to the team", "Saves a person as a draft. Publish with update_team_member. A photo is added only in the admin pages of the site.",
    { name: personName, part, ...optional(restOfProfile) }, adds, values => storePerson(env, user, {}, values));

  tool("update_team_member", "Update a person of the team", "Changes only the fields that are sent.",
    { id, ...optional(profile), published: z.boolean().optional().describe("true puts the person on the site, false makes it a draft") }, changes, async ({ id, ...values }) => {
      const current = await memberById(env, id);
      return current ? storePerson(env, user, current, values) : refuse("There is nobody in the team with this id");
    });
  return server;
}

export async function handleMcp(request, url, env) {
  // Apps call from their own servers or from a computer. A page of another site has no reason to call this.
  const from = request.headers.get("Origin");
  if (/^https?:/.test(from ?? "") && ![url.origin, "https://claude.ai", "https://chatgpt.com"].includes(from)) return json({ error: "This origin may not call the MCP server" }, 403);
  let user;
  try {
    user = await connectedAdmin(request, env);
  } catch (error) {
    console.error("MCP sign-in could not be checked:", error.message);
    return json({ error: "temporarily_unavailable" }, 503);
  }
  if (!user) return challenge(url.origin);
  let checked = request;
  if (request.method === "POST") {
    const body = await readBytes(request, maxBody);
    if (!body) return json({ error: "The request is empty or too long" }, 413);
    checked = new Request(request.url, { method: "POST", headers: request.headers, body });
  }
  const response = await createMcpHandler(() => buildServer(env, user)).fetch(checked);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries({ ...securityHeaders, "cache-control": "no-store" })) headers.set(name, value);
  return new Response(response.body, { status: response.status, headers });
}
