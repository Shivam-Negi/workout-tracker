/* ==================================================================
   coach.js — reads your log and suggests what to do next.

   No DOM and no Store access: app.js passes the finished workouts in.
     Coach.rest(workouts, opts)    → how rested each muscle group is
     Coach.suggest(workouts, opts) → a workout from your own exercises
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

  return { rest, suggest };
})();
