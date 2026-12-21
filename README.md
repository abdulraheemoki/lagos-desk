# Lagos Desk

Free, public, mobile-first job desk for remote entry-level roles someone in Lagos, Nigeria can genuinely do.

Live site: [https://abdulraheemoki.github.io/lagos-desk/](https://abdulraheemoki.github.io/lagos-desk/)

## What it does

- Pulls live listings from public job sources with no API keys
- Keeps only Lagos-eligible remote roles that are entry-level or training-friendly
- Publishes a static GitHub Pages site with no login
- Refreshes `data/jobs.json` twice daily through GitHub Actions

## Local preview

```bash
node scripts/fetch-jobs.mjs
python3 -m http.server 4173
```

Then open `http://127.0.0.1:4173/`.

## GitHub Pages

If the live URL returns 404, enable Pages in the repository: **Settings → Pages → Deploy from a branch → `gh-pages` / root**.
