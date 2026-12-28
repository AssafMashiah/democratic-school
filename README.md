# Herzliya Democratic Middle School

[Hertzel.co.il](https://hertzel.co.il/) is the online home of the initiative to open a democratic middle school in Herzliya. We use the site to introduce the school to local families, explain how democratic learning could look in grades 7–9, and invite parents to [express interest](https://hertzel.co.il/interest).

## Join the website team

This repository is public so the community can improve the website families already use. Parents, students, educators, and developers can contribute in Hebrew or English. You might answer a question families often ask, suggest clearer wording for a page, or make the interest form easier to use on a phone.

To join the team, email Assaf with a few words about what you’d like to contribute. [assaf@sharpthought.app](mailto:assaf@sharpthought.app)

רוצים להצטרף לצוות האתר? נשמח למי שירצו לכתוב תוכן, להציע רעיונות או לשפר את האתר כדי שעוד משפחות בהרצליה יכירו את החטיבה. כתבו לאסף במה תרצו לקחת חלק. [assaf@sharpthought.app](mailto:assaf@sharpthought.app)

## Contribute an idea or a change

Parents, students, and community members are welcome to contribute in Hebrew or English. Assaf Mashiah reviews proposals and is the only person who can merge or push changes to `main`. Cloudflare publishes accepted changes automatically.

**Have an idea?** Describe what you would add, who it would serve, and which page it belongs on. Suggested Hebrew wording is welcome. You can do this entirely in your browser. [Suggest an idea](https://github.com/AssafMashiah/democratic-school/issues/new?template=idea.yml)

**Have a change ready?**

1. [Fork this repository](https://github.com/AssafMashiah/democratic-school/fork) and create a branch from `main` in your fork.
2. Make your change. For a website edit, run `npm run preview` and check the affected page.
3. Open a pull request from your branch to `AssafMashiah/democratic-school:main`. Explain what visitors will see, how you checked it, and link any related issue.
4. Assaf will review the proposal, discuss edits with you if needed, and decide whether to merge it.

Issues and pull requests are public. Use fictional examples in text and screenshots. Families can submit their details privately through the [interest form](https://hertzel.co.il/interest).

## Source and preview

Edit `public/index.html`, `public/interest.html`, `public/style.css`, `public/form.js`, or `public/llms.txt`. Run `node src/build.mjs` to rebuild the deployable `src/assets.mjs` module. Start a local preview with `node src/preview.mjs` and open [http://127.0.0.1:8788](http://127.0.0.1:8788). Local preview does not store submissions.

The deployed Worker uses `src/worker.mjs` as its entry point and loads `src/assets.mjs`. Apply the SQL files in migrations/ in order. The Worker uses a D1 binding named `DB` and a Cloudflare rate-limiting binding named `PUBLIC_RATE`.

## Production

Cloudflare serves the site and D1 stores submissions. Anonymous page views, clicks towards the interest form and completed forms are counted in the PostHog project of buildingis.art, with the property `site` set to `democratic-school`. Only the production hostnames send events. A link can carry a label, such as `https://hertzel.co.il/?utm_source=whatsapp`, which is counted with the visit. Analytics excludes the interest form page, the admin, all other query parameters and submission data.

Merging to `main` deploys the `school-landing` Worker through Cloudflare Workers Builds. Merging to `dev` deploys a separate `school-landing-dev` Worker with its own test database. Run `npm ci && npm test` before opening a pull request. CI runs the same checks. See [AGENTS.md](AGENTS.md) for the deployment flow and the rules that protect stored data. The canonical domain is https://hertzel.co.il/. The same application serves https://school.buildingis.art/ and the www hostname. Wrangler builds the asset module before deployment. Production secrets stay in Cloudflare.

The form uses a typed parent signature and consent checkbox. It accepts a nine-digit parent national ID if supplied and stores it with the expression of interest. The student’s national ID is not collected. Street suggestions use the Population and Immigration Authority’s public street directory. The lookup sends only the locality name to the directory. Street, house number and other details are sent to the Worker only when the parent submits. If the directory is unavailable, street entry continues manually.

Authorized staff can review form submissions and event registrations at `/admin`, with totals by grade and city. There is no public read or export endpoint. Names, addresses and signatures remain in the application database.

## Community publishing

Add and edit events at `/admin`: title, date, time, place, details, number of places, and whether registration is open. Each published event gets a page at `/events/<date>`, such as `/events/2027-01-08`. A second event on the same day gets its number too, as in `/events/2027-01-08-3`. Timed events leave the lists at their start time. Events without a time stay through the end of the day in Israel. Registrations are listed under the event, with a CSV download. [AGENTS.md](AGENTS.md) explains who can sign in.

Edit `src/community.mjs` for the invite URL of the main WhatsApp group (`whatsapp`; groups of single events are in `/admin/groups`) and for `materials`. Its `events` list is shown only when the database cannot be read. Add public slide or planning links to materials with title, url and detail. Use trusted HTTPS or site-relative URLs only.

Apply 0004_community.sql before enabling the updated forms. Both forms require phone or email. Review parent_group separately. A repeated form for the same child (same parent ID and student name, or the same student fingerprint) goes to interest_updates. Another child with the same parent ID is a new row in interest, with the ID in sibling_parent_id (0006_siblings.sql). Verify the requester independently against the original record before manually applying corrections. Do not count proposals as signatures. Run `npm test` (Node 24) to build and run all checks.

## PowerPoint template

`static/downloads/democratic-school-template.potx` is the template that `/calendar`, `/slides` and `/admin` offer (`src/template-card.mjs`). Edit it in PowerPoint: right-click the file, choose Open (a double click starts a new presentation from it), change the slide master or the sample slides, and save it as a PowerPoint Template. If the first slides change, replace `template-preview.webp` too. Files in `static/` are public and Cloudflare serves them without running the Worker, so never put anything private there.

## Slides and parent committees

The build runs Slidev in deck/ with local fonts and hash navigation. Run npm ci before npm test. Edit deck/slides.md and the rendered WebP slides in deck/public/ together with the accessible Hebrew transcript in public/slides.html. Only the same-origin player at /deck/ permits framing. After upgrading Slidev check the player in Chrome for CSP violations, including the two pinned style hashes. The dependency overrides select patched versions for build-time export and editor dependencies.

The optional parent committee choices are defined in src/committees.mjs. The server validates choice IDs and stores the selected Hebrew names as separate lines before the free-text note in parent_group.help. No new database fields are required.
