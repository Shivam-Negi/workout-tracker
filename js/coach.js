/* ==================================================================
   coach.js — reads your log and suggests what to do next.

   No DOM and no Store access: app.js passes the finished workouts in.
     Coach.rest(workouts, opts)    → how rested each muscle group is
     Coach.suggest(workouts, opts) → a workout from your own exercises
     Coach.plateaus(workouts, opts) → lifts that stopped improving
     Coach.shakeUps(plateau, sets, step) → two ways to get one moving
   opts = { today: 'YYYY-MM-DD', muscleOf(exercise), pick: [muscles] }
================================================================== */
const Coach = (() => {
  // Rule of thumb: bigger muscle groups get three days, smaller ones two.
  const REST_DAYS = { Chest: 3, Back: 3, Legs: 3, Shoulders: 2, Arms: 2, Core: 2 };
  const MUSCLES = Object.keys(REST_DAYS);
  const dayDiff = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);
  const filled = (ex) => ex.sets.some(s => s.reps || s.weight);

  // Every muscle group you've ever trained:
  // { Chest: { last, days, need, state: 'rested' | 'almost' | 'tired' } }
  function rest(workouts, { today, muscleOf }) {
    const out = {};
    for (const w of workouts) {
      if (w.date > today) continue;
      for (const ex of w.exercises) {
        const m = muscleOf(ex);
        if (REST_DAYS[m] && filled(ex) && (!out[m] || w.date > out[m].last)) out[m] = { last: w.date };
      }
    }
    for (const m of Object.keys(out)) {
      const r = out[m];
      r.days = dayDiff(r.last, today);
      r.need = REST_DAYS[m];
      r.state = r.days >= r.need ? 'rested' : r.days === r.need - 1 ? 'almost' : 'tired';
    }
    return out;
  }

  // Which muscles, and which of your exercises. `pick` overrides the
  // muscles; otherwise it starts from the big one that has waited longest
  // and adds the rested ones you usually train with it.
  function suggest(workouts, opts) {
    const { today, muscleOf, pick } = opts;
    const state = rest(workouts, opts);
    const stats = {};                // exercise → how you use it
    const trained = {}, together = {};
    for (const w of workouts) {
      const age = dayDiff(w.date, today);
      if (age < 0) continue;
      const here = new Set(), names = [];
      w.exercises.forEach((ex, i) => {
        const m = muscleOf(ex);
        if (!state[m] || !filled(ex)) return;
        here.add(m);
        names.push(ex.name);
        const s = stats[ex.name] ||= { name: ex.name, muscle: m, uses: 0, place: 0, n: 0, last: '', with: {} };
        s.uses += age <= 90 ? 1 : 0.1; // what you do lately matters most
        s.place += i; s.n++;
        if (w.date >= s.last) { s.last = w.date; s.muscle = m; }
      });
      for (const n of names) for (const m of here) stats[n].with[m] = (stats[n].with[m] || 0) + 1;
      for (const a of here) {
        trained[a] = (trained[a] || 0) + 1;
        together[a] ||= {};
        for (const b of here) if (a !== b) together[a][b] = (together[a][b] || 0) + 1;
      }
    }
    const list = Object.values(stats);
    const has = (m) => list.some(s => s.muscle === m);
    // A big muscle group leads, the one that has waited longest (beyond two
    // weeks they count the same, and the one you train more often wins).
    const score = (m) => (state[m].need === 3 ? 100 : 0) + Math.min(14, state[m].days) + trained[m] / 1000;
    const byScore = (ms) => ms.slice().sort((a, b) => score(b) - score(a));
    const ready = byScore(MUSCLES.filter(m => state[m] && state[m].state === 'rested' && has(m)));

    let muscles;
    if (pick) muscles = byScore(pick.filter(m => state[m] && has(m)));
    else if (!ready.length) muscles = [];
    else {
      const lead = ready[0];
      const often = (m) => (together[lead]?.[m] || 0) / trained[lead];
      muscles = [lead, ...ready.slice(1).filter(m => often(m) >= 0.3).sort((a, b) => often(b) - often(a)).slice(0, 2)];
      for (const m of ready) {
        if (list.filter(s => muscles.includes(s.muscle)).length >= 3) break;
        if (!muscles.includes(m)) muscles.push(m);
      }
    }
    // Up to five exercises for one muscle, otherwise three for the lead and
    // two for each other: the ones you usually do on the lead's days first
    // (curls on back day, pushdowns on chest day).
    const paired = (s) => (s.with[muscles[0]] || 0) / s.n;
    // In the order you usually do them; anything from another day goes last.
    const order = (s) => s.place / s.n + (s.muscle === muscles[0] || paired(s) >= 0.3 ? 0 : 100 * (1 + muscles.indexOf(s.muscle)));
    const exercises = muscles.flatMap((m, i) => list.filter(s => s.muscle === m)
      .sort((a, b) => (i ? paired(b) * b.uses - paired(a) * a.uses : 0) || b.uses - a.uses || (a.last < b.last ? 1 : -1))
      .slice(0, muscles.length === 1 ? 5 : i ? 2 : 3)
      .filter((s, k, top) => !i || paired(s) >= 0.3 || paired(top[0]) < 0.3))
      .sort((a, b) => order(a) - order(b))
      .map(({ name, muscle }) => ({ name, muscle }));
    return { rest: state, muscles, exercises, options: MUSCLES.filter(m => state[m] && has(m)) };
  }

  // ---------------- plateaus ----------------
  // A session beats the record if its best set is stronger (by estimated
  // one-rep max, or reps when there's no weight), or if you got more total
  // reps at the same top weight. So 8·8·7 → 8·8·8 counts as progress.
  const STUCK_AFTER = 4, LONG_BREAK = 28, CURRENT = 21;
  function measure(sets) {
    const list = sets.map(s => ({ reps: Number(s.reps) || 0, weight: Number(s.weight) || 0 })).filter(s => s.reps);
    if (!list.length) return null;
    const top = Math.max(...list.map(s => s.weight));
    const atTop = list.filter(s => s.weight === top);
    return {
      top, total: atTop.reduce((n, s) => n + s.reps, 0), reps: Math.max(...atTop.map(s => s.reps)),
      est: Math.max(...list.map(s => (top ? s.weight * (1 + (Math.min(s.reps, 15) - 1) / 30) : s.reps))),
    };
  }
  // { exercise: { sessions, top, reps, est } } for lifts that haven't moved
  // in the last four or more sessions. `since` = { exercise: date } makes it
  // start counting afresh after that day (you changed something, or said
  // "not now"). Planned light days, easy days and long breaks don't count against you.
  function plateaus(workouts, { today, since = {} }) {
    const run = {};
    const byDate = workouts.filter(w => w.date <= today).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0)));
    for (const w of byDate) for (const ex of w.exercises) {
      if (ex.target === 'light' || ex.easy || (since[ex.name] && w.date <= since[ex.name])) continue;
      const m = measure(ex.sets);
      if (!m) continue;
      const r = run[ex.name];
      if (!r || dayDiff(r.last, w.date) > LONG_BREAK) { run[ex.name] = { best: m, sessions: 0, last: w.date }; continue; }
      const b = r.best, stronger = m.est > b.est * 1.001, more = m.top === b.top && m.total > b.total;
      if (stronger || more) { r.best = m; r.sessions = 0; } else r.sessions++;
      r.last = w.date;
    }
    return Object.fromEntries(Object.entries(run)
      .filter(([, r]) => r.sessions >= STUCK_AFTER && dayDiff(r.last, today) <= CURRENT)
      .map(([name, r]) => [name, { sessions: r.sessions, top: r.best.top, reps: r.best.reps, est: r.best.est }]));
  }

  // Two ways out, as ready-to-use sets: an easier day (about 15% less), or
  // a different rep range at a weight that fits it.
  function shakeUps(p, lastSets, step) {
    const sets = lastSets.map(s => ({ reps: Number(s.reps) || 0, weight: Number(s.weight) || 0 })).filter(s => s.reps);
    if (!sets.length) return [];
    const down = (w) => Math.max(step, Math.floor(w / step + 1e-6) * step);
    if (!p.top) {
      const fewer = Math.max(1, Math.round(p.reps * 0.7));
      return [
        { kind: 'light', title: 'Easier day', sets: sets.map(s => ({ reps: Math.max(1, Math.round(s.reps * 0.7)), weight: s.weight })) },
        { kind: 'range', title: 'One more set', sets: [...sets, 0].map(() => ({ reps: fewer, weight: 0 })) },
      ];
    }
    const reps = p.reps >= 10 ? 6 : 12;
    const fits = down(p.est / (1 + (reps - 1) / 30) * 0.93);
    const weight = reps === 6 ? Math.max(fits, down(p.top) + step) : Math.min(fits, Math.max(step, down(p.top) - step));
    return [
      { kind: 'light', title: 'Lighter day', sets: sets.map(s => {
        const weight = s.weight ? Math.min(s.weight, down(s.weight * 0.85)) : 0;
        return { reps: weight === s.weight ? Math.max(1, Math.round(s.reps * 0.7)) : s.reps, weight }; // can't go lighter: fewer reps
      }) },
      { kind: 'range', title: reps === 6 ? 'Heavy sixes' : 'Sets of 12', sets: sets.map(() => ({ reps, weight })) },
    ];
  }

  return { rest, suggest, plateaus, shakeUps };
})();
