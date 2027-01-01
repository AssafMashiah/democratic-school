# AGENTS.md

Guidance for AI agents and contributors working on this repository: the website for the Herzliya democratic middle school initiative, served at https://hertzel.co.il by the Cloudflare Worker `school-landing`.

The site collects **real family data** (parent names, national IDs, addresses, phone numbers, emails) in Cloudflare D1. Protecting that data comes before any feature, deadline or refactor.

## Stack

- One Cloudflare Worker, plain ES modules, no framework. Entry point: `src/worker.mjs`.
- `public/` holds pages, CSS and client JS. `node src/build.mjs` bundles them into `src/assets.mjs`, which is generated and git-ignored. It adds `?v=<hash>` to the scripts and styles that pages link to, and browsers keep those for a year.
- `static/` holds images, icons and downloads. Cloudflare serves them without the Worker. Browsers keep `static/images/` for a year, so **a changed image needs a new file name**. For an `<img>` with a `sizes` attribute the build adds the smaller copies it finds (`lab-480.webp` next to `lab.webp`). `static/school-logo.webp` stays at that address because the sign-in emails use it.
- Every public page needs a title, a description and the `og:` tags. `src/community.test.mjs` checks this.
- `public/header.html` and `public/footer.html` replace `<!--navigation-->` and `<!--footer-->` in every page. A new public page needs a link in both. `/teachers` is the exception: the menu is full, so its link is in the footer.
- `/slides` lists the presentations, one card each. A deck is a Slidev file in `deck/`, built by `src/build.mjs` and served under `/deck/`. `public/slides.js` opens it in a popup on a computer; on a phone the card's link opens it on a new page. A new deck needs a card in `public/slides.html`, with small copies (480×270) of its first four slides in `static/images/`.
- The owner does not want the word "ליבה" in the content. Write "מקצועות היסוד" instead.
- D1 database bound as `DB`. The schema lives in `migrations/` (numbered SQL files).
- Rate limiting is bound as `PUBLIC_RATE`.
- Node 24 in CI (Node ≥ 22.13 locally, for `node:sqlite`). The Worker ships two pinned packages, `@modelcontextprotocol/server` and `zod`, for the MCP server only. Everything else is a dev dependency. Ask the owner before adding another.

## Commands

```sh
npm ci                 # install the pinned wrangler
npm test               # build + community, security, admin, MCP, member, permission, link, calendar, page and brochure tests + migration safety check
npm run preview        # http://127.0.0.1:8788 (never stores submissions)
```

Cloudflare installs production with npm 10. After a change to the packages, run `npx npm@10.9.9 install --package-lock-only` so that the lock file fits npm 10 as well as 11.

Run `npm test` before every commit. CI runs the same checks plus `npm audit` and a wrangler dry run for both environments.

## Environments and automatic deployment

| | Production | Dev |
|---|---|---|
| Branch | `main` | `dev` |
| Worker | `school-landing` | `school-landing-dev` |
| URL | https://hertzel.co.il (also www and school.buildingis.art) | `https://school-landing-dev.<account-subdomain>.workers.dev` |
| D1 | `school-landing-interest` (EU jurisdiction, **real data**) | `school-landing-interest-dev` (test data only) |
| Deployed by | Cloudflare Workers Builds, on every push/merge to `main` | `.github/workflows/deploy-dev.yml`, on every push/merge to `dev` |
| Migrations | **Applied manually by the owner** (see below) | Applied automatically by the deploy workflow |
| Config | top level of `wrangler.jsonc` | `env.dev` in `wrangler.jsonc` |

Flow for a change:

1. Branch from `main`. Use `claude/<topic>` for agent work.
2. Open a PR into `dev`. CI must pass. Merging deploys the dev Worker; check it there.
3. Open a PR from `dev` (or the feature branch) into `main`. CI must pass and the owner (Assaf) reviews. Merging deploys production automatically.

Rules for agents:

- Never push directly to `main`. Production changes go through a reviewed PR. Pushing to `dev` is fine when the user asks for it.
- Never run `wrangler deploy` against production by hand. `main` is the only path to production.
- Never run any write (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `wrangler d1 execute` with a file, `wrangler d1 migrations apply`) against the production database `school-landing-interest`. Read-only schema queries (`sqlite_master`, `PRAGMA`) are fine. Do not read family rows unless the user explicitly asks, and never copy them into issues, PRs, logs, commits, fixtures or chat.
- Keep `env.dev` and the top-level config in step. Wrangler does not inherit `vars`, `d1_databases`, `r2_buckets` or `ratelimits` into environments.
- The dev Worker must never be bound to the production database ID `482939a2-7127-43b2-a879-2403434d7485`.

## Database changes: do not break data

Production D1 was migrated by hand. It has **no `d1_migrations` tracking table**, so `wrangler d1 migrations apply` against production would try to re-run 0001–0004 and fail. Never run it there.

When a change needs a schema change:

1. Add a new file `migrations/000N_short_name.sql`, numbered after the last one. **Never edit, rename or delete a migration that is already on `main`.** It is already applied in production.
2. Make it **additive and backward compatible**: `CREATE TABLE`, `CREATE INDEX`, or `ALTER TABLE … ADD COLUMN` with a nullable or defaulted column. The currently deployed code must keep working on the new schema, and the new code must tolerate the old one until the migration has run (expand, then contract in a later release).
3. No `DROP`, `DELETE`, `UPDATE`, `TRUNCATE`, `REPLACE` or `RENAME`. `src/check-migrations.mjs` fails CI on these. A truly necessary exception needs `-- allow-destructive: <reason>` in the file, a backup, and the owner's explicit approval.
4. `npm test` applies every migration to an in-memory database with canary rows and fails if any existing row changes.
5. Merging to `dev` applies the migration to the dev database automatically.
6. **Before** the PR into `main` is merged, the owner applies it to production and records a restore point:

   ```sh
   npx wrangler d1 time-travel info school-landing-interest          # note the bookmark (restore point)
   npx wrangler d1 execute school-landing-interest --remote --file migrations/000N_short_name.sql
   ```

   Then merge. If anything goes wrong: `npx wrangler d1 time-travel restore school-landing-interest --bookmark=<bookmark>` (Time Travel keeps 7 days on the Free plan and 30 days on Paid). An extra copy is `npx wrangler d1 export school-landing-interest --remote --output backup.sql`. Keep exports off GitHub: they contain personal data.

Optional, owner only: to let wrangler track production migrations from now on, record 0001–0004 as applied once. After that, `wrangler d1 migrations apply school-landing-interest --remote` only runs new files:

```sql
CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP NOT NULL);
INSERT OR IGNORE INTO d1_migrations (name) VALUES ('0001_interest.sql'), ('0002_parent_id.sql'), ('0003_unique_parent_id.sql'), ('0004_community.sql');
```

## Security requirements

- Secrets (`ACCEPT_SUBMISSIONS`, `ADMIN_USERS`, `AUTH_ADMIN_TOKEN`, `DATA_CONTROLLER`, `SCHOOL_CONTACT`, `SITE_ORIGIN`) live only in Cloudflare (`wrangler secret put`, per environment). `keep_vars: true` keeps dashboard values across deploys. Never commit `.dev.vars`, `.env` or tokens.
- Submissions are accepted only when the request `Origin` matches a configured site origin, the content type is form-encoded, the body is ≤ 8 KB, the honeypot is empty, the rate limit allows it, and all production switches are set. Keep every one of these checks. `src/security.test.mjs` covers them.
- Always use D1 prepared statements with `.bind()`. Never build SQL from strings.
- HTML-escape every dynamic value (`escapeHtml`). Community links must be `https://` or site-relative.
- Keep the CSP strict: no `unsafe-inline` or `unsafe-eval`, no new third-party origins without the owner's approval. Scripts are self-hosted (`public/vendor/`).
- There is no public read or export endpoint, and there must not be one. Any admin or reporting feature must sit behind the admin sign-in (see below).
- PostHog in the browser: only `public/analytics.js`, which sends anonymous events to the PostHog project of buildingis.art, marked `site: democratic-school`: page views, clicks towards the interest form, a presentation or a recap, the number of an opened question (never its text), and arrival at `/thanks` after a saved form. A random visit id lives in the browser tab only. Never load it on the interest form or the admin, never send form data or any query parameter except the `utm_source` label of a shared link (letters, digits, `-` and `_` only), and do not add the PostHog library, whose autocapture and session recording could read the forms. It sends from the production hostnames only.
- Form counts (`src/measure.mjs`): the Worker itself sends `form_opened` and `form_completed` to the same PostHog project for `/interest`, `/community`, `/teachers` and `/events/*`, so no script is needed beside a form. Only the page's path, the site's name and the `utm_source` label go out, with a new random id each time. Never add form data, the visitor's address or browser, or an id that links counts. Production hostnames only, and not for visitors who send Do Not Track or Global Privacy Control.
- Google Analytics (`src/google-tag.mjs`, `public/google-tag.js`) runs only when `GOOGLE_TAG_ID` is set, and only on the listed pages, which have no form. Never add it to `/interest`, `/community`, `/teachers`, `/faculty`, `/school/*`, `/events/*` or `/admin`: Google's script can read form fields. Those pages must keep a CSP without Google hosts. Advertising features stay off, and only `utm_*` parameters are sent.
- Cloudflare Web Analytics: Cloudflare adds its script to every page by itself, and the CSP decides where it runs. It is allowed only on the pages of `src/google-tag.mjs`, which have no form. Every other page must keep blocking `static.cloudflareinsights.com`, so visits to the forms are not in Cloudflare's weekly report.
- GitHub Actions are pinned to commit SHAs, use `permissions: contents: read` by default and `persist-credentials: false`. Never interpolate untrusted input (PR titles, branch names) into `run:` scripts.
- Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm and Actions against `main`. They go through CI and the owner's review like any other change.
- Report vulnerabilities privately. See `SECURITY.md`.

## Admin pages and event registration

`/admin` manages events and their registrations (`src/admin.mjs`). `src/events.mjs` shows events on the site and takes registrations.

- **Sign-in** uses the owner's auth service, chosen by the owner in place of Cloudflare Access: project `democratic_school` on `auth.buildingis.art` for production and `democratic_school_dev` on `auth-dev.buildingis.art` for dev. `AUTH_URL` and `AUTH_PROJECT_ID` are in `wrangler.jsonc`.
- **Anyone can create an account at the service, so an account is not access.** Two kinds get in: owners, whose account ids are in the `ADMIN_USERS` secret (comma-separated, per environment), and members, whose ids are in the table `admin_members`. Match by id and never by email address. With an empty secret and an empty table nobody gets in.
- **Members** (`/admin/members`, `src/members.mjs`): owners invite people, choose what each may do and take access away. Owners and the managers they chose open this page, and an owner cannot be changed on it.
  - The Worker calls the admin API of the auth service (`/api/admin/projects/<project>/users`) with the secret `AUTH_ADMIN_TOKEN`. Never send that token, or an answer of that API as it is, to the browser.
  - An invitation gives access only to an account that it created. Anyone can register an address of somebody else, so an account that was there before gets access only after the owner ticks that they checked with the person. Keep it so.
  - The Worker sets a random password that nobody sees, and the service sends its password email. Taking access away also deletes the person's rows in `mcp_connections`. The account itself stays at the service.
- **Permissions** (`src/admins.mjs`, decided by the owner on 2026-12-30): `admin_members.permissions` holds JSON with a level (`none`, `view` or `edit`) for `events` (also places, groups and links), `pages` and `team`, and three switches: `ai` (may connect AI apps), `full` (a full admin) and `people` (a manager of people, with full access).
  - Only an owner turns `people` on or off. A manager cannot change another manager or their own row, so nobody makes themselves an owner or locks one out.
  - Only full admins and owners see family data: reports, CSV files and the registrations of an event. It is never a level that is given by itself.
  - An empty column means a member from before `0015_member_permissions.sql`, with full access. A value that cannot be read gives nothing.
  - `answerAdmin` in `src/admin.mjs` checks every request once, before anything is read or changed: GET needs `view`, and POST and the forms for something new need `edit`. A new address needs its area in `areaOf` there, or it answers 404. Hiding a button is never the check.
  - `src/permissions.test.mjs` tries every address and MCP tool at every level. Add new ones to it.
  - Code from before this change ignores the column and gives every member full access, so do not roll back past it while limited members exist.
- The Worker asks the service who the token belongs to on every request. Passwords go from the browser to the service and never through the Worker.
- Every POST under `/admin` checks the `Origin`. Every change and every CSV export writes a row to `admin_audit`. Deleting needs a ticked confirmation.
- **Look:** the admin follows the admin of the auth service (repo `AssafMashiah/auth`), in Hebrew. `public/admin.css` holds its design tokens and is separate from the site's `style.css`; `src/admin-ui.mjs` holds the building blocks (header, card, badge, icon). Use the tokens, and no other colours.
- **Event form:** keep it short. Fields that few events need stay out of sight until they matter: the fields of a place or group that is not saved yet, the questions, the recap and the number of places. `public/admin.js` hides them, so without scripts everything shows.
- **Places:** `/admin/locations` (`src/locations.mjs`) keeps places to choose from in the event form. An event copies the place, its Google location and its Google Maps link. Only Google Maps links are accepted, because the site sends visitors there.
- **Zoom:** an event can have a Zoom link, kept as `zoom_url` in `events.faq`. Its page, the calendar and the brochure then show the link in place of the address and the map (`placeName` in `src/community.mjs`), so it is public. Only `https` links of Zoom are accepted, because the site sends visitors there.
- **WhatsApp groups:** `/admin/groups` (`src/groups.mjs`) keeps groups to choose from in the event form, where a new one can be added too. An event points to its group (`events.whatsapp_group_id`), so a changed invite link reaches all its events, and a group in use cannot be deleted. An event without one leads to the main group, `whatsapp` in `src/community.mjs`, as does the rest of the site. Only `https://chat.whatsapp.com/` invites are accepted, because the site sends visitors there.
- **Event addresses** (`addressOf` in `src/events.mjs`) hold the date: `/events/2027-01-08`. The first event saved for a day has the short address, and another one on that day adds its number: `/events/2027-01-08-3`. `/events/<number>` and `/events/<date>-<number>` always lead to that event, because they are shared and printed. A date without an event leads to `/calendar`, so the link of an event that moved still helps.
- **Calendar** (`src/calendar.mjs`): `/calendar` shows the published events as a list, with the month beside it on wide screens, or, with `?view=month&month=2027-01`, as a month. `/calendar.ics` is the same list for calendar apps. People follow that address from their own calendars, so never change it or the `UID` of an event. When the events cannot be read it answers 503, because an app deletes what is missing from the file. Only published events and their public fields go in, never a registration or a seat count.
- **Event images** (`src/event-images.mjs`): each event can have a background and a logo, stored in the private R2 bucket bound as `IMAGES`, with a row in D1 (`event_images`). The Worker serves them from `/event-images/` at an address with a hash of the content, through Cloudflare's cache (on the custom domains only: `workers.dev` has no cache). The admin page shrinks a photo in the browser, which also removes its location data. The server accepts only JPEG and PNG, by their bytes, up to 600 KB. Never accept SVG: it can carry scripts.
- **Event consent text:** the event form names הנהגת ההורים and the address `support@buildingis.art`, both written in `src/events.mjs`. The other forms use the `DATA_CONTROLLER` and `SCHOOL_CONTACT` secrets. Raise `noticeVersion` there when the text changes: it is saved with each registration.
- **Event questions** (`events.faq`) are an optional JSON list of `question` and `answer`. The section shows only when it has entries.
- **Recaps:** an event can have a recap (title, text, presentation links and questions), kept in the same `events.faq` field as `{ version: 1, questions, recap }`. From the day after the event its link opens the recap, and `/calendar` and the homepage link to it. An event without a recap keeps its link on the details. `src/families-recap.mjs` holds the recap of the 27 December meeting until an admin saves one for it. A recap has no form, so `form_opened` does not count it.
- Text of an event goes through `src/rich-text.mjs`, which escapes it, turns addresses into links (`https` only) and lines that start with an hour into a schedule. Never put event text into a page another way.
- The title, description and `og:` tags of every event page come from the event, including the fixed page `public/families.html`. Do not write event facts into the templates.
- **Links and QR codes** (`/admin/links`, `src/links.mjs`): a link with a label and its QR code for every form and every event, with or without registration. An event's own admin page shows its code too, with the label `qr`. A link is only the page's address with `?utm_source=<label>`, and nothing is stored. Codes are printed and shown on slides, so never change these addresses or the rule for labels. When a page has to move, its earlier address goes in `movedPages` in `src/worker.mjs`, as `/parents` does, which keeps the label. A new form needs a line in `forms()` in `src/links.mjs`, and its path in `formPage` in `src/measure.mjs` and in the `countOpened` call in `src/worker.mjs`. `src/qr.mjs` draws the codes without a package.
- **Brochures** (`src/brochure.mjs`): every published event that is not over has a PDF of two pages in the 4:5 shape of the owner's design at its address with `/brochure.pdf` after it, and a small icon at the top left of its page leads there. It is made from the event's public fields, so there is nothing to upload. `events.faq` holds the choice "למי המפגש?" as `audience`: `elementary` (kindergarten to sixth grade) is green, and `middle` (seventh grade and above) is blue with the line on the approval of משרד החינוך. An event saved without a choice gets a guess from its title. The page of the event has the same look and colours (`data-audience` in `public/style.css`). The design and default photo are in `brochure/`, and the fonts are in `static/fonts/` because the page uses them too. The build puts a copy of all of them in the Worker. This repository is public, so photos of children go in as an event's own image and not in here. The photo shows real people: never alter them.
  - Cloudflare's Browser Run (binding `BROWSER`) prints a brochure on the first request, and the file stays in the `IMAGES` bucket under `brochures/` until the event or the design changes. The Workers Free plan allows one print every 10 seconds and 10 minutes a day, so keep the rate limit and the saved file.
  - Never put a registration, a seat count or anything else that is not on the public page into a brochure.
- `event_registrations` holds personal data. Treat it like `interest`: no public read, no copies in issues, logs or fixtures.
- **Teachers** (`src/teachers.mjs`): the form for teachers who want to join. `/teachers` has it alone, to share as one link. `/faculty` has it below the team, where its heading and the chosen part of the school follow the team switch. Of `/faculty` only completed forms are counted (`src/measure.mjs`). `teacher_applications` holds personal data; treat it like `interest`. The consent text names הנהגת ההורים and `support@buildingis.art`, written in `src/teachers.mjs`. Raise `noticeVersion` in `src/teachers.mjs` when it changes. The form needs `0012_teacher_applications.sql`: without it nothing is saved, and the report stays hidden.
- **Schools** (`/admin/schools`, `src/schools.mjs`): the list that the interest form offers for "מוסד חינוכי נוכחי", edited by hand (area `events`). "אחר" shows a text box for a school that is not listed (`public/form.js`). The form saves the name, so renaming or removing a school changes no form that was sent. Needs `0017_schools.sql`; without it the question is a text box.
- **Interest answers and neighborhoods:** the interest form asks for the current school (`current_school`) and the familiarity with democratic education (`familiarity`, one of `familiarities` in `src/worker.mjs`), at the municipality's request. Both need `0016_interest_school.sql`; until it has run, forms are saved without them and the reports show them empty. The report works out the neighborhood of a Herzliya address when it is read (`src/neighborhoods.mjs`), from a list of streets kept in that file, so no address goes to another service. A street the list does not have shows as "לא ידוע". `node src/fill-neighborhoods.mjs` fills the list once from a geocoding service (OpenStreetMap, or Google with `GOOGLE_MAPS_KEY`), sending street names only, and keeps corrections made by hand. Run it on a computer and read the change before committing.
- **Reports** (`/admin/reports`, `src/reports.mjs`): one report with a CSV download for each form: `interest`, `interest_updates`, `parent_group`, `teacher_applications`, and the registration for each event (`/admin/reports/events/<number>`). An event joins the list by itself once its registration opens. A new kind of form needs an entry in `reports` there. Keep these reports read-only and national IDs masked, in the downloads too.

The admin has no sign-up form, on the owner's request. The service itself still accepts registrations for the project, so `accessOf` in `src/admins.mjs` stays the real lock.

To set up `/admin/members`, the owner makes a token for one project and saves it. It ends after a year at most, and the page says when the service refuses it:

```sh
authctl tokens create --name school-admin --project democratic_school_dev --days 365 --env dev
npx wrangler secret put AUTH_ADMIN_TOKEN --env dev

authctl tokens create --name school-admin --project democratic_school --days 365 --env production
npx wrangler secret put AUTH_ADMIN_TOKEN --env=""
```

The page also needs `0014_admin_members.sql` and `0015_member_permissions.sql`. Without them it says what is missing and the owners still get in. Without a working token nobody can be invited, but permissions can still be changed.

To add an owner, put all owner ids in the `ADMIN_USERS` secret, which replaces the earlier value (`npx wrangler secret put ADMIN_USERS`, with the same `--env`).

## Pages of the elementary school

The pages of the earlier site, www.democratic-herzliya.com, are under `/school` and are edited at `/admin/pages` (`src/pages.mjs`, `src/pages-admin.mjs`).

- They show where `SCHOOL_PAGES` is `"on"`, in both environments since the owner asked for it on 2026-12-28. Without it there is no menu item, footer row, address, admin section or database query, so removing the line from the top-level `vars` hides them again.
- `0011_pages.sql` only fills in the first text. After that each database holds its own: an edit at `/admin/pages` on dev does not reach production.
- **The חטיבה comes first.** Its menu order stays as it is. These pages add one item after it, a second row in the footer (both through `pageLinks`) and a small menu of their own. The owner is moving the items of that small menu to the main menu one at a time (decided 2026-12-29), and it goes away at the end. The team, the community and החינוך הדמוקרטי have moved. An item that moves leaves the small menu and the footer row (`schoolLinks`), and its earlier address goes in `movedPages`.
- Text is plain, with a few marks that `src/pages.mjs` turns into HTML: `- פריט`, `כותרת | תוכן` (a row, or a card, a question or a date, by the display of its section) and `[טקסט](כתובת)`. Everything is escaped, and links go to `https`, a page of this site or an email address only.
- **Team** (`/faculty`, `src/team.mjs`, `src/team-admin.mjs`): one page for the חטיבה and the יסודי. The people are in `team_members` and are edited at `/admin/team`, each with a part: `middle`, `elementary` or `both`. The switch is a filter on the same page: `/faculty#middle` (blue, also without a hash) and `/faculty#pre` (green). `public/team.js` sets it, and `public/style.css` hides elements whose `data-part` is the other part. The colours are those of the brochures, with a darker green so that white text on it is readable. The side of the יסודי shows only while the pages under `/school` do. `/school/team` leads to `/faculty#pre`, and the row `team` in `pages` is no longer used.
- **Community** (`/community`, `public/community.html`): the text is the page `community` in `/admin/pages`, and the form for the parents' group is below it, at `#join`. `/parents` and `/school/community` lead there.
- **Democratic education** (`/pedagogy#democratic-education`): the text is the page `democratic-education` in `/admin/pages`. It is the last part of `public/pedagogy.html`, after the part about the חטיבה, and its questions join "עוד שאלות" there (`educationPart` in `src/pages.mjs`). `/school/democratic-education` leads there.
- Uploaded photos are in the `IMAGES` bucket under `pages/`, served from `/page-images/`. A photo that no page and nobody of the team shows any more is deleted.
- `/<page>.html` leads to `/school/<page>`, for the day the earlier domain points here.

## Guides and search in the admin

`src/help.mjs` holds the menu, the common actions, the guides (`/admin/help`) and the search (`/admin/search`). ⌘K or Ctrl+K opens the search over any page (`public/admin.js`). A new section, action or guide is a line there with its area, so that people find only what is open to them. The search never holds anything about families. The guides are for people who are not technical: short steps, with the exact words of the buttons, so change them together with a button.

## MCP server

`/mcp` lets Claude and other AI apps list, create and update events, saved places, WhatsApp groups and people of the team for an admin, and change the text of pages (`src/mcp.mjs`). `src/mcp-auth.mjs` holds its sign-in, and `/admin/connections` lists the connections and ends them: people see their own, and owners see all. The logos of the apps are `static/images/app-*.svg`, from LobeHub's icons (MIT).

- **The permissions of the person.** An app gets only the tools that its person may use, read again on every call. A new tool belongs to an area through `register`. Turning off `ai` deletes the person's connections.
- **No family data, also for owners.** The tools never return registrations, forms or seat counts, and there is no tool for images or for deleting. Name every returned field; never spread a database row. Do not add such a tool without the owner's explicit approval.
- A new event is a draft with registration closed, and a new person of the team is a draft. Publishing is a separate call. `update_page` changes text only, and keeps the photos, the order and the address.
- Changes go through `checkEvent`/`saveEvent` and `readLocation`/`saveLocation`, `readGroup`/`saveGroup`, `readPage`/`savePage` and `readMember`/`saveMember`, the same as the admin form, and are logged in `admin_audit` with `mcp.` in front.
- **Sign-in** is OAuth 2.1 with PKCE. An admin approves on `/admin/connect`, behind the admin sign-in. Only the apps in `src/mcp-apps.mjs` may connect, and only to their own redirect addresses. An app is named by its address, never by the name it sends. `/oauth/register` stores nothing: it answers with the id of the known app or refuses. The Worker must not fetch a client id that a visitor sends. Before adding an app, check its documentation for the exact redirect address, and never accept an address on a host that strangers can use.
- **Skill** (`static/downloads/hertzel-site/SKILL.md`): teaches an AI app to connect to the site and to work with it. `/admin/connections` offers it with a message to send to the app, and `/admin/members` with a message for a new person. It is public, so nothing private goes in it. Update it together with the tools, and make the zip again: `cd static/downloads && zip -0 -X hertzel-site.zip hertzel-site/SKILL.md` (a test compares them).
- **Personal keys** are for apps without a sign-in, such as MiniMax. An admin creates one on `/admin/connections`. It is shown once, stored as a hash in `mcp_connections` (`client_id` is `key:` and its name), and lasts a year.
- Tokens are kept only as SHA-256 hashes in `mcp_connections`. An access token lasts an hour, and a refresh token 30 days and one use (Google asks that Gemini keeps the same one). They open `/mcp` only.
- `accessOf` is checked on every call, so removing an owner's id or a member ends the access at once. An account that is only suspended at the auth service keeps its connection: also remove the id, or disconnect it in the admin.
- The server speaks the current MCP protocol and the one before it. `src/mcp.test.mjs` runs both with the real client.
