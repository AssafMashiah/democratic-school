# AGENTS.md

Guide for AI agents and developers working on this repository. The production site is
https://hertzel.co.il, served by the Cloudflare Worker `school-landing`. It collects
expressions of interest from families, including names, addresses and national ID
numbers. **Protecting that data comes before any other goal.**

## Layout

| Path | Purpose |
| --- | --- |
| `src/worker.mjs` | Worker entry point: pages, `/api/interest`, `/api/parents`, `/api/streets` |
| `src/build.mjs` | Bundles `public/` into `src/assets.mjs` (generated, git-ignored) |
| `src/community.mjs` | Public events, WhatsApp link and materials |
| `src/community.test.mjs` | Tests: runs every migration on in-memory SQLite and exercises the forms |
| `migrations/` | D1 schema, applied in order. Append-only. |
| `scripts/check-migrations.mjs` | CI guard that protects production data (see below) |
| `wrangler.jsonc` | Production config at the top level, dev under `env.dev` |

## Environments and automatic deployment

| | Production | Dev |
| --- | --- | --- |
| Git branch | `main` | `dev` |
| Worker | `school-landing` | `school-landing-dev` |
| URL | https://hertzel.co.il (+ www, school.buildingis.art) | `school-landing-dev.<account>.workers.dev` |
| D1 database | `school-landing-interest` (real family data, EU jurisdiction) | `school-landing-interest-dev` (test data only) |
| Deployed by | Cloudflare Workers Builds, on every push to `main` | GitHub Actions `deploy-dev.yml`, on every push to `dev` |
| Migrations | Applied manually by the owner (see below) | Applied automatically by `npm run deploy:dev` |
| Search engines | indexed | always `noindex` (no `PUBLIC_SITE_ORIGIN`) |

Flow: feature branch → PR to `dev` → merge, auto-deploys to dev → check it on the dev URL
→ PR from `dev` to `main` → merge, auto-deploys to production.

- CI (`.github/workflows/ci.yml`) runs on every PR and on pushes to `main`/`dev`: migration
  guard, build and tests, production deploy dry-run and `npm audit`. Do not merge red PRs.
- Only the repository owner (Assaf Mashiah) merges to `main`. Agents never push to `main`
  or `dev` directly; they open PRs.
- Production secrets and vars (`ACCEPT_SUBMISSIONS`, `DATA_CONTROLLER`, `SCHOOL_CONTACT`)
  live in the Cloudflare dashboard. `keep_vars: true` keeps them across deploys. Never commit
  them or move them into `wrangler.jsonc`.
- Dev accepts form submissions only if the same three vars and `SITE_ORIGIN` (the dev
  workers.dev URL) are set on `school-landing-dev` in the dashboard. Use fictional data there.
- Never deploy production by hand from a laptop. If you must, use `npm run deploy`, which
  pins the top-level (production) environment. Use `npm run deploy:dev` for dev.

## Data-safety rules (mandatory)

1. **Never run SQL that changes or deletes rows in the production database** (`UPDATE`,
   `DELETE`, `DROP`, `REPLACE`, `TRUNCATE`, `ALTER … DROP/RENAME`). Corrections from families
   go to `interest_updates` and the owner applies them manually after verifying the requester.
2. **Migrations are append-only.** Never edit, rename or delete a file in `migrations/` that is
   on `main`. Add the next number (`0005_short_name.sql`). New migrations may only add tables,
   columns (nullable or with a default) and indexes. CI enforces this.
3. **Code must work before and after its migration.** Production code deploys automatically on
   merge, while production migrations are applied by hand, so the old code must tolerate the new
   schema and the new code must not break if the migration isn't there yet. Otherwise land the
   migration first and the code in a later PR.
4. **Do not run `wrangler d1 migrations apply` against production.** The production
   database was migrated by hand and has no `d1_migrations` tracking table, so wrangler would
   re-run 0001–0004 and fail. To apply a new migration in production, the owner runs only that
   file:
   `npx wrangler d1 execute school-landing-interest --remote --file migrations/000N_name.sql`
   after it has run on dev, and after downloading a backup (D1 Time Travel also keeps point-in-time
   history, 30 days on paid plans and 7 on free: `npx wrangler d1 time-travel info school-landing-interest`).
5. **Dev and production never share a database.** Every environment block in `wrangler.jsonc`
   must declare its own `d1_databases` entry; bindings are not inherited between environments.
   Do not enable Workers preview URLs or non-production branch builds on `school-landing`:
   those versions would use the production database.
6. **Never read, export or print personal data** (names, addresses, IDs, phones, emails) in
   logs, issues, PRs, commits, screenshots or test fixtures. Use fictional data. Aggregate
   queries such as counts by city are fine.

## Security rules

- Keep the Content-Security-Policy strict: no inline scripts or styles, no new third-party
  origins without the owner's approval. Third-party JS goes under `public/vendor/` with a
  versioned file name.
- Escape every dynamic value written into HTML with `escapeHtml`. Never use `innerHTML`
  with data from users or APIs.
- Every write endpoint must check `Origin`, content type, body size (8 KB), the rate limiter
  and `acceptsSubmissions()`. Never add a public read or export endpoint for submissions.
- Secrets go to the Cloudflare dashboard or GitHub Actions secrets, never into the repo
  (GitHub secret scanning and push protection are on).
- Dependabot opens weekly PRs for npm and GitHub Actions. GitHub Actions are pinned to commit
  SHAs and workflows use `permissions: contents: read`.

## Local setup (Windows, macOS, Linux)

Requirements: Git, Node.js 24 LTS (`winget install OpenJS.NodeJS.LTS` on Windows).

```powershell
git clone https://github.com/AssafMashiah/democratic-school.git
cd democratic-school
npm ci
npm test          # build + tests
npm run preview   # http://127.0.0.1:8788, forms disabled, nothing stored
```

`npx wrangler login` is only needed to run D1 commands or a manual deploy.

## Admin

There is no admin interface yet. Staff review submissions in the Cloudflare D1 console. A
future admin must sit behind Cloudflare Access (owner email allow-list), be read-only by
default, and never be reachable from the public routes.
