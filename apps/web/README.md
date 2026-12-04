# Engineer Daily web

Astro 5 site with React 19 islands, deployed through `@astrojs/cloudflare` to
Cloudflare Pages.

## Commands

From the repo root:

```bash
npm run dev -w @engineer-daily/web     # http://localhost:4321
npm run build -w @engineer-daily/web
npm run typecheck -w @engineer-daily/web
```

The dev server proxies API calls to the Worker on `http://localhost:8788`;
start the Worker first with `npm run dev -w @engineer-daily/worker`.

## Layout

- `src/pages/` — Astro routes (edition, news, repos, companies, concepts, learn, practice, saved, personalize, search, story, archive, about)
- `src/layouts/BaseLayout.astro` — header, footer, theme, progress sync, PWA install button and spotlight
- `src/components/` — Astro components and React islands (`NewsExplorer`, `PracticeDrill`)
- `src/lib/api.ts` — API client (`https://engineer-daily-api.openappworld.com` in production, localhost in dev)
- `src/lib/progress.ts` — `localStorage` progress store
- `src/lib/types.ts` — shared types, domain labels and categorical tone maps
- `src/styles/global.css` — design tokens, semantic `data-tone` system, responsive rules
- `public/` — `manifest.webmanifest`, `sw.js`, icons, favicon

## Notes

- No `VITE_API_URL`; the API base is `https://engineer-daily-api.openappworld.com` in production and `http://127.0.0.1:8788` in dev. Override with `PUBLIC_API_URL`.
- `astro check` still reports pre-existing implicit-any errors in inline scripts; `astro build` succeeds.
- The install button is hidden until `beforeinstallprompt` fires. The one-second spotlight runs on every web load and is suppressed when running as an installed app.
