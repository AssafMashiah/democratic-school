# Herzliya Democratic Middle School

A responsive Hebrew, right-to-left landing page and parent expression-of-interest form. Cloudflare serves the site and D1 stores submissions. Anonymous landing-page views go to the sharpthought.app PostHog project. Analytics excludes the interest form, query strings and submission data.

## Source and preview

Edit `public/index.html`, `public/interest.html`, `public/style.css`, `public/form.js`, or `public/llms.txt`. Run `node src/build.mjs` to rebuild the deployable `src/assets.mjs` module. Start a local preview with `node src/preview.mjs` and open [http://127.0.0.1:8788](http://127.0.0.1:8788). Local preview does not store submissions.

The deployed Worker uses `src/worker.mjs` as its entry point and loads `src/assets.mjs`. Apply the SQL files in migrations/ in order. The Worker uses a D1 binding named `DB` and a Cloudflare rate-limiting binding named `PUBLIC_RATE`.

## Production

Push to `main` to deploy the `school-landing` Worker. The canonical domain is https://hertzel.co.il/. The same application serves https://school.buildingis.art/ and the www hostname. Wrangler builds the asset module before deployment. Production secrets stay in Cloudflare.

The form uses a typed parent signature and consent checkbox. It accepts a nine-digit parent national ID if supplied and stores it with the expression of interest. The student’s national ID is not collected. Street suggestions use the Population and Immigration Authority’s public street directory. The lookup sends only the locality name to the directory. Street, house number and other details are sent to the Worker only when the parent submits. If the directory is unavailable, street entry continues manually.

Authorized staff can review records through Cloudflare D1. There is no public read or export endpoint. For totals, run `SELECT city, COUNT(*) AS expressions FROM interest GROUP BY city ORDER BY expressions DESC;` in the D1 console. Names, addresses and signatures remain in the application database.
