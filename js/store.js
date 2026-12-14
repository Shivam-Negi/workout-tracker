/* ==================================================================
   store.js — the data layer ("your database")

   There is no server and no real database. All your data lives in the
   browser's localStorage, on THIS device. localStorage stores strings,
   so we JSON.stringify on the way in and JSON.parse on the way out.

   Why localStorage and not IndexedDB?
   - Workout data is tiny (text + numbers), well under the ~5MB limit.
   - It's synchronous and dead simple, which is better for learning.
   - Export/import becomes trivial: it's all just one JSON blob.
   If you ever outgrow it (photos, thousands of entries), IndexedDB is
   the next step — but you won't for a workout log.

   Everything is namespaced under "wt." so it can't clash with anything.
================================================================== */
const Store = (() => {
  const KEYS = {
    workouts: 'wt.workouts',   // array of completed/active workouts
    exercises: 'wt.exercises', // array of exercise template names
    settings: 'wt.settings',   // app preferences (e.g. weekly goal)
    routines: 'wt.routines',   // saved workout plans to start from
    cardio: 'wt.cardio',       // cardio sessions (see js/cardio.js)
  };

  // --- low-level read/write helpers ---
  function read(key, fallback) {
    try {
      const raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch {
      return fallback; // corrupt data shouldn't crash the app
    }
  }
  function write(key, value) {
    localStorage.setItem(key, JSON.stringify(value));
  }

  // Tiny unique-id generator (good enough for a personal app).
  function uid() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  }

  // ---- Exercise templates ----
  // Each template is { name, muscle }. Muscle is one of the app's groups.
  const DEFAULT_EXERCISES = [
    { name: 'Bench Press', muscle: 'Chest' },
    { name: 'Squat', muscle: 'Legs' },
    { name: 'Deadlift', muscle: 'Back' },
    { name: 'Overhead Press', muscle: 'Shoulders' },
    { name: 'Barbell Row', muscle: 'Back' },
    { name: 'Pull-up', muscle: 'Back' },
    { name: 'Bicep Curl', muscle: 'Arms' },
    { name: 'Lat Pulldown', muscle: 'Back' },
  ];

  // Normalize any legacy string entries to { name, muscle:'Other' }.
  function normalizeExercise(e) {
    return typeof e === 'string' ? { name: e, muscle: 'Other' } : { name: e.name, muscle: e.muscle || 'Other' };
  }

  function getExercises() {
    let list = read(KEYS.exercises, null);
    if (list === null) {           // first ever run → seed defaults
      list = DEFAULT_EXERCISES.map(e => ({ ...e }));
      write(KEYS.exercises, list);
      return list;
    }
    // Migrate old string-based lists in place, once.
    const needsMigration = list.some(e => typeof e === 'string' || e.muscle == null);
    list = list.map(normalizeExercise);
    if (needsMigration) write(KEYS.exercises, list);
    return list;
  }
  function findExercise(name) {
    return getExercises().find(e => e.name.toLowerCase() === String(name).toLowerCase()) || null;
  }
  function addExercise(name, muscle = 'Other') {
    name = String(name).trim();
    if (!name) return;
    const list = getExercises();
    if (!list.some(e => e.name.toLowerCase() === name.toLowerCase())) {
      list.push({ name, muscle: muscle || 'Other' });
      write(KEYS.exercises, list);
    }
  }
  // Rename and/or re-tag an existing template (matched by its current name).
  function updateExercise(oldName, newName, muscle) {
    const list = getExercises();
    const item = list.find(e => e.name === oldName);
    if (!item) return;
    const trimmed = String(newName).trim();
    if (trimmed && !list.some(e => e !== item && e.name.toLowerCase() === trimmed.toLowerCase())) item.name = trimmed;
    if (muscle) item.muscle = muscle;
    write(KEYS.exercises, list);
  }
  function removeExercise(name) {
    write(KEYS.exercises, getExercises().filter(e => e.name !== name));
  }
  // Replace the whole template list (used to undo a delete).
  function setExercises(list) {
    write(KEYS.exercises, list);
  }

  // ---- Workouts ----
  // Shape of a workout:
  // {
  //   id, date: "2026-07-12", createdAt: <ms>, done: false,
  //   exercises: [ { name, sets: [ { reps, weight } ] } ]
  // }
  function getWorkouts() {
    return read(KEYS.workouts, []);
  }
  function saveWorkouts(list) {
    write(KEYS.workouts, list);
  }
  function getWorkout(id) {
    return getWorkouts().find(w => w.id === id) || null;
  }
  function upsertWorkout(workout) {
    const list = getWorkouts();
    const i = list.findIndex(w => w.id === workout.id);
    if (i >= 0) list[i] = workout; else list.push(workout);
    saveWorkouts(list);
    return workout;
  }
  function deleteWorkout(id) {
    saveWorkouts(getWorkouts().filter(w => w.id !== id));
  }

  // The "active" workout is simply the one not yet marked done.
  function getActiveWorkout() {
    return getWorkouts().find(w => !w.done) || null;
  }
  // Most recent recorded body weight (by date, then recency). '' if none yet.
  function lastBodyweight() {
    const withBw = getWorkouts()
      .filter(w => typeof w.bodyweight === 'number' && w.bodyweight > 0)
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
    return withBw.length ? withBw[0].bodyweight : '';
  }

  function startWorkout() {
    const now = new Date();
    // Use the LOCAL date (not UTC) so the calendar marks the day the user
    // actually trained — matters for late-night / early-morning workouts.
    const localDate = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    const workout = {
      id: uid(),
      name: '',                    // optional, user-provided
      date: localDate,             // YYYY-MM-DD, local
      bodyweight: lastBodyweight(), // prefill from last recorded (blank on first ever)
      createdAt: now.getTime(),
      startedAt: now.getTime(),    // only live workouts have this (drives the timer)
      done: false,
      exercises: [],
    };
    return upsertWorkout(workout);
  }
  // Duplicate an existing workout's exercises/sets onto a target date.
  // Created finished (done: true) with fresh (un-ticked) sets; body weight
  // defaults to the latest recorded rather than the source's old value.
  function duplicateWorkout(sourceId, targetDate) {
    const src = getWorkout(sourceId);
    if (!src) return null;
    const clone = {
      id: uid(),
      name: src.name || '',
      date: targetDate,
      bodyweight: lastBodyweight(),
      createdAt: Date.now(),
      done: true,
      exercises: src.exercises.map(ex => ({
        name: ex.name,
        sets: ex.sets.map(s => ({ reps: s.reps, weight: s.weight, done: false })),
      })),
    };
    return upsertWorkout(clone);
  }

  // Backfill a workout on a specific past date. It's created already-finished
  // (done: true) so it doesn't hijack the Today tab, and empty so the editor
  // can fill it in (an abandoned empty one is pruned later).
  function startWorkoutOn(dateStr) {
    const workout = {
      id: uid(),
      name: '',
      date: dateStr,       // YYYY-MM-DD
      bodyweight: lastBodyweight(),
      createdAt: Date.now(),
      done: true,
      exercises: [],
    };
    return upsertWorkout(workout);
  }

  // ---- Routines ----
  // Shape: { id, name, exercises: [ { name, muscle, sets: [ { reps, weight } ] } ] }
  function getRoutines() {
    return read(KEYS.routines, []);
  }
  function setRoutines(list) {
    write(KEYS.routines, list);
  }
  // Save a workout's exercises (non-empty sets only) as a new routine.
  function saveRoutineFrom(workout, name) {
    const routine = {
      id: uid(),
      name: String(name).trim() || 'Routine',
      exercises: workout.exercises
        .map(ex => ({
          name: ex.name,
          muscle: ex.muscle,
          sets: ex.sets.filter(s => s.reps || s.weight).map(s => ({ reps: s.reps, weight: s.weight })),
        }))
        .filter(ex => ex.sets.length),
    };
    setRoutines([...getRoutines(), routine]);
    return routine;
  }
  function renameRoutine(id, name) {
    const list = getRoutines();
    const r = list.find(x => x.id === id);
    if (r && String(name).trim()) { r.name = String(name).trim(); setRoutines(list); }
  }
  function deleteRoutine(id) {
    setRoutines(getRoutines().filter(r => r.id !== id));
  }
  // Start today's workout pre-filled from a routine (sets un-ticked).
  function startFromRoutine(id) {
    const r = getRoutines().find(x => x.id === id);
    if (!r) return null;
    const w = startWorkout();
    w.name = r.name;
    w.routineId = r.id;
    w.exercises = r.exercises.map(ex => ({
      name: ex.name,
      muscle: ex.muscle,
      sets: ex.sets.map(s => ({ reps: s.reps, weight: s.weight, done: false })),
    }));
    return upsertWorkout(w);
  }

  // Multiply every stored weight (sets, body weight, routines) by `factor`,
  // rounded to 0.1 — used when switching kg ⇄ lb.
  function convertWeights(factor) {
    const conv = (v) => (typeof v === 'number' && v > 0 ? Math.round(v * factor * 10) / 10 : v);
    const fixSets = (exs) => exs.forEach(ex => ex.sets.forEach(s => { s.weight = conv(s.weight); }));
    const workouts = getWorkouts();
    workouts.forEach(w => { w.bodyweight = conv(w.bodyweight); fixSets(w.exercises); });
    saveWorkouts(workouts);
    const routines = getRoutines();
    routines.forEach(r => fixSets(r.exercises));
    setRoutines(routines);
    const goals = getSettings().goals;
    if (goals) setSetting('goals', Object.fromEntries(Object.entries(goals)
      .map(([name, g]) => [name, { ...g, target: conv(g.target), start: conv(g.start) }])));
  }

  // ---- Cardio ----
  // Kept apart from workouts, so strength charts and games never see it.
  function getCardio() { return read(KEYS.cardio, []); }
  // Add a session, or replace the one with the same id.
  function saveCardio(session) {
    const list = getCardio();
    const c = { ...session, id: session.id || uid(), createdAt: session.createdAt || Date.now() };
    const i = list.findIndex(x => x.id === c.id);
    if (i >= 0) list[i] = c; else list.push(c);
    write(KEYS.cardio, list);
    return c;
  }
  function deleteCardio(id) { write(KEYS.cardio, getCardio().filter(c => c.id !== id)); }

  // ---- Settings ----
  // weeklyGoal = workouts per week, cardioGoal = cardio minutes per week
  const DEFAULT_SETTINGS = { weeklyGoal: 4, cardioGoal: 150, theme: 'dark' };
  function getSettings() {
    return { ...DEFAULT_SETTINGS, ...read(KEYS.settings, {}) };
  }
  function setSetting(key, value) {
    const s = getSettings();
    s[key] = value;
    write(KEYS.settings, s);
    return s;
  }

  // ---- Export / Import (your backup, since data is device-only) ----
  function exportAll() {
    return JSON.stringify({
      _app: 'workout-tracker',
      _version: 1,
      exportedAt: new Date().toISOString(),
      exercises: getExercises(),
      workouts: getWorkouts(),
      routines: getRoutines(),
      cardio: getCardio(),
      settings: getSettings(),
    }, null, 2);
  }
  function importAll(jsonText) {
    const data = JSON.parse(jsonText); // throws on bad JSON → caller catches
    if (!Array.isArray(data.workouts)) throw new Error('No workouts array in file');
    write(KEYS.workouts, data.workouts);
    if (Array.isArray(data.exercises)) write(KEYS.exercises, data.exercises);
    if (Array.isArray(data.routines)) write(KEYS.routines, data.routines);
    if (Array.isArray(data.cardio)) write(KEYS.cardio, data.cardio); // backups from before cardio leave it alone
    if (data.settings && typeof data.settings === 'object') write(KEYS.settings, data.settings);
  }
  // Erase only this app's keys (not anything else on the origin).
  function clearAll() {
    Object.values(KEYS).forEach(k => localStorage.removeItem(k));
  }

  return {
    getExercises, findExercise, addExercise, updateExercise, removeExercise, setExercises,
    getWorkouts, getWorkout, upsertWorkout, deleteWorkout,
    getActiveWorkout, startWorkout, startWorkoutOn, duplicateWorkout, lastBodyweight,
    getRoutines, setRoutines, saveRoutineFrom, renameRoutine, deleteRoutine, startFromRoutine,
    getCardio, saveCardio, deleteCardio,
    getSettings, setSetting, convertWeights,
    exportAll, importAll, clearAll,
    uid,
  };
})();
