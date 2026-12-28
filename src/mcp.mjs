// The MCP server: Claude and other AI apps manage events and saved places for an admin. Changes go through the checks of the admin form
// and into admin_audit with "mcp." in front. There is no tool for registrations, forms, images or deleting, on purpose.
import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { isOver } from "./community.mjs";
import { audienceOf, audiences } from "./brochure.mjs";
import { allEvents, checkEvent, eventById, saveEvent } from "./events.mjs";
import { allGroups } from "./groups.mjs";
import { json, readBytes, securityHeaders } from "./http.mjs";
import { allLocations, locationById, readLocation, saveLocation } from "./locations.mjs";
import { challenge, connectedAdmin } from "./mcp-auth.mjs";

const source = "mcp.";
const maxBody = 512 * 1024;
const instructions = `Events and saved places of the website of the democratic middle school initiative in Herzliya.
Everything on the site is in Hebrew, so write event text in Hebrew unless you are asked for something else.
Do not use the word "ליבה". Write "מקצועות היסוד" instead.
A new event is a draft that visitors cannot see. Publish an event, take it off the site or open its registration only when the person asks for it.
Dates and times are local to Israel. Registrations, forms, images and deleting are only in the admin pages of the site.`;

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
  ...shortEvent(event), google_address: event.google_address, map_url: event.map_url, details: event.details,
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

function buildServer(env, user) {
  const server = new McpServer({ name: "democratic-school-events", title: "Democratic school events", version: "1.0.0" },
    { capabilities: { tools: { listChanged: false } }, instructions });
  const tool = (name, title, description, input, annotations, run) => server.registerTool(name, {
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
  tool("create_event", "Create an event", "Saves a new event as a draft, with registration closed. Needs a location or a place_id. Publish it with update_event.",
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

  tool("list_whatsapp_groups", "List WhatsApp groups", "Groups that events can lead to. Groups are added and changed only in the admin pages of the site.", {}, reads,
    async () => answer(await allGroups(env)));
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
