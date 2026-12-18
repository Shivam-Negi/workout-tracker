/* ==================================================================
   game.js — the playful layer on top of your log: the weekly boss and
   the race against your ghost (the last time you did this workout).

   Results aren't stored. They're worked out from the workouts you
   already have, so they survive backups, edits and undo, and a
   missed week never takes anything away.

   No DOM and no Store access: app.js passes the workouts in.
     Game.ledger(workouts, opts) → what each workout was worth
     Game.boss(workouts, opts)   → this week's fight + your collection
     Game.fight(workouts, id, opts) → one workout's part in its fight
     Game.race(workouts, w, opts) → you against last time, set for set
     Game.bossSVG(id, { ko })    → the drawing
   opts = { now, goal, unit: 'kg'|'lb', beats(set, prev), weekKey(date),
            since: first week that counts for the collection }
================================================================== */
const Game = (() => {
  const KG_PER_LB = 1 / 2.20462;

  // ---------------- what a set is worth ----------------
  // reps × weight. A set without a weight (pull-ups, push-ups) counts as
  // half your body weight per rep, up to 30 reps, so a 60-second plank
  // logged as "60" doesn't outweigh a deadlift.
  const isEmpty = (s) => !(s.reps || s.weight);
  function setLoad(s, bodyweight) {
    const reps = Number(s.reps) || 0, weight = Number(s.weight) || 0;
    if (weight > 0) return Math.max(1, reps) * weight;
    return Math.min(30, reps) * bodyweight / 2;
  }
  const fallbackBw = (unit) => (unit === 'lb' ? 155 : 70);

  const inOrder = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.createdAt || 0) - (b.createdAt || 0));

  // One pass over the log, oldest first. In a workout that's still going,
  // only ticked sets count; in a finished one, every set does.
  const CRIT = 1.5;
  function ledger(workouts, { beats, unit }) {
    const last = {};                 // exercise → its sets last time
    let bw = fallbackBw(unit);
    return workouts.slice().sort(inOrder).map(w => {
      if (Number(w.bodyweight) > 0) bw = Number(w.bodyweight);
      let volume = 0, damage = 0, crits = 0;
      const now = {};
      for (const ex of w.exercises) {
        const prev = last[ex.name];
        ex.sets.forEach((s, i) => {
          if (isEmpty(s) || (!w.done && !s.done)) return;
          const load = setLoad(s, bw);
          const crit = beats(s, prev && prev[i]);
          volume += load;
          damage += crit ? load * CRIT : load;
          if (crit) crits++;
        });
        // A planned light day or an easy day isn't the one to beat next time.
        if (!now[ex.name] && ex.target !== 'light' && !ex.easy) now[ex.name] = ex.sets.filter(s => !isEmpty(s));
      }
      if (w.done) Object.assign(last, now);
      return { id: w.id, date: w.date, done: !!w.done, volume: Math.round(volume), damage: Math.round(damage), crits };
    });
  }

  // ---------------- the weekly boss ----------------
  const dayMs = 86400e3;
  const toDate = (ymd) => new Date(ymd + 'T00:00:00');
  // Whole weeks between two Mondays (rounded, so daylight saving can't skew it).
  const weeksBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / (7 * dayMs));
  const bossFor = (key) => {
    const n = weeksBetween('2026-01-05', key);
    return BOSSES[((n % BOSSES.length) + BOSSES.length) % BOSSES.length];
  };

  function byWeek(entries, weekKey) {
    const weeks = {};
    for (const e of entries) {
      const k = weekKey(toDate(e.date));
      const wk = weeks[k] ||= { key: k, volume: 0, damage: 0, crits: 0, entries: [] };
      wk.volume += e.volume; wk.damage += e.damage; wk.crits += e.crits;
      wk.entries.push(e);
    }
    return weeks;
  }

  // Health = your average week over the last four weeks you trained, so a
  // normal week plus a few critical hits wins. Coming back after two
  // months off: a gentler boss. No history yet: a starter boss.
  function hpFor(key, weeks, { goal, unit }) {
    const before = Object.keys(weeks).filter(k => k < key && weeks[k].volume > 0).sort();
    const recent = before.filter(k => weeksBetween(k, key) <= 8).slice(-4);
    const avg = (keys) => keys.reduce((n, k) => n + weeks[k].volume, 0) / keys.length;
    const hp = recent.length ? avg(recent)
      : before.length ? avg(before.slice(-4)) * 0.6
      : (goal || 3) * 2000 * (unit === 'lb' ? 2.2 : 1);
    return Math.max(500, Math.round(hp / 50) * 50);
  }

  // Every boss beaten since the game began: [{ key: 'the week', boss }].
  function wins(workouts, opts) {
    const weeks = byWeek(ledger(workouts, opts), opts.weekKey);
    return Object.keys(weeks).sort()
      .filter(k => !(opts.since && k < opts.since) && weeks[k].damage >= hpFor(k, weeks, opts))
      .map(k => ({ key: k, boss: bossFor(k) }));
  }

  function boss(workouts, opts) {
    const weeks = byWeek(ledger(workouts, opts), opts.weekKey);
    const key = opts.weekKey(opts.now);
    const result = (k) => {
      const hp = hpFor(k, weeks, opts), wk = weeks[k] || { damage: 0, crits: 0, entries: [] };
      return { key: k, boss: bossFor(k), hp, damage: wk.damage, crits: wk.crits, entries: wk.entries,
               left: Math.max(0, hp - wk.damage), defeated: wk.damage >= hp };
    };
    const cur = result(key);
    const collection = {};           // boss id → times beaten, since the game began
    for (const w of wins(workouts, opts)) collection[w.boss.id] = (collection[w.boss.id] || 0) + 1;
    const dow = (opts.now.getDay() + 6) % 7; // 0 = Monday
    return { ...cur, daysLeft: 6 - dow, collection };
  }

  // One workout's share of its week's fight, and whether it landed the
  // finishing blow.
  function fight(workouts, id, opts) {
    const weeks = byWeek(ledger(workouts, opts), opts.weekKey);
    const wk = Object.values(weeks).find(w => w.entries.some(e => e.id === id));
    if (!wk) return null;
    const hp = hpFor(wk.key, weeks, opts);
    let sum = 0;
    for (const e of wk.entries) {
      const before = sum;
      sum += e.damage;
      if (e.id === id) return { key: wk.key, boss: bossFor(wk.key), hp, damage: e.damage, crits: e.crits,
                                left: Math.max(0, hp - sum), finisher: before < hp && sum >= hp };
    }
    return null;
  }

  // ---------------- the ghost race ----------------
  // Who to race: the last time you did this routine, else a workout with
  // the same name, else the latest one sharing at least half of today's
  // exercises. Once you've ticked a set, app.js locks it in as w.ghostId.
  function pickGhost(workouts, w) {
    const names = [...new Set(w.exercises.map(ex => ex.name))];
    if (!names.length) return null;
    const past = workouts
      // An easy day (detailed tracking) is never the ghost.
      .filter(x => x.done && !x.easy && x.id !== w.id && inOrder(x, w) < 0 && x.exercises.some(ex => ex.sets.some(s => !isEmpty(s))))
      .sort(inOrder).reverse();
    const title = (x) => (x.name || '').trim().toLowerCase();
    return past.find(x => x.id === w.ghostId)
      || (w.routineId && past.find(x => x.routineId === w.routineId))
      || (title(w) && past.find(x => title(x) === title(w)))
      || past.find(x => names.filter(n => x.exercises.some(ex => ex.name === n)).length >= names.length / 2)
      || null;
  }
  // you = what you've lifted; ghost = the same sets last time; total = the
  // ghost's whole workout (the finish line). Both use today's body weight,
  // so a pull-up is worth the same on either side.
  function race(workouts, w, { unit }) {
    const g = pickGhost(workouts, w);
    if (!g) return null;
    const bw = Number(w.bodyweight) || Number(g.bodyweight) || fallbackBw(unit);
    const load = (s) => (s && !isEmpty(s) ? setLoad(s, bw) : 0);
    const total = g.exercises.reduce((n, ex) => n + ex.sets.reduce((m, s) => m + load(s), 0), 0);
    if (!total) return null;
    let you = 0, ghost = 0;
    for (const ex of w.exercises) {
      const same = g.exercises.find(x => x.name === ex.name);
      ex.sets.forEach((s, i) => {
        if (isEmpty(s) || (!w.done && !s.done)) return;
        you += load(s);
        ghost += load(same && same.sets[i]);
      });
    }
    return { against: { id: g.id, date: g.date, name: (g.name || '').trim() }, you, ghost, total, lead: you - ghost };
  }

  // ---------------- the monsters ----------------
  // Original drawings, viewBox 0 0 120 110. Each has open eyes (.m-eyes)
  // and knocked-out eyes (.m-ko); CSS shows one or the other.
  function eyes(lx, rx, y, r, { brow = true, lid = '' } = {}) {
    const one = (x, dir) => `<circle cx="${x}" cy="${y}" r="${r}" fill="#fff"/><circle cx="${x + dir}" cy="${y + 1}" r="${r * 0.48}" fill="#1b1e2b"/>
      ${lid ? `<path d="M${x - r - 1} ${y} A${r + 1} ${r + 1} 0 0 1 ${x + r + 1} ${y} Z" fill="${lid}"/>` : ''}`;
    const x = (cx) => `<path d="M${cx - r * 0.7} ${y - r * 0.7} l${r * 1.4} ${r * 1.4} m0 ${-r * 1.4} l${-r * 1.4} ${r * 1.4}"/>`;
    return `<g class="m-eyes">${one(lx, 1)}${one(rx, -1)}
        ${brow ? `<path d="M${lx - r} ${y - r - 4} L${lx + r} ${y - r + 0.5} M${rx + r} ${y - r - 4} L${rx - r} ${y - r + 0.5}" stroke="#1b1e2b" stroke-width="2.6" stroke-linecap="round"/>` : ''}</g>
      <g class="m-ko" fill="none" stroke="#1b1e2b" stroke-width="3" stroke-linecap="round">${x(lx)}${x(rx)}</g>`;
  }
  const fangs = (x, y, w) => `<path d="M${x - w} ${y} Q${x} ${y + w * 0.9} ${x + w} ${y} Z" fill="#4a1526"/>
    <path d="M${x - w * 0.62} ${y + 0.5} l2.6 5 l2.6 -4.2 Z M${x + w * 0.62} ${y + 0.5} l-2.6 5 l-2.6 -4.2 Z" fill="#fff"/>`;

  const BOSSES = [
    { id: 'snoozard', name: 'Snoozard', line: 'Guardian of the snooze button. Five more minutes… forever.', color: '#2fb5a0', art: `
      <path d="M86 84 Q112 88 110 66 Q104 78 88 72 Z" fill="#23907f"/>
      <path d="M60 24 Q94 24 94 66 Q94 100 60 100 Q26 100 26 66 Q26 24 60 24 Z" fill="#2fb5a0"/>
      <path d="M60 60 Q80 60 80 80 Q80 98 60 98 Q40 98 40 80 Q40 60 60 60 Z" fill="#c5f3e8"/>
      <path d="M30 40 Q34 10 66 10 Q88 12 104 30 Q92 26 88 38 Q60 26 30 40 Z" fill="#6d7cff"/>
      <circle cx="104" cy="32" r="6" fill="#fff"/><path d="M29 41 Q60 26 90 40 L88 46 Q60 33 31 47 Z" fill="#fff"/>
      ${eyes(47, 73, 55, 7.5, { brow: false, lid: '#23907f' })}
      <path d="M48 73 Q60 80 72 73" fill="none" stroke="#14564c" stroke-width="3" stroke-linecap="round"/>
      <ellipse cx="42" cy="101" rx="10" ry="5" fill="#23907f"/><ellipse cx="78" cy="101" rx="10" ry="5" fill="#23907f"/>` },
    { id: 'kraken', name: 'Couch Kraken', line: 'Eight arms, and every one is reaching for the remote.', color: '#9b5de5', art: `
      <path d="M28 72 Q6 78 10 98 Q18 104 22 92 Q26 84 38 86 Z M92 72 Q114 78 110 98 Q102 104 98 92 Q94 84 82 86 Z" fill="#7a3fc4"/>
      <path d="M38 78 Q26 104 40 106 Q50 106 50 88 Z M82 78 Q94 104 80 106 Q70 106 70 88 Z M54 84 Q52 108 60 108 Q68 108 66 84 Z" fill="#7a3fc4"/>
      <path d="M60 10 Q98 12 94 56 Q92 90 60 90 Q28 90 26 56 Q22 12 60 10 Z" fill="#9b5de5"/>
      <circle cx="42" cy="28" r="5" fill="#c9a4f5"/><circle cx="80" cy="34" r="3.6" fill="#c9a4f5"/><circle cx="56" cy="20" r="3" fill="#c9a4f5"/>
      <g transform="rotate(-18 14 88)"><rect x="5" y="72" width="11" height="24" rx="3" fill="#23262f"/><circle cx="10.500" cy="78" r="2" fill="#ff5c5c"/><circle cx="10.500" cy="85" r="1.400" fill="#9aa4b2"/><circle cx="10.500" cy="90" r="1.400" fill="#9aa4b2"/></g>
      ${eyes(46, 74, 52, 9)}${fangs(60, 68, 11)}` },
    { id: 'golem', name: 'Dough Golem', line: 'Baked from every “I’ll start on Monday”.', color: '#d99a4e', art: `
      <rect x="10" y="50" width="22" height="36" rx="11" fill="#c08138"/><rect x="88" y="50" width="22" height="36" rx="11" fill="#c08138"/>
      <rect x="36" y="86" width="19" height="20" rx="8" fill="#c08138"/><rect x="65" y="86" width="19" height="20" rx="8" fill="#c08138"/>
      <rect x="26" y="18" width="68" height="76" rx="24" fill="#d99a4e"/>
      <path d="M26 42 Q26 18 50 18 H70 Q94 18 94 42 Q88 54 80 44 Q72 34 66 48 Q58 60 50 46 Q42 34 36 48 Q30 54 26 42 Z" fill="#ff8fb3"/>
      <g stroke-width="3" stroke-linecap="round"><path d="M40 27 l4 3" stroke="#fff"/><path d="M56 25 l-3 4" stroke="#4f8cff"/><path d="M70 27 l5 1" stroke="#ffe066"/><path d="M84 35 l-2 4" stroke="#35c98a"/><path d="M62 35 l4 2" stroke="#fff"/></g>
      ${eyes(46, 74, 62, 7)}<path d="M48 79 H72" stroke="#6e431a" stroke-width="4" stroke-linecap="round"/>` },
    { id: 'yeti', name: 'Procrasti-Yeti', line: 'Wants to fight you. Tomorrow. Probably.', color: '#8fb8e8', art: `
      <path d="M32 26 Q18 22 18 6 Q30 8 40 20 Z M88 26 Q102 22 102 6 Q90 8 80 20 Z" fill="#6b5b4a"/>
      <path d="M60 14 L70 20 L82 18 L88 30 L100 38 L98 52 L106 64 L98 76 L98 90 L84 94 L74 104 L60 99 L46 104 L36 94 L22 90 L22 76 L14 64 L22 52 L20 38 L32 30 L38 18 L50 20 Z" fill="#eef5fd"/>
      <path d="M60 34 Q84 34 84 56 Q84 78 60 78 Q36 78 36 56 Q36 34 60 34 Z" fill="#8fb8e8"/>
      ${eyes(49, 71, 52, 7)}<path d="M50 67 Q60 61 70 67" fill="none" stroke="#27466e" stroke-width="3" stroke-linecap="round"/>
      <path d="M54 66 l2 6 l3 -7 Z" fill="#fff"/>` },
    { id: 'bat', name: 'Doubt Bat', line: 'Whispers “are you sure you can lift that?”', color: '#5a5f8c', art: `
      <g class="m-wings"><path d="M38 50 Q18 22 2 34 Q8 44 4 56 Q14 52 18 64 Q26 58 30 72 Q34 64 42 66 Z" fill="#454a75"/>
      <path d="M82 50 Q102 22 118 34 Q112 44 116 56 Q106 52 102 64 Q94 58 90 72 Q86 64 78 66 Z" fill="#454a75"/></g>
      <path d="M38 34 L34 8 L52 24 Z M82 34 L86 8 L68 24 Z" fill="#5a5f8c"/><path d="M40 28 L38 15 L47 24 Z M80 28 L82 15 L73 24 Z" fill="#ff9ab8"/>
      <path d="M60 20 Q90 20 88 56 Q86 92 60 92 Q34 92 32 56 Q30 20 60 20 Z" fill="#5a5f8c"/>
      <path d="M60 62 Q74 62 73 76 Q70 90 60 90 Q50 90 47 76 Q46 62 60 62 Z" fill="#7f85b8"/>
      ${eyes(48, 72, 46, 9)}${fangs(60, 62, 9)}
      <path d="M50 91 l-3 8 M54 92 v8 M70 91 l3 8 M66 92 v8" stroke="#343858" stroke-width="3" stroke-linecap="round"/>` },
    { id: 'blob', name: 'Lactic Blob', line: 'Shows up two days late and makes stairs impossible.', color: '#a7cf3a', art: `
      <path d="M14 98 Q8 84 24 78 Q22 40 44 30 Q54 8 70 24 Q98 30 96 70 Q114 80 106 98 Q60 108 14 98 Z" fill="#a7cf3a"/>
      <path d="M36 50 Q38 38 48 34" fill="none" stroke="#e3f6a6" stroke-width="5" stroke-linecap="round"/>
      <circle cx="84" cy="80" r="6" fill="#c9e776"/><circle cx="30" cy="88" r="4.500" fill="#c9e776"/><circle cx="74" cy="91" r="3.500" fill="#c9e776"/>
      <circle class="m-bubble" cx="92" cy="18" r="5" fill="#a7cf3a"/><circle class="m-bubble" cx="28" cy="22" r="3.600" fill="#a7cf3a"/>
      ${eyes(48, 76, 56, 8.5)}<path d="M46 74 Q54 68 62 75 Q70 82 78 73" fill="none" stroke="#4e6412" stroke-width="3.500" stroke-linecap="round"/>` },
    { id: 'troll', name: 'Plateau Troll', line: 'Flat head, flat progress. Hates it when you add a rep.', color: '#7c8798', art: `
      <path d="M18 60 Q4 70 12 92 Q22 98 28 86 L32 64 Z M102 60 Q116 70 108 92 Q98 98 92 86 L88 64 Z" fill="#66707f"/>
      <path d="M26 24 H94 Q100 60 92 96 Q60 106 28 96 Q20 60 26 24 Z" fill="#7c8798"/>
      <path d="M20 20 Q20 12 30 12 H90 Q100 12 100 20 Q98 32 90 27 Q84 38 76 28 Q68 34 62 28 Q52 38 46 27 Q36 34 32 27 Q20 32 20 20 Z" fill="#5fa854"/>
      <path d="M74 12 q2 -8 8 -8 M78 12 q5 -3 9 0" stroke="#5fa854" stroke-width="3" fill="none" stroke-linecap="round"/>
      <path d="M36 84 l8 6 l-4 7 M86 40 l-5 6 l5 5" stroke="#566070" stroke-width="2.500" fill="none" stroke-linecap="round"/>
      ${eyes(46, 74, 50, 7)}<path d="M42 72 H78" stroke="#3a424f" stroke-width="4" stroke-linecap="round"/>
      <path d="M48 72 l3 -9 l5 9 Z M72 72 l-3 -9 l-5 9 Z" fill="#f4efe0"/>` },
    { id: 'imp', name: 'Excuse Imp', line: 'Carries a list: too tired, too busy, too rainy…', color: '#e5574f', art: `
      <path d="M86 82 Q112 92 108 62 L114 66 L108 52 L100 64 L105 63 Q106 80 88 74 Z" fill="#b93a34"/>
      <path d="M36 32 Q24 22 28 4 Q42 12 48 26 Z M84 32 Q96 22 92 4 Q78 12 72 26 Z" fill="#f3d9a4"/>
      <path d="M60 22 Q94 22 92 60 Q90 96 60 96 Q30 96 28 60 Q26 22 60 22 Z" fill="#e5574f"/>
      <path d="M60 66 Q76 66 75 80 Q72 94 60 94 Q48 94 45 80 Q44 66 60 66 Z" fill="#f59b8f"/>
      ${eyes(47, 73, 48, 8)}${fangs(60, 62, 10)}
      <g transform="rotate(-10 20 80)"><rect x="6" y="62" width="24" height="34" rx="2" fill="#fbf4df"/><path d="M10 70 h16 M10 76 h12 M10 82 h16 M10 88 h9" stroke="#b7a988" stroke-width="2"/></g>
      <circle cx="30" cy="80" r="6" fill="#b93a34"/><ellipse cx="46" cy="99" rx="9" ry="5" fill="#b93a34"/><ellipse cx="74" cy="99" rx="9" ry="5" fill="#b93a34"/>` },
  ];

  const bossSVG = (id, { ko = false, cls = '' } = {}) => {
    const b = BOSSES.find(x => x.id === id);
    return `<svg class="boss-svg ${ko ? 'ko' : ''} ${cls}" viewBox="0 0 120 110" aria-hidden="true"><g class="m-all">${b.art}</g></svg>`;
  };

  return { ledger, boss, wins, fight, race, bossSVG, BOSSES, KG_PER_LB };
})();
