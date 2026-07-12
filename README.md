# Workout Tracker — a PWA

A personal, offline-first workout tracker. No account, no server, no database.
Your data lives in your browser (localStorage) on your own device.

Built as plain HTML/CSS/JS — no build step, no dependencies.

## Features
- Log workouts: exercises, sets, reps, weight
- History of past workouts
- Simple progress (best weight + total volume per exercise)
- Exercise templates for quick logging
- Export / import your data as JSON (your backup)
- **Installable** and **works offline** (it's a PWA)

## Run locally
Service workers need `http://` (not opening the file directly), so use any
static server:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

## Project structure
```
index.html          app shell + service-worker registration
css/style.css        styling
js/store.js          data layer (localStorage)
js/app.js            UI + features
manifest.json        PWA manifest (installability)
service-worker.js    offline caching
icons/icon.svg       app icon
```

## Deploy (GitHub Pages — free, HTTPS)
1. Create a new **empty** repo on GitHub named `workout-tracker`.
2. Push this folder to it (`git push -u origin main`).
3. Repo **Settings → Pages → Build and deployment → Deploy from a branch**,
   pick `main` / `root`, Save.
4. Wait ~1 minute. Live at `https://<username>.github.io/workout-tracker/`.

Note: all paths in this project are **relative (`./`)** so it works correctly
under the `/workout-tracker/` subpath that GitHub Pages serves from.

## Updating after deploy
When you change any cached file, bump `CACHE_VERSION` in `service-worker.js`
(e.g. `v1` → `v2`) so users get the new version instead of the old cache.
