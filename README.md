# AndrewHeldy.dev

Personal site. Next.js (App Router) + TypeScript, no other dependencies.

```sh
npm install
npm run dev
```

## Hidden `/games` page

`/games` embeds the [Pelagos](https://github.com/andrewheldy/pelagos) game —
a small multiplayer sailing game with named servers and selectable starting
eras (see that repo's README for how the multiplayer/era system works).
It's intentionally not linked from the site's navigation or sitemap, and is
excluded from search engines via `app/robots.ts` and a page-level `noindex`
meta tag — it's reachable only if you go to the URL directly.

The game itself lives in its own repo and is vendored as static files into
`public/games/pelagos/` so the site doesn't depend on a separate deployment.
After changing the game, re-sync it with:

```sh
scripts/sync-pelagos.sh ../pelagos
```

(pass the path to your local Pelagos checkout if it's not a sibling directory)

## Deployment

Linked to Vercel project `andrewheldy.dev` (production branch: `main`). Any
push to a non-production branch deploys a preview at its own URL.
