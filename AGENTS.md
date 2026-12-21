# AGENTS.md

Guidance for AI agents and contributors working on this repository: the website for the Herzliya democratic middle school initiative, served at https://hertzel.co.il by the Cloudflare Worker `school-landing`.

The site collects **real family data** (parent names, national IDs, addresses, phone numbers, emails) in Cloudflare D1. Protecting that data comes before any feature, deadline or refactor.

## Stack

- One Cloudflare Worker, plain ES modules, no framework. Entry point: `src/worker.mjs`.
- `public/` holds pages, CSS, client JS and base64 images. `node src/build.mjs` bundles them into `src/assets.mjs`, which is generated and git-ignored.
- D1 database bound as `DB`. The schema lives in `migrations/` (numbered SQL files).
- Rate limiting is bound as `PUBLIC_RATE`.
- Node 24 in CI (Node ≥ 22.13 locally, for `node:sqlite`). The only dependency is `wrangler`, a dev dependency pinned in `package-lock.json`.

## Commands

```sh
npm ci                 # install the pinned wrangler
npm test               # build + community tests + security tests + migration safety check
npm run preview        # http://127.0.0.1:8788 (never stores submissions)
```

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
- Keep `env.dev` and the top-level config in step. Wrangler does not inherit `vars`, `d1_databases` or `ratelimits` into environments.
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

- Secrets (`ACCEPT_SUBMISSIONS`, `DATA_CONTROLLER`, `SCHOOL_CONTACT`, `SITE_ORIGIN`) live only in Cloudflare (`wrangler secret put`, per environment). `keep_vars: true` keeps dashboard values across deploys. Never commit `.dev.vars`, `.env` or tokens.
- Submissions are accepted only when the request `Origin` matches a configured site origin, the content type is form-encoded, the body is ≤ 8 KB, the honeypot is empty, the rate limit allows it, and all production switches are set. Keep every one of these checks. `src/security.test.mjs` covers them.
- Always use D1 prepared statements with `.bind()`. Never build SQL from strings.
- HTML-escape every dynamic value (`escapeHtml`). Community links must be `https://` or site-relative.
- Keep the CSP strict: no `unsafe-inline` or `unsafe-eval`, no new third-party origins without the owner's approval. Scripts are self-hosted (`public/vendor/`).
- There is no public read or export endpoint, and there must not be one. Any admin or reporting feature must sit behind Cloudflare Access (see below).
- Analytics: only the anonymous PostHog pageview in `public/analytics.js`. Never on the interest form, never with form data or query strings.
- GitHub Actions are pinned to commit SHAs, use `permissions: contents: read` by default and `persist-credentials: false`. Never interpolate untrusted input (PR titles, branch names) into `run:` scripts.
- Dependabot (`.github/dependabot.yml`) opens weekly PRs for npm and Actions against `main`. They go through CI and the owner's review like any other change.
- Report vulnerabilities privately. See `SECURITY.md`.

## Admin interface status

There is no admin interface yet. Staff read submissions in the Cloudflare D1 console (see README). If one is built, the agreed shape is:

- Routes under `/admin` on the same Worker, protected by **Cloudflare Access** (Zero Trust, email allow-list). The Worker must also verify the `Cf-Access-Jwt-Assertion` JWT against the team's JWKS and audience, and refuse with 403 without it, so a misconfigured Access policy fails closed.
- Read-only by default: totals by city and grade, and lists of `interest`, `parent_group` and `interest_updates` with national IDs masked. CSV export only for allow-listed admins, with `cache-control: no-store`.
- Any write action (for example applying an `interest_updates` correction) needs a separate confirmation, a POST with an Origin check, and an audit row in a new additive table.
- Build and verify it on `dev` first, with Access configured for the dev hostname.
