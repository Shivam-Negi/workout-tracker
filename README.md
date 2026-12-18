# Workout Tracker — a PWA

A personal, offline-first workout tracker. No account, no server, no database.
Your data lives in your browser (localStorage) on your own device.

Built as plain HTML/CSS/JS — no build step, no dependencies.

## Features
- Log workouts: exercises, sets, reps, weight — with −/+ steppers, last
  session's numbers as hints, and swipe a set → to tick / ← to delete
- Beat last time: new exercises (and routines) start with your last
  session's numbers filled in, two one-tap targets (+1 rep or more weight)
  suggest how to beat it, sets that beat it get a ▲, and the recap counts
  them
- Weekly boss fight: a monster whose health is your average training week.
  Every ticked set does damage, beating last time is a critical hit, and
  beaten bosses join a collection (missing a week costs nothing)
- Race your ghost: a live track against the last time you did the same
  workout, compared set for set on weight lifted (never on time)
- Lifting journey: your all-time total climbs an illustrated map, from a
  grand piano to the Eiffel Tower
- Strength goals: pick a target per exercise; the chart shows a goal line
  and an estimated date from your recent trend
- "What should I train today?": builds a workout from your own exercises
  for the muscles that are rested, and the muscle map can show recovery
- Plateau alert: when a lift hasn't improved in four sessions, Rep offers
  a lighter day or a different rep range, ready to tap
- Wrapped: your year in story cards, each shareable as an image. On Today
  in December and January, and any time from History → Year
- Cardio: a quick log for treadmill and bike (time, distance, incline or
  level), with a weekly minutes goal, its own charts and a heart on the
  calendar. Kept apart from strength workouts
- Road trip: cardio kilometres carry Rep along the real road from Manali to
  Leh (430 km). Each session plays the ride through changing scenery, with
  a postcard at every stop, small surprises in between, and treadmill
  incline added up as metres climbed
- Detailed tracking (Settings, off by default, so a beginner sees none of
  it): mark a workout or one exercise as an easy day so it never becomes
  the number to beat, see which place each exercise had in the workout,
  and how long each exercise took and how long you rested between sets.
  When a lift comes out lower, it says whether a later slot or shorter
  rests explain it
- Live workout timer, notes per exercise, kg or lb
- Routines: save a workout once; tap one to see its exercises and the
  numbers you'll start with, then start it
- Muscle heatmap: a body map shaded by sets per muscle over the last 7 days
- Finish recap with PRs and trophies, shareable as an image
- History calendar with muscle-coloured days, plus a year overview
- Progress charts you can scrub with a finger, PR markers, estimated 1RM;
  pick what to chart from a searchable list grouped by muscle (with each
  exercise's best and a mini trend), or one tap on a recent exercise
- Trophies for milestones (totals only — no streaks)
- Light / dark / auto theme and accent colours
- Backup: share or download your data as JSON, with a reminder when it's
  been a while; asks the browser to keep storage from being cleared
- Rep, a chibi workout buddy who greets you, wanders around, cheers your
  sets, dances when you finish and naps when you're idle. Now and then Rep
  jumps onto a real button (like "Start a workout") and explains what it
  does. Rep, its speech bubbles and its feature tips can each be turned
  off in Settings
- Slide-up sheets and Undo instead of "Are you sure?" pop-ups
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
css/style.css        styling (design tokens at the top drive both themes)
js/store.js          data layer (localStorage)
js/ui.js             bottom sheets, confirm/alert sheets, toasts
js/bodymap.js        front/back body outline for the muscle heatmap
js/shareimage.js     draws the recap PNG and opens the share sheet
js/buddy.js          Rep the chibi buddy: SVG drawing, animation, speech
js/game.js           weekly boss and ghost race: the maths and drawings (no DOM)
js/journey.js        lifting journey: milestones and the map drawing (no DOM)
js/coach.js          what to train next, worked out from your log (no DOM)
js/wrapped.js        the year's numbers and story cards, drawn as SVG
js/cardio.js         cardio maths and the machine drawings (no DOM)
js/trip.js           road trip: the route, stops and progress (no DOM)
js/road.js           road trip: the moving scenery, postcards and stamp
js/app.js            UI + features
manifest.json        PWA manifest (installability)
service-worker.js    offline caching
icons/               app icon (Rep's face): icon.svg plus PNGs rendered from it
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
