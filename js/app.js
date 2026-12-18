/* ==================================================================
   app.js — the UI. Vanilla JS, no framework.

   Pattern: one <main id="app"> container. Each "view" is a function
   that returns an HTML string. render() swaps the container's content
   and we wire up events after. This is a hand-rolled mini-SPA so you
   can see exactly how a framework would do it under the hood.
================================================================== */
(() => {
  const app = document.getElementById('app');
  const title = document.getElementById('view-title');
  const tabs = [...document.querySelectorAll('.tab')];

  let currentView = 'today';

  // ---------- helpers ----------
  const esc = (s) => String(s).replace(/[&<>"']/g, c =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
  const unitLabel = () => Store.getSettings().unit === 'lb' ? 'lb' : 'kg';

  // ---------- muscle groups ----------
  const MUSCLES = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core', 'Other'];
  const MUSCLE_COLOR = {
    Chest: '#ff6b6b', Back: '#4f8cff', Shoulders: '#ffb020',
    Arms: '#c14fff', Legs: '#35c98a', Core: '#e6c84f', Other: '#8a94a6',
  };
  const muscleColor = (m) => MUSCLE_COLOR[m] || MUSCLE_COLOR.Other;
  // Accent colours offered in Settings (the first is the default).
  const ACCENTS = ['#4f8cff', '#8b5cf6', '#ec4899', '#f97316', '#14b8a6', '#22c55e'];
  const muscleDot = (m) => `<span class="mdot" style="background:${muscleColor(m)}"></span>`;
  // Muscle of a logged exercise: its own tag, else looked up from the template.
  const exMuscle = (ex) => ex.muscle || (Store.findExercise(ex.name)?.muscle) || 'Other';

  function fmtDate(iso) {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  function workoutSummary(w) {
    const exCount = w.exercises.length;
    const setCount = w.exercises.reduce((n, ex) => n + ex.sets.length, 0);
    return `${exCount} exercise${exCount !== 1 ? 's' : ''} · ${setCount} set${setCount !== 1 ? 's' : ''}`;
  }
  // 754000 → "12:34", 4000000 → "1:06:40"
  function fmtClock(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), sec = t % 60;
    const pad = (n) => String(n).padStart(2, '0');
    return h ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
  }
  // How long a finished live workout took, in ms (null if unknown or implausible).
  function workoutDuration(w) {
    if (!w.startedAt || !w.finishedAt) return null;
    const d = w.finishedAt - w.startedAt;
    return d > 0 && d < 6 * 3600e3 ? d : null;
  }
  const fmtMinutes = (ms) => {
    const m = Math.round(ms / 60000);
    return m < 1 ? '<1 min' : m >= 60 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${m} min`;
  };

  // Display title: the user's name if given, otherwise the formatted date.
  const workoutTitle = (w) => (w.name && w.name.trim()) ? w.name.trim() : fmtDate(w.date);

  // Motivational copy for empty FUTURE days. Deterministic per date so it
  // doesn't flicker on every re-render.
  const FUTURE_MSGS = [
    'A blank canvas. Show up and fill it. 💪',
    'Future you is built by what you do next. 🔥',
    'This day is yours to earn — plan the work. 🎯',
    'No reps logged yet, but it\'s all upside. 🚀',
    'Progress is just days like this, strung together. ⛓️',
    'The best time to train is already on the calendar. 📆',
    'Rest is earned. So is progress. Choose. 😤',
  ];
  const futureMessage = (dateStr) => FUTURE_MSGS[Number(dateStr.slice(-2)) % FUTURE_MSGS.length];

  // ---------- date / week math (for the weekly goal & charts) ----------
  // Build the week key from LOCAL date parts to avoid timezone drift.
  function ymdLocal(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  // Monday-anchored start of the week containing `d`.
  function startOfWeek(d) {
    const date = new Date(d);
    date.setHours(0, 0, 0, 0);
    const dow = (date.getDay() + 6) % 7; // 0 = Monday
    date.setDate(date.getDate() - dow);
    return date;
  }
  const weekKey = (dateLike) => ymdLocal(startOfWeek(dateLike));

  const finishedWorkouts = () => Store.getWorkouts().filter(w => w.done);

  function workoutsThisWeek() {
    const wk = weekKey(new Date());
    return finishedWorkouts().filter(w => weekKey(new Date(w.date + 'T00:00:00')) === wk).length;
  }

  // Personal records: for each exercise, is this workout's best weight
  // higher than the best from every finished workout BEFORE it?
  // (Date-aware so a past workout's recap shows the PRs it set back then.)
  const isBefore = (a, b) => a.date < b.date || (a.date === b.date && a.createdAt < b.createdAt);
  function detectPRs(workout) {
    const prev = {};
    for (const w of finishedWorkouts()) {
      if (w.id === workout.id || !isBefore(w, workout)) continue;
      for (const ex of w.exercises)
        for (const s of ex.sets)
          prev[ex.name] = Math.max(prev[ex.name] || 0, s.weight || 0);
    }
    const bestNow = {};
    for (const ex of workout.exercises)
      for (const s of ex.sets)
        bestNow[ex.name] = Math.max(bestNow[ex.name] || 0, s.weight || 0);
    return Object.entries(bestNow)
      // Only an exercise you've logged before can set a record.
      .filter(([name, w]) => w > 0 && prev[name] != null && w > prev[name])
      .map(([name, weight]) => ({ name, weight }));
  }

  // ---------- feedback: haptics + beep + confetti ----------
  function buzz(pattern) {
    if (navigator.vibrate) navigator.vibrate(pattern || 60);
  }
  let audioCtx;
  function beep() {
    try {
      audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.connect(g); g.connect(audioCtx.destination);
      o.type = 'sine'; o.frequency.value = 880;
      const t = audioCtx.currentTime;
      g.gain.setValueAtTime(0.001, t);
      g.gain.exponentialRampToValueAtTime(0.3, t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.4);
      o.start(t); o.stop(t + 0.4);
    } catch { /* audio not allowed yet — no problem */ }
  }
  function confetti() {
    const canvas = document.createElement('canvas');
    canvas.className = 'confetti-canvas';
    document.body.appendChild(canvas);
    const ctx = canvas.getContext('2d');
    const W = canvas.width = window.innerWidth;
    const H = canvas.height = window.innerHeight;
    const colors = ['#4f8cff', '#35c98a', '#ffcc4f', '#ff5c5c', '#c14fff'];
    const pieces = Array.from({ length: 130 }, () => ({
      x: Math.random() * W, y: -20 - Math.random() * H * 0.4,
      r: 6 + Math.random() * 7, c: colors[Math.floor(Math.random() * colors.length)],
      vy: 3 + Math.random() * 4, vx: -2 + Math.random() * 4,
      rot: Math.random() * 6, vr: -0.2 + Math.random() * 0.4,
    }));
    let frames = 0;
    (function anim() {
      frames++;
      ctx.clearRect(0, 0, W, H);
      for (const p of pieces) {
        p.x += p.vx; p.y += p.vy; p.rot += p.vr;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
        ctx.fillStyle = p.c; ctx.fillRect(-p.r / 2, -p.r / 2, p.r, p.r * 0.6);
        ctx.restore();
      }
      if (frames < 170) requestAnimationFrame(anim); else canvas.remove();
    })();
  }

  // ==================================================================
  //  UI atoms
  // ==================================================================
  function ring(pct) {
    const r = 42, c = 2 * Math.PI * r, off = c * (1 - clamp(pct, 0, 1));
    return `<svg class="ring" width="108" height="108" viewBox="0 0 108 108">
      <circle class="ring-track" cx="54" cy="54" r="${r}"></circle>
      <circle class="ring-fill" cx="54" cy="54" r="${r}"
              stroke-dasharray="${c.toFixed(1)}" stroke-dashoffset="${off.toFixed(1)}"></circle>
    </svg>`;
  }

  function dashboardCard() {
    const goal = Store.getSettings().weeklyGoal;
    const week = workoutsThisWeek();
    const total = finishedWorkouts().length;
    const bw = Store.lastBodyweight();
    const pct = goal ? week / goal : 0;
    const hit = goal && week >= goal;
    return `
      <div class="card dashboard">
        <div class="ring-wrap ${hit ? 'complete' : ''}">
          ${ring(pct)}
          <div class="ring-center">
            <div class="ring-num"><span data-count="${week}">${week}</span>/${goal}</div>
            <div class="ring-sub">${hit ? 'done! 🎉' : 'this week'}</div>
          </div>
        </div>
        <div class="dash-stats">
          <div class="stat"><div class="stat-num" data-count="${total}">${total}</div><div class="stat-lbl">total workouts</div></div>
          ${bw ? `<div class="stat"><div class="stat-num" data-count="${bw}">${bw}</div><div class="stat-lbl">body weight · ${unitLabel()}</div></div>` : ''}
        </div>
      </div>`;
  }

  // ---------- muscle heatmap ----------
  // Non-empty sets per muscle group (and per exercise) over the last `days`
  // days, including the workout in progress so the map lights up live.
  function muscleSetCounts(days = 7) {
    const from = new Date();
    from.setHours(0, 0, 0, 0);
    from.setDate(from.getDate() - (days - 1));
    const fromStr = ymdLocal(from);
    const counts = {}, byEx = {};
    for (const w of Store.getWorkouts()) {
      if (w.date < fromStr) continue;
      for (const ex of w.exercises) {
        const n = ex.sets.filter(s => s.reps || s.weight).length;
        if (!n) continue;
        const m = exMuscle(ex);
        counts[m] = (counts[m] || 0) + n;
        byEx[m] ||= {};
        byEx[m][ex.name] = (byEx[m][ex.name] || 0) + n;
      }
    }
    return { counts, byEx };
  }

  function muscleCardInner() {
    const { counts, byEx } = muscleSetCounts(7);
    const resting = bodyMode === 'rest';
    const rest = Coach.rest(finishedWorkouts(), coachOpts());
    const restColors = Object.fromEntries(Object.entries(rest).map(([m, r]) => [m, REST_COLOR[r.state]]));
    const restShade = Object.fromEntries(Object.keys(rest).map(m => [m, 12]));
    const days = (r) => !r ? '–' : r.days === 0 ? 'today' : `${r.days}d`;
    const legend = MUSCLES.filter(m => m !== 'Other' || counts.Other).map(m => `
      <button class="bm-chip ${m === bodySelected ? 'sel' : ''} ${counts[m] ? '' : 'zero'}" data-action="body-muscle" data-muscle="${m}">
        ${resting ? `<i class="mdot" style="background:${restColors[m] || 'var(--border)'}"></i>` : muscleDot(m)}<span>${m}</span><b>${resting ? days(rest[m]) : counts[m] || 0}</b>
      </button>`).join('');
    let detail = '';
    if (bodySelected) {
      const list = Object.entries(byEx[bodySelected] || {}).sort((a, b) => b[1] - a[1]);
      const train = Store.getActiveWorkout() && currentView === 'today'
        ? `<button class="btn ghost" data-action="train-muscle" data-muscle="${bodySelected}">＋ Add a ${bodySelected.toLowerCase()} exercise</button>` : '';
      detail = `
        <div class="bm-detail">
          <div class="bm-detail-head">${muscleDot(bodySelected)}<strong>${bodySelected}</strong>
            <span class="muted">· ${counts[bodySelected] || 0} sets in 7 days</span></div>
          ${rest[bodySelected] ? `<p class="bm-rest"><i class="mdot" style="background:${restColors[bodySelected]}"></i>Last trained ${agoText(rest[bodySelected].days)}, ${REST_WORD[rest[bodySelected].state]}</p>` : ''}
          ${list.length
            ? list.map(([name, n]) => `<div class="bm-ex"><span>${esc(name)}</span><span class="muted">${n} set${n !== 1 ? 's' : ''}</span></div>`).join('')
            : `<p class="muted" style="margin:6px 0 0; font-size:13px">Not trained in the last 7 days.</p>`}
          ${train}
        </div>`;
    }
    return `
      <div class="row spread"><h2 style="margin:0">Muscles</h2>
        <div class="seg-group bm-mode">
          <button class="seg ${resting ? '' : 'on'}" data-action="body-mode" data-mode="sets">7 days</button>
          <button class="seg ${resting ? 'on' : ''}" data-action="body-mode" data-mode="rest">Rested</button>
        </div></div>
      ${BodyMap.svg({ counts: resting ? restShade : counts, colors: resting ? { ...MUSCLE_COLOR, ...restColors } : MUSCLE_COLOR, selected: bodySelected })}
      ${resting ? `<div class="rest-key">${Object.keys(REST_COLOR).map(k => `<span><i class="mdot" style="background:${REST_COLOR[k]}"></i>${REST_WORD[k]}</span>`).join('')}</div>` : ''}
      <div class="bm-legend">${legend}</div>
      ${detail}`;
  }
  const muscleCard = () => finishedWorkouts().length || Store.getActiveWorkout()
    ? `<div class="card" id="muscle-card">${muscleCardInner()}</div>` : '';

  // ==================================================================
  //  SHARED EDITOR  — the editable exercise/set list.
  //  Used by BOTH the Today (active) view and the Edit-past-workout
  //  view, so logging and editing feel identical. All the data-action
  //  handlers operate on editableWorkout() (active OR the one being
  //  edited), so this markup doesn't care which workout it's editing.
  // ==================================================================
  // ---------- "last time" lookup ----------
  // The most recent other finished workout (on or before this one's date)
  // that included this exercise, with its non-empty sets.
  function lastTimeFor(name, workout, pool) {
    let best = null;
    for (const w of pool) {
      if (w.id === workout.id || w.date > workout.date) continue;
      const ex = w.exercises.find(e => e.name === name);
      if (!ex || isEasy(ex)) continue; // a planned light day or an easy day isn't the one to beat
      if (!best || w.date > best.w.date || (w.date === best.w.date && w.createdAt > best.w.createdAt)) best = { w, ex };
    }
    if (!best) return null;
    return { date: best.w.date, sets: best.ex.sets.filter(s => s.reps || s.weight), note: best.ex.note || '', pos: best.w.exercises.indexOf(best.ex) + 1, w: best.w, ex: best.ex };
  }
  const weightStep = () => unitLabel() === 'lb' ? 5 : 2.5;

  // ---------- Detailed tracking (Settings, off by default) ----------
  // Easy days, exercise order and time per exercise, for people who want
  // the extra detail. Off, the app looks exactly as it always has.
  const detailOn = () => !!Store.getSettings().detailed;
  // An easy exercise is never the one to beat: suggestions, the ghost and
  // plateaus all look past it to your last normal session. The plateau
  // alert's "lighter day" (target 'light') works the same way.
  const isEasy = (ex) => !!ex.easy || ex.target === 'light';
  // About 88% of last time's weight, rounded down to a plate step. Sets
  // without a weight get fewer reps instead.
  function easySets(last) {
    const step = weightStep();
    return last.sets.map(s => {
      const w = Number(s.weight) || 0, r = Number(s.reps) || 0;
      return w > 0 ? { reps: s.reps, weight: Math.max(step, Math.floor(w * 0.88 / step) * step) } : { reps: r ? Math.max(1, Math.round(r * 0.75)) : s.reps, weight: s.weight };
    });
  }
  // Mark an exercise easy (or normal again). Sets you haven't ticked and
  // haven't changed move to the easier numbers, and back.
  function setEasy(workout, ex, on) {
    const last = lastTimeFor(ex.name, workout, finishedWorkouts());
    if (!!ex.easy === on) return;
    if (on) ex.easy = true; else delete ex.easy;
    if (workout.done || !last || !last.sets.length) return; // a past workout keeps the numbers you logged
    const from = on ? last.sets : easySets(last), to = on ? easySets(last) : last.sets;
    ex.sets.forEach((s, i) => {
      if (s.done || !from[i] || !to[i]) return;
      if (String(s.reps) === String(from[i].reps) && String(s.weight) === String(from[i].weight)) Object.assign(s, { reps: to[i].reps, weight: to[i].weight });
    });
  }
  function toggleEasy(workout, exIndex) {
    const ex = workout.exercises[exIndex];
    setEasy(workout, ex, !ex.easy);
    Store.upsertWorkout(workout);
    buzz(15);
    render();
    if (ex.easy && !workout.done) Buddy.react('cheer', pickOne(BUDDY_LINES.easy));
  }
  // The whole workout: every exercise in it, and any you add later.
  function toggleEasyDay(workout) {
    workout.easy = !workout.easy;
    if (!workout.easy) delete workout.easy;
    workout.exercises.forEach(ex => setEasy(workout, ex, !!workout.easy));
    Store.upsertWorkout(workout);
    buzz(15);
    render();
    if (workout.easy && !workout.done) Buddy.react('cheer', pickOne(BUDDY_LINES.easy));
  }
  const easyDaySwitch = (w) => !detailOn() ? '' : `
    <button class="easy-day ${w.easy ? 'on' : ''}" data-action="easy-day" aria-pressed="${!!w.easy}">
      <span class="ed-knob"></span><span><b>Easy day</b><small>${w.done ? (w.easy ? 'Next time compares with your last normal day' : 'Was this a lighter day? Turn this on')
        : w.easy ? 'Lighter numbers, and next time compares with your last normal day' : 'Taking it lighter today? Turn this on'}</small></span>
    </button>`;
  // ---------- Time per exercise ----------
  // Ticking a set in a live workout notes the time on it (set.at), whether
  // or not detailed tracking is on, so the history is there if you turn it
  // on later. Nothing to start or stop. Sets logged afterwards have no time.
  function stampSet(workout, set) {
    if (workout.done) return;
    if (set.done) set.at = Date.now(); else delete set.at;
  }
  const GAP_MAX = 15 * 60e3; // longer than this, you were away, not resting
  // { ms on the exercise, rest: average ms between sets, n: timed sets }, or null.
  function exTiming(w, ex) {
    const at = ex.sets.map(s => s.at).filter(isNum).sort((a, b) => a - b);
    if (!at.length) return null;
    const gaps = at.slice(1).map((t, i) => t - at[i]).filter(g => g >= 5e3 && g <= GAP_MAX);
    const rest = gaps.length ? gaps.reduce((a, g) => a + g, 0) / gaps.length : null;
    // It started when you ticked the set before it (any exercise), or when
    // the workout started. Without one nearby, allow one rest for the first set.
    const before = w.exercises.flatMap(e => e.sets.map(s => s.at)).filter(t => isNum(t) && t < at[0]);
    const start = Math.max(before.length ? Math.max(...before) : (w.startedAt || 0), at[0] - (rest || 3 * 60e3));
    const ms = at[at.length - 1] - Math.min(start, at[0]);
    return { ms, rest, n: at.length };
  }
  // 150000 → "2:30"
  const fmtRest = (ms) => { const t = Math.round(ms / 15e3) * 15; return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`; };
  const timingText = (t) => [t.ms >= 60e3 ? fmtMinutes(t.ms) : '', t.rest ? `rests about ${fmtRest(t.rest)}` : ''].filter(Boolean).join(' · ');
  // On the "Last" line: how long you rested between sets last time.
  function lastRest(last) {
    const t = detailOn() && exTiming(last.w, last.ex);
    return t && t.rest ? ` · rested ${fmtRest(t.rest)}` : '';
  }
  // 1 → "1st", 2 → "2nd", 12 → "12th"
  const ordinal = (n) => n + ((n % 100 >= 11 && n % 100 <= 13) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
  // What detailed tracking knows about one exercise in one workout, as
  // short phrases for History and chart tooltips.
  function sessionBits(w, i) {
    const ex = w.exercises[i];
    if (!ex) return [];
    const t = exTiming(w, ex);
    return [w.exercises.length > 1 ? `${ordinal(i + 1)} of ${w.exercises.length}` : '', isEasy(ex) ? 'easy' : '', t ? timingText(t) : ''].filter(Boolean);
  }
  // How much of an exercise you've logged: weight × reps, or just reps
  // when there's no weight. Compared over the same number of sets.
  function workDone(sets, n) {
    const ss = sets.filter(s => s.reps || s.weight).slice(0, n);
    const kg = ss.reduce((a, s) => a + (Number(s.reps) || 0) * (Number(s.weight) || 0), 0);
    return kg || ss.reduce((a, s) => a + (Number(s.reps) || 0), 0);
  }
  // Once an exercise is logged and came out lower than last time, the
  // reasons detailed tracking can see. Empty when it went fine.
  function lowerReasons(workout, ex, exIndex, last) {
    if (!last || !last.sets.length || isEasy(ex)) return [];
    const logged = (workout.done ? ex.sets.filter(s => s.reps || s.weight) : ex.sets.filter(s => s.done));
    if (!logged.length || workDone(logged, logged.length) >= workDone(last.sets, logged.length)) return [];
    const out = [];
    if (exIndex + 1 > last.pos) out.push(`you did it ${ordinal(exIndex + 1)} instead of ${ordinal(last.pos)}`);
    const now = exTiming(workout, ex), then = exTiming(last.w, last.ex);
    if (now && then && now.rest && then.rest && now.rest < then.rest * 0.75) out.push(`you rested about ${fmtRest(now.rest)} between sets, not ${fmtRest(then.rest)}`);
    return out;
  }
  // History: the same details, read-only.
  function histMeta(w, ex) {
    if (!detailOn()) return '';
    const bits = sessionBits(w, w.exercises.indexOf(ex));
    return bits.length ? `<div class="hist-meta">${bits.map(b => b === 'easy' ? '🌿 Easy' : b).join(' · ')}</div>` : '';
  }
  // The small line of details under an exercise's name.
  function exMeta(workout, ex, exIndex, last) {
    if (!detailOn()) return '';
    const pos = exIndex + 1, n = workout.exercises.length, now = workout.done ? 'this time' : 'today';
    const order = last && last.pos !== pos ? `${ordinal(pos)} ${now} · ${ordinal(last.pos)} last time`
      : last ? `${ordinal(pos)}, same as last time` : n > 1 ? `${ordinal(pos)} ${now}` : '';
    const why = lowerReasons(workout, ex, exIndex, last);
    const t = exTiming(workout, ex), tt = t && timingText(t);
    const bits = [order ? `<span class="ex-tag ${last && pos > last.pos ? 'later' : ''}">🔢 ${order}</span>` : '', `<button class="ex-tag easy-chip ${ex.easy ? 'on' : ''}" data-action="toggle-easy" data-ex="${exIndex}" aria-pressed="${!!ex.easy}">🌿 ${ex.easy ? 'Easy' : 'Normal'}</button>`,
      tt ? `<span class="ex-tag">⏱ ${tt}</span>` : ''];
    return `<div class="ex-meta">${bits.join('')}</div>${why.length ? `<div class="why-line">A bit less than last time, but ${why.join(', and ')}. That’s normal.</div>` : ''}${ex.easy && !workout.done ? '<div class="easy-note">Taking it easy. Next time you’ll be compared with your last normal session.</div>' : ''}`;
  }
  const isNum = (v) => typeof v === 'number' && !Number.isNaN(v);
  // Did this set beat the same-numbered set from last time?
  function beatsLast(set, prev) {
    if (!prev || !isNum(set.weight) || !isNum(set.reps)) return false;
    const pw = prev.weight || 0, pr = prev.reps || 0;
    return set.weight > pw || (set.weight === pw && set.reps > pr);
  }
  const fmtSet = (s) => `${s.reps || 0}×${s.weight || 0}`;

  // ---------- "Beat last time" targets ----------
  // Double progression: first bring every set up to your best set's reps,
  // then add weight. Two options are offered; the first is recommended.
  const roundW = (n) => Math.round(n * 100) / 100;
  function targetPlans(last) {
    const sets = (last ? last.sets : []).filter(s => Number(s.reps) > 0)
      .map(s => ({ reps: Number(s.reps), weight: Number(s.weight) || 0 }));
    if (!sets.length) return [];
    const step = weightStep(), u = unitLabel();
    const topW = Math.max(...sets.map(s => s.weight));
    const sameWeight = sets.every(s => s.weight === sets[0].weight);
    const bestReps = Math.max(...sets.map(s => s.reps));
    const allEven = sameWeight && sets.every(s => s.reps === bestReps);
    const plusRep = { kind: 'reps', title: '+1 rep', why: 'One more rep on every set', sets: sets.map(s => ({ reps: s.reps + 1, weight: s.weight })) };
    const fill = { kind: 'fill', title: `${bestReps} on all`, why: `Match your best set (${bestReps} reps) on every set`, sets: sets.map(s => ({ reps: bestReps, weight: s.weight })) };
    const plusW = topW > 0 ? { kind: 'weight', title: `+${step} ${u}`, why: `Add ${step} ${u}, same reps`, sets: sets.map(s => ({ reps: s.reps, weight: roundW(s.weight + step) })) } : null;
    let plans;
    if (sameWeight && !allEven) plans = [fill, plusW];      // finish the reps first
    else if (allEven) plans = [plusW || plusRep, plusW ? plusRep : null]; // earned more weight
    else plans = [plusRep, plusW];                           // pyramids / ramping sets
    return plans.filter(Boolean);
  }
  // "8×107.5 · 3 sets" when every set is the same; otherwise just the part
  // that changes: "9 · 9 · 7 reps" or "107.5 · 107.5 · 110 kg".
  function fmtPlan(p) {
    const sets = p.sets;
    const same = sets.every(s => s.reps === sets[0].reps && s.weight === sets[0].weight);
    if (same) return `${fmtSet(sets[0])}${sets[0].weight ? ' ' + unitLabel() : ''} · ${sets.length} set${sets.length > 1 ? 's' : ''}`;
    if (p.kind === 'light' && sets[0].weight && sets.every(s => s.weight === sets[0].weight)) return `${sets[0].weight} ${unitLabel()} · ${sets.length} sets`;
    return p.kind === 'weight' ? `${sets.map(s => s.weight).join(' · ')} ${unitLabel()}` : `${sets.map(s => s.reps).join(' · ')} reps`;
  }
  // The target chips under an exercise: only in the live workout, and only
  // until you start ticking that exercise's sets.
  function targetHTML(workout, ex, exIndex, last, stuck) {
    const active = Store.getActiveWorkout();
    if (!active || active.id !== workout.id || ex.sets.some(s => s.done) || ex.easy) return '';
    const plans = stuck && last ? shakeUpPlans(stuck, last) : targetPlans(last);
    if (!plans.length) return '';
    return `
      <div class="target ${stuck ? 'plateau' : ''}">
        ${stuck ? `<div class="row spread"><div class="target-label">🧱 ${stuckText(stuck)}</div>
          <button class="plateau-later" data-action="plateau-later" data-name="${esc(ex.name)}">Not now</button></div>
          <p class="plateau-why">Try a change today. Either one often gets a lift moving again.</p>`
          : '<div class="target-label">🎯 Beat last time</div>'}
        <div class="target-chips">
          ${plans.map((p, i) => `
            <button class="target-chip ${i === 0 ? 'rec' : ''} ${ex.target === p.kind ? 'on' : ''}" data-action="use-target" data-ex="${exIndex}" data-kind="${p.kind}" aria-label="${esc(p.why)}">
              <b>${esc(p.title)}</b><span>${esc(fmtPlan(p))}</span>
            </button>`).join('')}
        </div>
      </div>`;
  }
  // ---------- Plateaus ----------
  const findPlateaus = () => Coach.plateaus(finishedWorkouts(), { today: ymdLocal(new Date()), since: Store.getSettings().plateauSince });
  const stuckText = (p) => `Stuck at ${p.top ? `${p.top} ${unitLabel()}` : `${p.reps} reps`} for ${p.sessions} sessions`;
  const PLAN_WHY = { light: 'An easier day to recover', range: 'A different rep range' };
  const shakeUpPlans = (p, last) => Coach.shakeUps(p, last.sets, weightStep()).map(x => ({ ...x, why: PLAN_WHY[x.kind] }));
  // Start counting afresh from a date: you tried something new, or said not now.
  function resetPlateau(name, date) {
    Store.setSetting('plateauSince', { ...Store.getSettings().plateauSince, [name]: date });
  }
  function postponePlateau(name) {
    const before = Store.getSettings().plateauSince || {};
    resetPlateau(name, ymdLocal(new Date()));
    render();
    UI.toast('OK, I’ll leave it for a few sessions.', { action: 'Undo', onAction: () => { Store.setSetting('plateauSince', before); render(); } });
  }
  // On finishing: a change you tried restarts the count. A "lighter day"
  // that ended up heavy again counts as a normal session.
  function settleShakeUps(w) {
    const top = (sets) => Math.max(0, ...sets.map(s => Number(s.weight) || 0));
    for (const ex of w.exercises) {
      if (ex.target === 'light') {
        const last = lastTimeFor(ex.name, w, finishedWorkouts());
        if (last && top(last.sets) && top(ex.sets) >= top(last.sets) * 0.95) { delete ex.target; continue; }
        resetPlateau(ex.name, w.date);
      } else if (ex.target === 'range') {
        const before = new Date(w.date + 'T00:00:00');
        before.setDate(before.getDate() - 1); // this session is the new starting point
        resetPlateau(ex.name, ymdLocal(before));
      }
    }
  }
  // Under the chart on Progress.
  function plateauStrip(name) {
    const p = findPlateaus()[name];
    if (!p) return '';
    return `
      <div class="plateau-strip">
        <div class="row spread"><b>🧱 ${stuckText(p)}</b><button class="plateau-later" data-action="plateau-later" data-name="${esc(name)}">Not now</button></div>
        <p>It happens to everyone. Next time you do it, I’ll offer a lighter day or a new rep range, ready to tap.</p>
      </div>`;
  }
  // Rep points it out when a workout with a stuck lift starts.
  function plateauHeadsUp(w) {
    const stuck = findPlateaus(), ex = w && w.exercises.find(e => stuck[e.name]);
    if (ex) setTimeout(() => Buddy.say(`${ex.name} has been stuck for ${stuck[ex.name].sessions} sessions. Let’s try something different today! 🧱🔨`), 900);
  }

  function useTarget(workout, exIndex, kind) {
    const ex = workout.exercises[exIndex];
    const last = lastTimeFor(ex.name, workout, finishedWorkouts()), stuck = findPlateaus()[ex.name];
    const plan = [...targetPlans(last), ...(stuck && last ? shakeUpPlans(stuck, last) : [])].find(p => p.kind === kind);
    if (!plan) return;
    plan.sets.forEach((s, i) => {
      if (!ex.sets[i]) ex.sets.push({ reps: '', weight: '', done: false });
      if (!ex.sets[i].done) Object.assign(ex.sets[i], { reps: s.reps, weight: s.weight });
    });
    ex.target = kind;
    Store.upsertWorkout(workout);
    buzz(25);
    render();
    if (PLAN_WHY[kind]) { Buddy.react('cheer', pickOne(BUDDY_LINES[kind])); return; }
    Buddy.react('cheer', pickOne(BUDDY_LINES.target).replace('{t}', fmtSet(plan.sets[0])));
  }
  // Sets for an exercise you're adding: last time's numbers, ready to tick
  // or nudge up. Empty if you've never done it.
  function prefillSets(name, workout) {
    const last = lastTimeFor(name, workout, finishedWorkouts());
    const sets = last ? last.sets.filter(s => s.reps || s.weight) : [];
    return sets.length ? sets.map(s => ({ reps: s.reps, weight: s.weight, done: false })) : [{ reps: '', weight: '', done: false }];
  }
  // How many sets in a workout beat the same set last time.
  function beatCount(w) {
    const pool = finishedWorkouts();
    return w.exercises.reduce((n, ex) => {
      const last = lastTimeFor(ex.name, w, pool);
      return n + ex.sets.filter((s, i) => (s.reps || s.weight) && beatsLast(s, last && last.sets[i])).length;
    }, 0);
  }

  function stepper(field, value, placeholder, exIndex, si) {
    const label = field === 'reps' ? 'reps' : 'weight';
    return `
      <div class="stepper">
        <button class="step" data-action="step" data-field="${field}" data-d="-1" data-ex="${exIndex}" data-si="${si}" aria-label="Less ${label}">−</button>
        <input type="number" inputmode="${field === 'reps' ? 'numeric' : 'decimal'}" placeholder="${esc(placeholder)}"
               value="${value ?? ''}" data-action="set-input" data-ex="${exIndex}" data-si="${si}" data-field="${field}" aria-label="${label}" />
        <button class="step" data-action="step" data-field="${field}" data-d="1" data-ex="${exIndex}" data-si="${si}" aria-label="More ${label}">+</button>
      </div>`;
  }

  function setRow(set, si, exIndex, prev) {
    return `
      <div class="set-swipe">
        <div class="swipe-bg"><span class="sb-done">✓ Done</span><span class="sb-del">Delete</span></div>
        <div class="set-row ${set.done ? 'done' : ''} ${justToggled === `${exIndex}:${si}` ? 'pop' : ''}" data-ex="${exIndex}" data-si="${si}"
             ${prev ? `data-prev-reps="${prev.reps || 0}" data-prev-weight="${prev.weight || 0}"` : ''}>
          <span class="setno">${si + 1}</span>
          ${stepper('reps', set.reps, prev ? prev.reps || 'reps' : 'reps', exIndex, si)}
          ${stepper('weight', set.weight, prev ? prev.weight || unitLabel() : unitLabel(), exIndex, si)}
          <button class="check ${set.done ? 'on' : ''}" data-action="toggle-set-done" data-ex="${exIndex}" data-si="${si}" aria-label="Mark set done">✓</button>
          <span class="beat-tag" ${beatsLast(set, prev) ? '' : 'hidden'} title="Beat last time">▲</span>
        </div>
      </div>`;
  }

  function exerciseBlocks(workout) {
    if (!workout.exercises.length) return `<p class="muted">Add an exercise below to begin.</p>`;
    const pool = finishedWorkouts(), stuck = findPlateaus();
    const showHint = !Store.getSettings().swipeHintSeen && workout.exercises.some(ex => ex.sets.length);
    return (showHint ? `<p class="hint">Tip: swipe a set → to tick it, ← to delete it.</p>` : '') + workout.exercises.map((ex, exIndex) => {
      const allDone = ex.sets.length && ex.sets.every(s => s.done);
      const isFirst = exIndex === 0, isLast = exIndex === workout.exercises.length - 1;
      const last = lastTimeFor(ex.name, workout, pool);
      return `
      <div class="exercise-block ${allDone ? 'ex-done' : ''} ${allDone && justFinishedEx === exIndex ? 'flash' : ''}">
        <div class="row spread">
          <strong>${allDone ? '✓ ' : ''}${muscleDot(exMuscle(ex))}${esc(ex.name)}</strong>
          <div class="row" style="gap:2px">
            <button class="icon note-btn ${ex.note ? 'has' : ''}" data-action="toggle-note" data-ex="${exIndex}" aria-label="Note">📝</button>
            <button class="icon" data-action="move-exercise" data-ex="${exIndex}" data-dir="-1" ${isFirst ? 'disabled' : ''} aria-label="Move up">↑</button>
            <button class="icon" data-action="move-exercise" data-ex="${exIndex}" data-dir="1" ${isLast ? 'disabled' : ''} aria-label="Move down">↓</button>
            <button class="icon" data-action="remove-exercise" data-ex="${exIndex}" aria-label="Remove exercise">✕</button>
          </div>
        </div>
        ${exMeta(workout, ex, exIndex, last)}
        ${last && last.sets.length ? `<div class="last-time">Last${ex.easy ? ' normal' : ''} · ${fmtDate(last.date)}: ${last.sets.map(fmtSet).join(' · ')} ${unitLabel()}${lastRest(last)}</div>` : ''}
        ${targetHTML(workout, ex, exIndex, last, stuck[ex.name])}
        ${last && last.note && !ex.note ? `<div class="last-note">📝 Last note: ${esc(last.note)}</div>` : ''}
        ${ex.note || openNotes.has(`${workout.id}:${exIndex}`) ? `
          <textarea class="ex-note" rows="1" placeholder="Note — e.g. seat height 4, felt easy" data-action="edit-note" data-ex="${exIndex}">${esc(ex.note || '')}</textarea>` : ''}
        <div class="stack" style="margin-top:10px">
          ${ex.sets.map((set, si) => setRow(set, si, exIndex, last && last.sets[si])).join('')}
        </div>
        <div class="row" style="gap:10px; margin-top:10px">
          <button class="btn ghost" style="flex:1" data-action="add-set" data-ex="${exIndex}">+ Add set</button>
          <button class="btn ${allDone ? 'primary' : ''}" data-action="exercise-done" data-ex="${exIndex}">${allDone ? '✓ Done' : 'Done'}</button>
        </div>
      </div>`;
    }).join('');
  }

  const muscleSelect = (id, selected) =>
    `<select id="${id}">${MUSCLES.map(m => `<option ${m === selected ? 'selected' : ''}>${m}</option>`).join('')}</select>`;

  // The "+ Add exercise" button that opens the picker sheet.
  const addExerciseButton = () =>
    `<button class="btn block add-ex-btn" data-action="open-picker">＋ Add exercise</button>`;

  function pickerHTML() {
    const exs = Store.getExercises();
    const present = MUSCLES.filter(m => exs.some(e => e.muscle === m));
    const filters = ['All', ...present].map(m =>
      `<button class="chip filter-chip ${m === pickerMuscle ? 'sel' : ''}" data-action="picker-filter" data-muscle="${m}">${m === 'All' ? 'All' : muscleDot(m) + m}</button>`).join('');
    const chips = exs.map(e =>
      `<button class="chip ex-chip" data-action="add-exercise" data-name="${esc(e.name)}" data-muscle="${esc(e.muscle)}" data-search="${esc(e.name.toLowerCase())}">${muscleDot(e.muscle)}${esc(e.name)}</button>`).join('');
    return `
      <div class="chips scroll-x picker-filters">${filters}</div>
      <input id="picker-search" class="picker-search" placeholder="Search exercises…" data-action="picker-search" value="${esc(pickerSearch)}" />
      <div class="chips picker-chips">${chips}</div>
      <hr class="sep" />
      <div class="stack">
        <input id="new-ex-name" placeholder="New exercise name…" />
        <div class="row">
          ${muscleSelect('new-ex-muscle', 'Other')}
          <button class="btn" style="flex:1" data-action="add-new-exercise">Add new</button>
        </div>
      </div>`;
  }

  // Add an exercise to the workout being edited, then scroll it into view.
  function addExerciseToWorkout(name, muscle) {
    const w = editableWorkout();
    if (!w) return;
    const ex = { name, muscle: muscle || 'Other', sets: prefillSets(name, w) };
    if (w.easy) setEasy(w, ex, true);
    w.exercises.push(ex);
    Store.upsertWorkout(w);
    render();
    const blocks = app.querySelectorAll('.exercise-block');
    blocks[blocks.length - 1]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function openPicker() {
    UI.sheet({
      title: 'Add exercise',
      className: 'picker-sheet',
      html: pickerHTML(),
      onMount(el, api) {
        refreshPicker();
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-action]');
          if (!b) return;
          if (b.dataset.action === 'picker-filter') {
            pickerMuscle = b.dataset.muscle;
            el.querySelectorAll('.picker-filters .filter-chip')
              .forEach(c => c.classList.toggle('sel', c.dataset.muscle === pickerMuscle));
            refreshPicker();
          } else if (b.dataset.action === 'add-exercise') {
            api.close();
            addExerciseToWorkout(b.dataset.name, b.dataset.muscle);
          } else if (b.dataset.action === 'add-new-exercise') {
            const input = el.querySelector('#new-ex-name');
            const name = input.value.trim();
            if (!name) { input.focus(); return; }
            const muscle = el.querySelector('#new-ex-muscle').value || 'Other';
            Store.addExercise(name, muscle); // remember it as a template too
            api.close();
            addExerciseToWorkout(name, muscle);
          }
        });
        el.addEventListener('input', (e) => {
          if (e.target.dataset.action === 'picker-search') { pickerSearch = e.target.value; refreshPicker(); }
        });
      },
    });
  }

  // A toast with an Undo button; `restore` puts the data back.
  function undoToast(message, restore) {
    UI.toast(message, { action: 'Undo', onAction: () => { restore(); render(); } });
  }

  function removeSet(workout, exIndex, setIndex) {
    const wid = workout.id;
    const ex = workout.exercises[exIndex];
    const [removed] = ex.sets.splice(setIndex, 1);
    Store.upsertWorkout(workout); render();
    undoToast(`Removed set ${setIndex + 1} of ${esc(ex.name)}`, () => {
      const w = Store.getWorkout(wid);
      const target = w && w.exercises[exIndex];
      if (!target || target.name !== ex.name) return;
      target.sets.splice(Math.min(setIndex, target.sets.length), 0, removed);
      Store.upsertWorkout(w);
    });
  }

  // Let a note box grow with its text.
  function autoGrow(ta) { ta.style.height = 'auto'; ta.style.height = ta.scrollHeight + 'px'; }

  // From the first ticked set on, keep racing the same past workout even if
  // exercises are added or the name changes.
  function lockGhost(workout) {
    if (workout.done || workout.ghostId) return;
    const r = raceState(workout);
    if (r) workout.ghostId = r.against.id;
  }

  function toggleSetDone(workout, exIndex, setIndex) {
    const ex = workout.exercises[exIndex];
    const set = ex.sets[setIndex];
    const goalsBefore = goalsHit(workout).length;
    set.done = !set.done;
    stampSet(workout, set);
    if (set.done) buzz(50); // haptic feedback on completing a set
    const exDone = ex.sets.every(s => s.done);
    const toggled = set.done ? `${exIndex}:${setIndex}` : null;
    lockGhost(workout);
    const ghostBeaten = withBattle(() => {
      Store.upsertWorkout(workout);
      animateNext({ toggled, finishedEx: exDone ? exIndex : null });
    });
    if (set.done) {
      // Always a fist pump; words only now and then so it doesn't nag —
      // except when you beat last time, which always gets a shout-out.
      const last = lastTimeFor(ex.name, workout, finishedWorkouts());
      const beat = beatsLast(set, last && last.sets[setIndex]);
      const allBeat = exDone && last && ex.sets.every((s, i) => beatsLast(s, last.sets[i]));
      if (cheerGoal(workout, goalsBefore)) return;
      if (ghostBeaten) Buddy.react('pr', pickOne(BUDDY_LINES.ghost));
      else if (allBeat) Buddy.react('pr', pickOne(BUDDY_LINES.beatAll));
      else if (beat) Buddy.react('cheer', pickOne(BUDDY_LINES.beat));
      else if (exDone) Buddy.react('cheer', pickOne(BUDDY_LINES.exerciseDone));
      else Buddy.react('cheer', Math.random() < 0.3 ? pickOne(BUDDY_LINES.cheer) : null);
    }
  }

  // Re-render once with one-shot animation flags (a set's ✓ pop, an
  // exercise's "all done" flash), then clear them.
  let justToggled = null, justFinishedEx = null;
  function animateNext({ toggled = null, finishedEx = null }) {
    justToggled = toggled; justFinishedEx = finishedEx;
    render();
    justToggled = null; justFinishedEx = null;
  }

  // Show/hide the ▲ "beat last time" tag on a set row without re-rendering.
  function refreshBeat(row, set) {
    const tag = row && row.querySelector('.beat-tag');
    if (!tag || row.dataset.prevWeight == null) return;
    tag.hidden = !beatsLast(set, { reps: +row.dataset.prevReps, weight: +row.dataset.prevWeight });
  }

  // One −/+ press. Updates the input + storage in place (no re-render), so
  // holding the button can repeat. An empty field first fills with last
  // time's value (shown as its placeholder) instead of counting from 0.
  function stepValue(btn) {
    const w = editableWorkout();
    if (!w) return;
    const { field, ex, si } = btn.dataset;
    const set = w.exercises[+ex] && w.exercises[+ex].sets[+si];
    if (!set) return;
    const input = btn.parentElement.querySelector('input');
    const step = field === 'weight' ? weightStep() : 1;
    const hint = Number(input.placeholder);
    let next;
    if (!isNum(set[field]) && hint > 0) next = hint;
    else next = Math.max(0, (isNum(set[field]) ? set[field] : 0) + step * Number(btn.dataset.d));
    next = Math.round(next * 100) / 100;
    set[field] = next;
    input.value = next;
    Store.upsertWorkout(w);
    refreshBeat(btn.closest('.set-row'), set);
    if (set.done) refreshLiveBar();
    buzz(8);
  }

  // Apply the muscle filter + search to the picker chips, without a full
  // re-render (so the search box keeps focus while typing).
  function refreshPicker() {
    const container = document.querySelector('.picker-chips');
    if (!container) return;
    const q = pickerSearch.trim().toLowerCase();
    container.querySelectorAll('.ex-chip').forEach(chip => {
      const mOk = pickerMuscle === 'All' || chip.dataset.muscle === pickerMuscle;
      const sOk = !q || chip.dataset.search.includes(q);
      chip.hidden = !(mOk && sOk);
    });
  }

  // Body-weight input, shared by the Today and Edit editors. Prefilled from the
  // last recorded weight; required to finish the very first workout.
  function bodyweightField(w) {
    const firstEver = !Store.getWorkouts().some(x => x.id !== w.id && typeof x.bodyweight === 'number' && x.bodyweight > 0);
    return `
      <div class="bw-field">
        <label>Body weight (${unitLabel()})${firstEver ? ' <span class="req">· required</span>' : ''}</label>
        <input type="number" inputmode="decimal" class="bw-input" placeholder="e.g. 72"
               value="${w.bodyweight ?? ''}" data-action="edit-bodyweight" />
      </div>`;
  }

  // ==================================================================
  //  WEEKLY BOSS — js/game.js does the maths and the drawings; this is
  //  the card on Today, the live battle bar, hits and the victory sheet.
  // ==================================================================
  const gameOpts = () => ({
    now: new Date(), goal: Store.getSettings().weeklyGoal, unit: unitLabel(), beats: beatsLast, weekKey,
    since: Store.getSettings().bossSince || weekKey(new Date()),
  });
  // Workouts planned for a future date don't count until that day.
  function gameWorkouts() {
    const today = ymdLocal(new Date());
    return Store.getWorkouts().filter(w => w.date <= today);
  }
  const bossState = () => Game.boss(gameWorkouts(), gameOpts());
  const fmtNum = (n) => Math.round(n).toLocaleString();
  const bossPct = (b) => (b.left / b.hp * 100).toFixed(1);
  const bossDays = (b) => b.daysLeft === 0 ? 'last day!' : `${b.daysLeft + 1} days left`;
  const bossBar = (b) => `
    <div class="boss-bar ${b.left / b.hp < 0.3 ? 'low' : ''}" role="progressbar" aria-label="${esc(b.boss.name)} health" aria-valuemin="0" aria-valuemax="${b.hp}" aria-valuenow="${b.left}">
      <i class="boss-fill" style="width:${bossPct(b)}%"></i></div>`;

  function bossCard() {
    const b = bossState();
    return `
      <button class="card boss-card ${b.defeated ? 'beaten' : ''}" data-action="open-boss">
        ${Game.bossSVG(b.boss.id, { ko: b.defeated })}
        <span class="boss-info">
          <span class="boss-kicker">${b.defeated ? 'Boss defeated!' : `This week’s boss · ${bossDays(b)}`}</span>
          <span class="boss-name">${esc(b.boss.name)}</span>
          ${bossBar(b)}
          <span class="boss-sub">${b.defeated ? 'Next boss arrives Monday' : `${fmtNum(b.left)} of ${fmtNum(b.hp)} health left`}</span>
        </span>
      </button>`;
  }

  // ---------- Ghost race ----------
  // You against the last time you did this workout, set for set.
  const raceState = (w) => w && Game.race(gameWorkouts(), w, gameOpts());
  // Little Reps for the track, or emoji when Rep is switched off.
  const racer = (kind, pct) => `
    <span class="racer ${kind}" style="--p:${pct.toFixed(1)}">${buddySettings().enabled
      ? Buddy.figure({ anim: 'run', mood: 'idle' }) : (kind === 'ghost' ? '👻' : '<i>🏃</i>')}</span>`;
  const raceLead = (r) => {
    const n = Math.round(r.lead);
    if (r.you >= r.total) return `Ghost beaten! +${fmtNum(r.you - r.total)} ${unitLabel()}`;
    return n > 0 ? `+${fmtNum(n)} ${unitLabel()} ahead` : n < 0 ? `${fmtNum(-n)} ${unitLabel()} behind` : r.you ? 'Neck and neck' : 'Ready, set…';
  };
  // Track positions. Real gaps are a percent or two, too small to see, so
  // the distance between the runners is stretched. Who leads, and how far
  // along you are, stays true.
  const racePct = (r) => {
    const gap = clamp(9 + Math.abs(r.lead) / r.total * 250, 9, 24);
    if (r.you >= r.total) return { you: 100, ghost: 100 - gap, flag: 100 - gap / 2 };
    const you = 9 + r.you / r.total * 82;
    return r.lead >= 0 ? { you, ghost: Math.max(0, you - gap), flag: 100 }
      : { you: Math.min(you, 97 - gap), ghost: Math.min(97, you + gap), flag: 100 };
  };
  function raceRow(w) {
    const r = raceState(w);
    if (!r) return '';
    const p = racePct(r);
    return `
      <button class="live-row race" data-action="open-race" aria-label="Ghost race details">
        <span class="live-main">
          <span class="live-top"><span>👻 ${esc(fmtDate(r.against.date))}</span><b class="lead ${r.lead > 0 || r.you >= r.total ? 'up' : r.lead < 0 ? 'down' : ''}">${raceLead(r)}</b></span>
          <span class="track"><span class="flag" style="--p:${p.flag.toFixed(1)}">🏁</span>${racer('ghost', p.ghost)}${racer('you', p.you)}</span>
        </span>
      </button>`;
  }
  function showRace() {
    const w = Store.getActiveWorkout(), r = raceState(w);
    if (!r) return;
    UI.sheet({
      title: 'Race your ghost',
      html: `
        <p class="sheet-msg">Your ghost is you on ${esc(fmtDate(r.against.date))}${r.against.name ? `, doing ${esc(r.against.name)}` : ''}.</p>
        <div class="recap-stats">
          <div class="recap-stat"><div class="recap-num">${fmtNum(r.you)}<small class="unit"> ${unitLabel()}</small></div><div class="recap-lbl">you so far</div></div>
          <div class="recap-stat"><div class="recap-num">${fmtNum(r.ghost)}<small class="unit"> ${unitLabel()}</small></div><div class="recap-lbl">ghost, same sets</div></div>
        </div>
        <ul class="how" style="margin-top:16px">
          <li>Each set you tick moves you forward by reps × weight. The ghost moves by what you lifted on that same set last time.</li>
          <li>Rest as long as you like. It’s a race on weight, not on time.</li>
          <li>The finish line is your ghost’s full workout: ${fmtNum(r.total)} ${unitLabel()}.</li>
        </ul>
        <div class="sheet-actions"><button class="btn primary" data-close>Back to it</button></div>`,
      onMount(el, api) { el.querySelector('[data-close]').addEventListener('click', api.close); },
    });
  }
  function recapRace(w) {
    const r = raceState(w);
    if (!r || !r.you) return '';
    const diff = Math.round(r.you - r.total), won = diff > 0;
    return `
      <div class="recap-fight">
        <span class="recap-ghost ${won ? 'beaten' : ''}">👻</span>
        <div><b>${won ? `You beat your ghost by ${fmtNum(diff)} ${unitLabel()}!` : diff === 0 ? 'Dead heat with your ghost!' : `The ghost won by ${fmtNum(-diff)} ${unitLabel()}`}</b>
          <span class="muted">${fmtNum(r.you)} vs ${fmtNum(r.total)} ${unitLabel()} on ${esc(fmtDate(r.against.date))}</span></div>
      </div>`;
  }

  // Stays pinned under the header while you train, so hits are visible
  // from any set.
  function liveBar(w = Store.getActiveWorkout()) {
    const b = bossState();
    return `
      <div class="live-bar" id="live-bar">
        <button class="live-row" data-action="open-boss" aria-label="Boss fight details">
          <span class="live-face">${Game.bossSVG(b.boss.id, { ko: b.defeated })}</span>
          <span class="live-main">
            <span class="live-top"><b>${esc(b.boss.name)}</b><span class="live-num">${b.defeated ? 'Defeated ✓' : `${fmtNum(b.left)} left`}</span></span>
            ${bossBar(b)}
          </span>
        </button>
        ${raceRow(w)}
      </div>`;
  }
  // After typing or stepping a weight: refresh the bar without effects.
  function refreshLiveBar() {
    const el = document.getElementById('live-bar');
    if (el) el.outerHTML = liveBar();
  }

  // Run a change that ticks sets, then play what it did: the runners move
  // and the boss takes the hit. Returns whether you just beat your ghost.
  function withBattle(change) {
    const raceBefore = raceState(Store.getActiveWorkout());
    const before = bossState();
    change();
    const after = bossState();
    const raceAfter = raceState(Store.getActiveWorkout());
    const bar = document.getElementById('live-bar');
    if (bar && raceBefore && raceAfter) {
      const from = racePct(raceBefore), to = racePct(raceAfter);
      for (const [sel, key] of [['.racer.you', 'you'], ['.racer.ghost', 'ghost'], ['.flag', 'flag']]) {
        const el = bar.querySelector(sel);
        el.style.transition = 'none';
        el.style.setProperty('--p', from[key]);
        void el.offsetWidth;
        el.style.transition = '';
        el.style.setProperty('--p', to[key]);
      }
    }
    playHit(bar, before, after);
    return !!(raceBefore && raceAfter && raceBefore.you <= raceBefore.total && raceAfter.you > raceAfter.total);
  }
  function playHit(bar, before, after) {
    const dealt = after.damage - before.damage;
    if (!bar || dealt <= 0 || before.defeated) return;
    const fill = bar.querySelector('.boss-fill');
    const crit = after.crits > before.crits;
    fill.style.transition = 'none';
    fill.style.width = bossPct(before) + '%';
    void fill.offsetWidth;
    fill.style.transition = '';
    fill.style.width = bossPct(after) + '%';
    const face = bar.querySelector('.live-face');
    face.classList.add('hit');
    const pop = document.createElement('span');
    pop.className = `dmg ${crit ? 'crit' : ''}`;
    pop.textContent = `${crit ? 'CRIT ' : ''}−${fmtNum(dealt)}`;
    face.parentElement.appendChild(pop);
    setTimeout(() => { pop.remove(); face.classList.remove('hit'); }, 1300);
    if (after.defeated && Store.getSettings().bossCelebrated !== after.key) {
      Store.setSetting('bossCelebrated', after.key);
      setTimeout(() => showBossVictory(after), 900);
    }
  }

  function showBossVictory(b) {
    buzz([0, 80, 40, 80, 40, 200]); beep(); confetti();
    const times = b.collection[b.boss.id] || 1;
    UI.sheet({
      html: `
        <div class="center boss-victory">
          ${Game.bossSVG(b.boss.id, { ko: true })}
          <div class="recap-kicker">Boss defeated</div>
          <h2 style="margin:4px 0 6px">${esc(b.boss.name)} is down!</h2>
          <p class="muted" style="margin:0 0 4px">You dealt ${fmtNum(b.damage)} damage this week${b.crits ? `, with ${b.crits} critical hit${b.crits > 1 ? 's' : ''}` : ''}.</p>
          <p class="muted" style="margin:0 0 16px">${times > 1 ? `That’s win number ${times} against this one.` : 'It’s now in your collection.'}</p>
          <button class="btn primary block" data-close>Keep going</button>
        </div>`,
      onMount(el, api) { el.querySelector('[data-close]').addEventListener('click', api.close); },
    });
  }

  function showBoss() {
    const b = bossState();
    const found = Game.BOSSES.filter(x => b.collection[x.id]).length;
    UI.sheet({
      className: 'boss-sheet',
      html: `
        <div class="center boss-hero">
          ${Game.bossSVG(b.boss.id, { ko: b.defeated })}
          <h2 style="margin:6px 0 2px">${esc(b.boss.name)}</h2>
          <p class="muted" style="margin:0 0 14px">${esc(b.boss.line)}</p>
        </div>
        ${bossBar(b)}
        <div class="row spread boss-line"><span>${b.defeated ? 'Defeated!' : `${fmtNum(b.left)} of ${fmtNum(b.hp)} left`}</span><span class="muted">${b.defeated ? 'Next boss Monday' : bossDays(b)}</span></div>
        <div class="recap-stats" style="margin-top:14px">
          <div class="recap-stat"><div class="recap-num">${fmtNum(b.damage)}</div><div class="recap-lbl">damage this week</div></div>
          <div class="recap-stat"><div class="recap-num">${b.crits}</div><div class="recap-lbl">critical hits</div></div>
        </div>
        <div class="recap-section">
          <div class="recap-sub">How it works</div>
          <ul class="how">
            <li>Every set you tick does damage: reps × weight. Sets without a weight count half your body weight per rep.</li>
            <li>Beating last time’s set is a critical hit: 1.5× damage.</li>
            <li>Its health is your average training week, so a normal week with a few critical hits wins.</li>
            <li>Not beaten by Sunday night? It just walks off. You never lose anything.</li>
          </ul>
        </div>
        <div class="recap-section">
          <div class="recap-sub">Collection · ${found} of ${Game.BOSSES.length}</div>
          <div class="boss-grid">
            ${Game.BOSSES.map(x => {
              const n = b.collection[x.id] || 0;
              return `<div class="boss-cell ${n ? '' : 'locked'}">${Game.bossSVG(x.id)}<span>${n ? esc(x.name) : '???'}</span>${n > 1 ? `<em>×${n}</em>` : ''}</div>`;
            }).join('')}
          </div>
        </div>
        <div class="sheet-actions"><button class="btn primary" data-close>Close</button></div>`,
      onMount(el, api) { el.querySelector('[data-close]').addEventListener('click', api.close); },
    });
  }

  // The recap's line about the fight.
  function recapFight(w) {
    const f = Game.fight(gameWorkouts(), w.id, gameOpts());
    if (!f || !f.damage) return '';
    return `
      <div class="recap-fight">
        ${Game.bossSVG(f.boss.id, { ko: f.left === 0 })}
        <div><b>${f.finisher ? `You defeated ${esc(f.boss.name)}!` : `${fmtNum(f.damage)} damage to ${esc(f.boss.name)}`}</b>
          <span class="muted">${f.crits ? `${f.crits} critical hit${f.crits > 1 ? 's' : ''} · ` : ''}${f.left ? `${fmtNum(f.left)} health left` : f.finisher ? `${fmtNum(f.damage)} damage in this workout` : 'already beaten'}</span></div>
      </div>`;
  }

  // ==================================================================
  //  LIFTING JOURNEY — js/journey.js has the milestones and the map.
  // ==================================================================
  // Everything finished so far, in kg (milestones are in kg). `without`
  // leaves one workout out, to see what it added.
  function liftedKg(without) {
    const inKg = unitLabel() === 'lb' ? Game.KG_PER_LB : 1;
    return Game.ledger(gameWorkouts(), gameOpts())
      .reduce((n, e) => n + (e.done && e.id !== without ? e.volume : 0), 0) * inKg;
  }
  // 38.4 tonnes, or pounds for people who train in pounds.
  function fmtTotal(kg) {
    if (unitLabel() === 'lb') return `${fmtNum(kg / Game.KG_PER_LB)} lb`;
    if (kg < 1000) return `${fmtNum(kg)} kg`;
    const t = kg / 1000;
    return `${t >= 100 ? fmtNum(t) : (Math.floor(t * 10) / 10).toLocaleString()} tonnes`;
  }

  function journeyCard() {
    const st = Journey.status(liftedKg());
    return `
      <button class="card journey-card" data-action="open-journey">
        <span class="row spread"><span class="card-h">Lifting journey</span><span class="muted" style="font-size:13px">${st.passed} / ${Journey.STOPS.length}</span></span>
        <span class="jtotal">${fmtTotal(st.kg)}<small> lifted so far</small></span>
        <span class="jline">
          <span class="jend">${st.last ? st.last.icon : '🏠'}</span>
          <span class="jbar"><i style="width:${(st.pct * 100).toFixed(1)}%"></i></span>
          <span class="jend ${st.next ? 'todo' : ''}">${st.next ? st.next.icon : '🏁'}</span>
        </span>
        <span class="boss-sub">${st.next ? `${fmtTotal(st.left)} to go until you’ve lifted ${st.next.name}` : 'You’ve lifted everything on the map!'}</span>
      </button>`;
  }

  function showJourney() {
    const st = Journey.status(liftedKg());
    const car = st.kg / 1500;
    UI.sheet({
      title: `${fmtTotal(st.kg)} lifted`,
      className: 'journey-sheet',
      html: `
        <p class="sheet-msg" style="margin-bottom:12px">${st.last ? `You’ve lifted ${st.last.name} ${st.last.icon}${car >= 3 ? `. That’s also ${fmtNum(Math.floor(car))} family cars` : ''}.` : 'Finish a workout to take the first steps.'}</p>
        <div class="jscroll">${Journey.map(st, { weight: fmtTotal, rep: buddySettings().enabled ? Buddy.figure({ anim: 'idle', mood: 'happy' }) : '<span class="jpin">📍</span>' })}</div>
        <p class="muted" style="font-size:12.5px;margin:10px 0 0">Reps × weight from every finished workout. Sets without a weight count half your body weight per rep. Real-world weights are approximate.</p>
        <div class="sheet-actions"><button class="btn primary" data-close>Close</button></div>`,
      onMount(el, api) {
        el.querySelector('[data-close]').addEventListener('click', api.close);
        const box = el.querySelector('.jscroll'), here = el.querySelector('.jhere');
        box.scrollTop = here.offsetTop - box.clientHeight * 0.6;
      },
    });
  }

  // Milestones this workout carried you past.
  function newStops(w) {
    return Journey.STOPS.slice(Journey.status(liftedKg(w.id)).passed, Journey.status(liftedKg()).passed);
  }

  // ==================================================================
  //  WHAT SHOULD I TRAIN TODAY? — js/coach.js does the thinking.
  // ==================================================================
  const coachOpts = (extra) => ({ today: ymdLocal(new Date()), muscleOf: exMuscle, ...extra });
  const REST_COLOR = { rested: '#35c98a', almost: '#ffb020', tired: '#ff6b6b' };
  const REST_WORD = { rested: 'rested', almost: 'nearly rested', tired: 'still recovering' };
  const agoText = (d) => d === 0 ? 'today' : d === 1 ? 'yesterday' : `${d} days ago`;
  const joinNames = (l) => l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} & ${l[l.length - 1]}`;

  function showSuggestion() {
    const done = finishedWorkouts();
    let plan = Coach.suggest(done, coachOpts());
    let dropped = new Set();
    const draft = { id: null, date: ymdLocal(new Date()) };
    const body = () => {
      const on = plan.exercises.filter(ex => !dropped.has(ex.name));
      const lead = plan.muscles[0], allTired = plan.options.every(m => plan.rest[m].state !== 'rested');
      const why = !plan.muscles.length
        ? (allTired ? 'Everything you train has had a workout recently, so a rest day is a fine plan. Feeling fresh? Pick a muscle below.' : 'Pick at least one muscle below.')
        : plan.muscles.some(m => plan.rest[m].state === 'tired') ? `Heads up: ${joinNames(plan.muscles.filter(m => plan.rest[m].state === 'tired').map(m => m.toLowerCase()))} may still be recovering. Go lighter if it feels sore.`
        : `${lead} last had a workout ${agoText(plan.rest[lead].days)}${plan.muscles.length > 1 ? `, and ${joinNames(plan.muscles.slice(1).map(m => m.toLowerCase()))} ${plan.muscles.length > 2 || /s$/.test(plan.muscles[1]) ? 'are' : 'is'} ready too` : ''}.`;
      return `
        <p class="sheet-msg" style="margin-bottom:14px">${why}</p>
        <div class="rest-chips">${plan.options.map(m => {
          const r = plan.rest[m];
          return `<button class="rest-chip ${plan.muscles.includes(m) ? 'sel' : ''}" data-m="${m}" aria-pressed="${plan.muscles.includes(m)}">
            <i style="background:${REST_COLOR[r.state]}"></i><span><b>${m}</b>${agoText(r.days)}</span></button>`;
        }).join('')}</div>
        <div class="sg-list">${plan.exercises.map(ex => {
          const sets = prefillSets(ex.name, draft).filter(s => s.reps || s.weight), off = dropped.has(ex.name);
          return `<button class="sg-row ${off ? 'off' : ''}" data-ex="${esc(ex.name)}" aria-pressed="${!off}">
            <span class="sg-check">${off ? '' : '✓'}</span>
            <span class="sg-text"><b>${muscleDot(ex.muscle)}${esc(ex.name)}</b><span class="muted">${sets.length ? `${sets.length} set${sets.length > 1 ? 's' : ''} · last ${sets.slice(0, 4).map(fmtSet).join(' · ')}${sets.length > 4 ? ' …' : ''}` : 'no numbers yet'}</span></span>
          </button>`;
        }).join('')}</div>
        <button class="btn primary block" data-start ${on.length ? '' : 'disabled'}>${on.length ? `Start with ${on.length} exercise${on.length > 1 ? 's' : ''}` : 'Nothing picked'}</button>
        <p class="muted center" style="font-size:12px;margin:10px 0 0">Rested means three days for chest, back and legs, and two for the rest. It’s a rule of thumb, so trust how you feel.</p>`;
    };
    UI.sheet({
      title: 'What should I train today?',
      className: 'suggest-sheet',
      html: `<div class="sg">${body()}</div>`,
      onMount(el, api) {
        const box = el.querySelector('.sg');
        box.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          if (b.dataset.m) {
            const m = b.dataset.m;
            plan = Coach.suggest(done, coachOpts({ pick: plan.muscles.includes(m) ? plan.muscles.filter(x => x !== m) : [...plan.muscles, m] }));
          } else if (b.dataset.ex) {
            if (!dropped.delete(b.dataset.ex)) dropped.add(b.dataset.ex);
          } else if (b.hasAttribute('data-start')) {
            if (Store.getActiveWorkout()) return api.close();
            const picked = plan.exercises.filter(ex => !dropped.has(ex.name));
            const w = Store.startWorkout();
            w.name = joinNames([...new Set(picked.map(ex => ex.muscle))]);
            w.exercises = picked.map(ex => ({ ...ex, sets: prefillSets(ex.name, w) }));
            Store.upsertWorkout(w);
            api.close(); buzz(30); window.scrollTo(0, 0); render(); plateauHeadsUp(w);
            return;
          }
          buzz(10);
          box.innerHTML = body();
        });
      },
    });
  }

  // ==================================================================
  //  CARDIO — treadmill and bike sessions. Kept apart from workouts: they
  //  don't count as the day's workout or touch strength charts, the boss
  //  or the ghost. js/cardio.js has the maths and drawings.
  // ==================================================================
  const cardioWeeks = (n) => Cardio.weeks(Store.getCardio(), { n, now: new Date(), weekKey });
  const cardioMinutesThisWeek = () => cardioWeeks(1)[0].minutes;
  const cardioOn = (date) => Cardio.sorted(Store.getCardio()).filter(c => c.date === date);
  const fmtMins = (m) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  const cardioLevel = (c) => isNum(c.level) ? Cardio.MACHINES[c.machine].fmtLevel(c.level) : '';
  // The session on this machine before this one (or before this date).
  const cardioBefore = (c) => Cardio.last(Store.getCardio().filter(x => x.id !== c.id && x.machine === c.machine
    && (x.date < c.date || (x.date === c.date && (!c.createdAt || x.createdAt < c.createdAt)))), c.machine);

  const cardioRows = (date) => cardioOn(date).map(c => `
    <button class="cardio-row" data-action="cardio-edit" data-id="${c.id}" aria-label="Edit ${Cardio.MACHINES[c.machine].name}, ${c.minutes} minutes">
      ${Cardio.icon(c.machine)}
      <span><b>${fmtMins(c.minutes)}${c.distance ? ` · ${c.distance} km` : ''}</b>
        <span class="muted">${[Cardio.MACHINES[c.machine].name, cardioLevel(c), Cardio.speed(c) ? `${Cardio.speed(c)} km/h` : ''].filter(Boolean).join(' · ')}</span></span>
      <span class="chev">›</span>
    </button>`).join('');
  const cardioButtons = (date) => `
    <div class="cardio-btns">
      ${Object.entries(Cardio.MACHINES).map(([k, m]) => `<button class="btn" data-action="cardio-log" data-machine="${k}" data-date="${date}">${Cardio.icon(k)} ${m.name}</button>`).join('')}
    </div>`;

  function cardioCard() {
    const goal = Store.getSettings().cardioGoal, mins = cardioMinutesThisWeek(), hit = mins >= goal;
    const today = ymdLocal(new Date());
    return `
      <div class="card cardio-card">
        <div class="row cardio-head">
          <div class="ring-wrap small ${hit ? 'complete' : ''}">${ring(mins / goal)}<div class="ring-center"><i class="heart">♥</i></div></div>
          <div>
            <h2>Cardio</h2>
            <div class="muted"><b data-count="${mins}">${mins}</b> of ${goal} min this week${hit ? ' 🎉' : ''}</div>
          </div>
        </div>
        ${cardioRows(today)}
        ${cardioButtons(today)}
        ${tripRow()}
      </div>`;
  }

  // History: what you did on a day, with room to add a forgotten session.
  const cardioDay = (date) => `
    <div class="card cardio-card">
      <h2><i class="heart">♥</i> Cardio</h2>
      ${cardioRows(date) || '<p class="muted" style="font-size:13px; margin:0">Nothing logged. Did you do some?</p>'}
      ${cardioButtons(date)}
    </div>`;

  // Log or edit a session. Time and incline start from last time. Distance
  // only shows last time's as a hint (− or + fills it in), so a number you
  // didn't read off the machine is never saved by accident.
  function openCardio({ id, machine, date }) {
    const old = id && Store.getCardio().find(c => c.id === id);
    if (id && !old) return;
    const s = old ? { ...old } : { machine, date, distance: null };
    let prev, minutesTouched = !!old, saved = false, cardioId = id;
    const M = () => Cardio.MACHINES[s.machine];
    const repFigure = () => buddySettings().enabled ? Buddy.figure({ anim: 'cardio', mood: 'happy' }) : '';
    function fill() {
      prev = cardioBefore(s);
      if (old) return;
      s.level = prev ? prev.level : null;
      if (!minutesTouched) s.minutes = prev ? prev.minutes : M().minutes;
    }
    fill();
    const FIELDS = {
      minutes: { label: 'Time', unit: 'min', step: 1, max: 600, mode: 'numeric', hint: () => '' },
      distance: { label: 'Distance', note: 'optional', unit: 'km', step: 0.1, max: 500, mode: 'decimal', hint: () => prev && prev.distance || '' },
      level: { label: () => M().level, unit: () => s.machine === 'treadmill' ? '%' : '', step: () => M().step, max: () => M().max, mode: 'decimal', hint: () => '' },
    };
    const val = (v) => typeof v === 'function' ? v() : v;
    const field = (k) => {
      const f = FIELDS[k], label = val(f.label);
      return `
        <div class="cardio-field">
          <span class="cf-label">${label}${f.note ? `<small>${f.note}</small>` : ''}</span>
          <div class="stepper">
            <button class="step" data-step="-1" data-k="${k}" aria-label="Less ${label.toLowerCase()}">−</button>
            <label><input type="number" inputmode="${f.mode}" step="any" min="0" max="${val(f.max)}" data-k="${k}" value="${s[k] ?? ''}" placeholder="${val(f.hint) || '–'}" aria-label="${label}"><span>${val(f.unit)}</span></label>
            <button class="step" data-step="1" data-k="${k}" aria-label="More ${label.toLowerCase()}">+</button>
          </div>
        </div>`;
    };
    const form = () => `
      <div class="seg-group" style="margin:0 0 14px">
        ${Object.entries(Cardio.MACHINES).map(([k, m]) => `<button class="seg ${k === s.machine ? 'on' : ''}" data-machine="${k}" aria-pressed="${k === s.machine}">${m.name}</button>`).join('')}
      </div>
      ${field('minutes')}
      <div class="chips cardio-mins">${[20, 25, 30, 35, 40].map(m => `<button class="chip" data-mins="${m}" aria-label="${m} minutes">${m}</button>`).join('')}</div>
      ${field('distance')}
      ${field('level')}
      <p class="cardio-note" aria-live="polite"></p>
      <button class="btn primary block" data-save>${old ? 'Save changes' : 'Save'}</button>
      ${old ? '<button class="btn danger ghost block" style="margin-top:10px" data-delete>Delete</button>' : ''}`;
    const done = (c, ride) => {
      const cmp = Cardio.compare(c, prev), goal = Store.getSettings().cardioGoal;
      const mins = cardioWeeks(1)[0], inWeek = weekKey(new Date(c.date + 'T00:00:00')) === mins.key;
      const line = !cmp ? '' : cmp.faster ? `${cmp.speed} km/h, faster than last time! ▲`
        : cmp.harder ? `${cmp.speed} km/h on a ${c.machine === 'treadmill' ? 'steeper incline' : 'harder level'}. Strong!` : `${cmp.speed} km/h on average`;
      return `
        <div class="cardio-done">
          ${ride ? ride.html : Cardio.scene(c.machine, repFigure())}
          <div class="cardio-big">${fmtMins(c.minutes)}${c.distance ? ` · ${c.distance} km` : ''}</div>
          <p class="sheet-msg">${line || 'Nice work. Your heart says thanks!'}</p>
          ${ride ? ride.note : c.distance ? `<p class="trip-note">${tripNext(tripStatus())}.</p>` : ''}
          ${inWeek ? `<div class="cardio-week"><span class="row spread"><b>This week</b><span class="muted">${mins.minutes} of ${goal} min</span></span>
            <span class="goal-bar"><i style="width:${clamp(mins.minutes / goal * 100, 3, 100).toFixed(0)}%"></i></span></div>` : ''}
          <button class="btn primary block" data-close>Done</button>
        </div>`;
    };

    UI.sheet({
      title: old ? 'Edit cardio' : 'Log cardio',
      html: `${date && date !== ymdLocal(new Date()) || old ? `<p class="muted cardio-date">${fmtDate(s.date)}</p>` : ''}<div class="cardio-form">${form()}</div>`,
      onMount(el, api) {
        const box = el.querySelector('.cardio-form');
        const ok = () => s.minutes >= 1 && s.minutes <= 600;
        function refresh() {
          const cmp = ok() && Cardio.compare(s, prev);
          box.querySelector('.cardio-note').textContent = !ok() ? 'Set a time between 1 and 600 minutes.'
            : !cmp ? 'Add the distance to see your average speed.'
            : `${cmp.speed} km/h average${cmp.last ? ` · last time ${cmp.last}${isNum(prev.level) ? ` at ${cardioLevel(prev)}` : ''}` : ''}`;
          box.querySelector('[data-save]').disabled = !ok();
          box.querySelectorAll('[data-mins]').forEach(c => c.classList.toggle('sel', +c.dataset.mins === s.minutes));
        }
        function set(k, v) {
          s[k] = v == null || Number.isNaN(v) ? null : Math.round(clamp(v, 0, val(FIELDS[k].max)) * 100) / 100;
          if (k === 'minutes') { minutesTouched = true; if (s[k] != null) s[k] = Math.round(s[k]); }
        }
        function step(k, dir) {
          const f = FIELDS[k], hint = Number(val(f.hint));
          set(k, !isNum(s[k]) && hint > 0 ? hint : (s[k] || 0) + dir * val(f.step));
          box.querySelector(`input[data-k="${k}"]`).value = s[k];
          buzz(8); refresh();
        }
        const paint = () => { box.innerHTML = form(); refresh(); };

        box.addEventListener('input', (e) => { const k = e.target.dataset.k; if (k) { set(k, parseFloat(e.target.value)); refresh(); } });
        // Show what will really be saved (rounded, or capped) on leaving a field.
        box.addEventListener('change', (e) => { const k = e.target.dataset.k; if (k) e.target.value = s[k] ?? ''; });

        // − and + repeat while held. Keyboard presses arrive as clicks only.
        let hold = null;
        const stop = () => { clearTimeout(hold); clearInterval(hold); hold = null; };
        box.addEventListener('pointerdown', (e) => {
          const b = e.target.closest('[data-step]');
          if (!b) return;
          step(b.dataset.k, +b.dataset.step);
          stop();
          hold = setTimeout(() => { hold = setInterval(() => step(b.dataset.k, +b.dataset.step), 80); }, 400);
        });
        ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => box.addEventListener(t, stop));

        box.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          if (b.dataset.step) { if (e.detail === 0) step(b.dataset.k, +b.dataset.step); }
          else if (b.dataset.mins) { set('minutes', +b.dataset.mins); box.querySelector('input[data-k="minutes"]').value = s.minutes; buzz(8); refresh(); }
          else if (b.dataset.machine) {
            if (b.dataset.machine === s.machine) return;
            s.machine = b.dataset.machine;
            s.level = null;                        // an incline means nothing on a bike
            if (!old) s.distance = null;
            fill(); paint(); buzz(8);
          } else if (b.hasAttribute('data-close')) api.close();
          else if (b.dataset.postcard) showPostcard(b.dataset.postcard);
          else if (b.hasAttribute('data-add-distance')) { api.close(); openCardio({ id: cardioId }); }
          else if (b.hasAttribute('data-delete')) {
            Store.deleteCardio(old.id);
            api.close(); render();
            undoToast('Cardio deleted', () => Store.saveCardio(old));
          } else if (b.hasAttribute('data-save') && !saved) {
            if (!ok()) return;
            saved = true;
            const goal = Store.getSettings().cardioGoal, before = cardioMinutesThisWeek();
            const c = Store.saveCardio({ ...s, distance: s.distance || null });
            cardioId = c.id;
            render();
            // Adding a distance you skipped gets its ride too.
            if (old && !(c.distance && !old.distance)) { api.close(); UI.toast('Cardio updated'); return; }
            el.querySelector('.sheet-title').textContent = old ? 'Back on the road!' : 'Cardio done!';
            el.querySelector('.cardio-date')?.remove();
            const ride = tripRide(c);
            box.innerHTML = done(c, ride);
            el.scrollTop = 0;
            if (ride) ride.start(box);
            box.querySelector('[data-close]').focus({ preventScroll: true });
            if (before < goal && cardioMinutesThisWeek() >= goal) { confetti(); buzz([0, 60, 40, 60, 40, 140]); } else buzz(30);
          }
        });
        refresh();
      },
    });
  }

  // ---- Progress → Cardio ----
  function cardioProgress() {
    const all = Store.getCardio(), goal = Store.getSettings().cardioGoal, t = Cardio.totals(all);
    const weeks = cardioWeeks(8), top = Math.max(goal, ...weeks.map(w => w.minutes)) * 1.12;
    const sel = weeks[cardioWeek] ? cardioWeek : weeks.length - 1, w = weeks[sel];
    const bars = weeks.map((x, i) => `
      <button class="wk ${i === sel ? 'on' : ''}" data-action="cardio-week" data-i="${i}" aria-pressed="${i === sel}"
              aria-label="Week of ${shortDate(x.key)}: ${x.minutes} minutes">
        <span class="wk-plot"><i style="height:${(x.minutes / top * 100).toFixed(1)}%"></i></span>
        <span class="wk-lbl">${shortDate(x.key)}</span>
      </button>`).join('');

    const machines = Object.keys(Cardio.MACHINES).filter(m => all.some(c => c.machine === m && Cardio.speed(c)));
    if (!machines.includes(cardioMachine)) {
      const latest = Cardio.sorted(all).filter(c => Cardio.speed(c)).pop();
      cardioMachine = latest ? latest.machine : null;
    }
    const runs = Cardio.sorted(all).filter(c => c.machine === cardioMachine && Cardio.speed(c)).slice(-30);
    const now = runs[runs.length - 1];
    // Speed only compares fairly at the same incline or level.
    const same = now ? runs.filter(c => (c.level ?? null) === (now.level ?? null)) : [];
    const from = same[0], gain = same.length > 1 ? Math.round((Cardio.speed(now) - Cardio.speed(from)) * 10) / 10 : 0;

    return tripCard() + `
      <div class="card">
        <div class="row spread wk-head"><h2>Minutes per week</h2><span class="wk-key"><i></i>Goal ${goal}</span></div>
        <div class="wk-summary"><span class="chart-cur">${w.minutes}<small class="unit"> min</small></span>
          <span class="muted">${sel === weeks.length - 1 ? 'This week' : `Week of ${shortDate(w.key)}`} · ${w.sessions} session${w.sessions === 1 ? '' : 's'}${w.km ? ` · ${w.km} km` : ''}</span></div>
        <div class="wk-chart"><div class="wk-goal" style="--g:${(goal / top).toFixed(4)}"></div>${bars}</div>
      </div>
      <div class="card">
        <h2>Average speed</h2>
        ${!now ? '<p class="muted" style="font-size:13px; margin:0">Add the distance when you log a session and your speed shows up here.</p>' : `
          ${machines.length > 1 ? `<div class="seg-group" style="margin:0">${machines.map(m => `<button class="seg ${m === cardioMachine ? 'on' : ''}" data-action="cardio-machine" data-machine="${m}">${Cardio.MACHINES[m].name}</button>`).join('')}</div>` : ''}
          <div class="chart-summary"><span class="chart-cur">${Cardio.speed(now)}<small class="unit"> km/h</small></span><span class="muted">${[shortDate(now.date), cardioLevel(now)].filter(Boolean).join(' · ')}</span></div>
          ${lineChartSVG(runs.map(c => ({ label: shortDate(c.date), value: Cardio.speed(c), unit: ' km/h', tip: [shortDate(c.date), cardioLevel(c), `${c.minutes} min`].filter(Boolean).join(' · ') })))}
          ${gain ? `<p class="cardio-gain">${cardioLevel(now) ? `At ${cardioLevel(now)}` : 'Since your first one'}: <b>${Cardio.speed(from)} → ${Cardio.speed(now)} km/h</b>${gain > 0 ? ' 🎉' : ''}</p>` : ''}
          ${runs.length > 1 ? '<p class="muted center chart-hint">Touch and drag the chart to see each session.</p>' : ''}`}
      </div>
      <div class="card">
        <h2>All time</h2>
        <div class="cardio-totals">
          ${[[fmtMins(t.minutes), 'total time'], [`${t.km} km`, 'distance'], [t.sessions, t.sessions === 1 ? 'session' : 'sessions'], [fmtMins(t.longest), 'longest session']]
            .map(([n, l]) => `<div class="stat"><div class="stat-num">${n}</div><div class="stat-lbl">${l}</div></div>`).join('')}
        </div>
      </div>`;
  }

  // ==================================================================
  //  ROAD TRIP — cardio kilometres carry Rep from Manali to Leh.
  //  js/trip.js works out where Rep is, js/road.js draws it. Nothing is
  //  stored: it all comes from the cardio sessions.
  // ==================================================================
  const tripStatus = () => Trip.status(Store.getCardio());
  const lightAt = (h) => h >= 19 || h < 5 ? 'night' : h >= 17 || h < 7 ? 'dusk' : 'day';
  const tripLook = (extra) => ({
    rep: buddySettings().enabled ? Buddy.parts : '', accent: Store.getSettings().accent || ACCENTS[0],
    light: lightAt(new Date().getHours()), mode: (Cardio.sorted(Store.getCardio()).filter(c => c.distance).pop() || {}).machine || 'bike', ...extra,
  });
  const fmtKm = (km) => `${(Math.round(km * 10) / 10).toLocaleString()} km`;
  const tripNext = (st) => st.done ? (st.extra ? `Arrived! ${fmtKm(st.extra)} saved for the next trip` : 'Arrived!') : `${st.next.name} in ${fmtKm(st.left)}`;
  const tripHint = (st) => st.near != null ? `<span class="trip-hint">👀 Something’s hidden ${st.near < 0.5 ? 'just ahead' : `${fmtKm(st.near)} ahead`}</span>` : '';
  const stampDate = (d) => { const t = new Date(d + 'T00:00:00'); return [`${t.getDate()} ${t.toLocaleDateString('en', { month: 'short' }).toUpperCase()}`, String(t.getFullYear())]; };
  const postcard = (s) => Road.postcard(s, tripLook({ date: stampDate(s.date) }));

  // The scene with its two labels: how far along, and how high up.
  const tripScene = (km, look) => `
    <span class="trip-view">${Road.svg(km, look)}
      <span class="trip-hud"><b data-km>${fmtKm(km)}</b><b data-alt>${Trip.altAt(km).toLocaleString()} m</b></span></span>`;
  function tripDriver(el, look) {
    const svg = el.querySelector('.road-svg'), k = el.querySelector('[data-km]'), a = el.querySelector('[data-alt]'), p = el.querySelector('.road-profile');
    return (km) => {
      Road.drive(svg, km, look);
      k.textContent = fmtKm(km); a.textContent = `${Trip.altAt(km).toLocaleString()} m`;
      if (p) Road.moveProfile(p, km);
    };
  }
  // Roll from one kilometre to another. Stops early if the sheet closes.
  function roll({ from, to, ms, el, step, done }) {
    let t0 = null, over = false;
    const end = () => { if (over) return; over = true; step(to); done(); };
    function tick(t) {
      if (over || !el.isConnected) return;
      t0 = t0 ?? t;
      const r = Math.min(1, (t - t0) / ms), e = r < 0.5 ? 2 * r * r : 1 - (2 - 2 * r) ** 2 / 2;
      if (r >= 1) return end();
      step(from + (to - from) * e);
      requestAnimationFrame(tick);
    }
    if (reducedMotion()) end(); else requestAnimationFrame(tick);
    return end;
  }

  // Today: one line under the cardio buttons.
  function tripRow() {
    const st = tripStatus();
    return !st.total ? '' : `
      <button class="trip-row" data-action="open-trip">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 19.500L9 7L13 13.500L15.500 10L22 19.500Z"/><path d="M6.700 11.200L9 13L11 10.500"/></svg>
        <span><b>${st.done ? 'You made it to Leh!' : tripNext(st)}</b><span class="muted">${st.done ? 'See your postcards' : `${Trip.NAME} · ${fmtKm(st.km)} of ${Trip.KM}`}</span></span>
        <span class="chev">›</span>
      </button>`;
  }

  // Progress → Cardio: where Rep is right now.
  function tripCard() {
    const st = tripStatus();
    return `
      <button class="card trip-card" data-action="open-trip">
        ${tripScene(st.km, tripLook())}
        <span class="row spread trip-title"><span class="card-h">${Trip.NAME}</span><span class="muted">${st.got ? `${st.got} / ${Trip.STOPS.length} postcards` : `${Trip.KM} km`}</span></span>
        ${Road.profile(st)}
        <span class="trip-next">${st.total ? tripNext(st) : 'Log a distance and Rep sets off from Manali'}</span>${tripHint(st)}
      </button>`;
  }

  // After saving a session: ride the new kilometres, then unpack what
  // they brought. Returns the HTML and a function that starts it.
  function tripRide(c) {
    const g = Trip.gained(Store.getCardio(), c.id), st = g.after;
    const isToday = c.date === ymdLocal(new Date());
    const look = tripLook({ mode: c.machine, light: isToday ? lightAt(new Date(c.createdAt).getHours()) : 'day' });
    if (!c.distance && !st.done) {
      const near = st.last && st.last.km ? `near ${st.last.name}` : 'in Manali';
      return {
        html: `${tripScene(st.km, { ...look, camp: true, light: look.light === 'day' ? 'dusk' : look.light })}`,
        note: `<p class="trip-note">No distance this time, so ${look.rep ? 'Rep has set up camp' : 'the trip is camped'} ${near}. <button class="linkish" data-add-distance>Add the distance</button></p>`,
        start() {},
      };
    }
    if (g.to <= g.from) return null;
    const gifts = () => `
      ${g.finished ? `<div class="trip-finish">${Road.stamp(stampDate(st.finished).join(' '))}<p><b>You made it to Leh!</b> All ${Trip.KM} km of it.</p></div>` : ''}
      ${g.stops.length ? `<div class="trip-mail ${g.stops.length > 1 ? 'many' : ''}">${[...g.stops].reverse().map(s => `<button data-postcard="${s.id}" aria-label="Open the postcard from ${s.name}">${postcard(st.stops.find(x => x.id === s.id))}</button>`).join('')}</div>
        <p class="trip-got">${g.stops.length > 1 ? `${g.stops.length} new postcards!` : `New postcard from ${g.stops[0].name}!`}</p>` : ''}
      ${g.finds.map(f => `<div class="trip-found">${Road.find(f.id)}<span><b>${f.name}</b><span class="muted">${f.note}</span></span></div>`).join('')}
      ${g.peaks.slice(-1).map(p => `<div class="trip-found"><i>${p.icon}</i><span><b>You’ve climbed ${p.name}!</b><span class="muted">${fmtNum(st.up)} m on the treadmill so far</span></span></div>`).join('')}
      <p class="trip-note">${g.up >= 1 ? `+${fmtNum(g.up)} m climbed. ` : ''}${tripNext(st)}.</p>`;
    return {
      html: `${tripScene(g.from, look)}${Road.profile(st, g.from)}`,
      note: '<div class="trip-gifts" aria-live="polite"></div>',
      start(el) {
        const go = tripDriver(el, look), view = el.querySelector('.trip-view');
        const todo = [...g.finds.map(f => ({ km: f.km, icon: Road.find(f.id), name: f.name })), ...g.stops.map(s => ({ km: s.km, icon: '<i>📮</i>', name: s.name }))].sort((a, b) => a.km - b.km);
        const skip = roll({
          from: g.from, to: g.to, el, ms: clamp(2600 + (g.to - g.from) * 260, 3000, 8000),
          step(km) {
            go(km);
            while (todo.length && todo[0].km <= km) {
              const x = todo.shift();
              view.querySelector('.trip-pop')?.remove();
              view.insertAdjacentHTML('beforeend', `<span class="trip-pop">${x.icon}${x.name}</span>`);
              buzz(20);
            }
          },
          done() {
            view.classList.remove('rolling');
            el.querySelector('.trip-gifts').innerHTML = gifts();
            if (g.finished) { confetti(); buzz([0, 60, 40, 60, 40, 140]); } else if (g.stops.length) buzz([0, 30, 40, 60]);
          },
        });
        view.classList.add('rolling');
        if (reducedMotion()) view.classList.remove('rolling');
        view.addEventListener('click', skip);
      },
    };
  }

  // A postcard up close, with its story and a share button.
  function showPostcard(id) {
    const s = tripStatus().stops.find(x => x.id === id);
    if (!s || !s.date) return;
    UI.sheet({
      title: s.name,
      html: `<div class="trip-big">${postcard(s)}</div>
        <p class="sheet-msg" style="margin:14px 0 4px">${s.fact}</p>
        <p class="muted center" style="font-size:12.5px;margin:0 0 16px">${s.km ? 'Reached' : 'Set off'} on ${fmtDate(s.date)}</p>
        <div class="sheet-actions"><button class="btn ghost" data-close>Close</button><button class="btn primary" data-share>Share</button></div>`,
      onMount(el, api) {
        el.querySelector('[data-close]').addEventListener('click', api.close);
        let busy = false;
        el.querySelector('[data-share]').addEventListener('click', async (e) => {
          if (busy) return;
          busy = true;
          const btn = e.currentTarget;
          btn.textContent = 'Preparing…';
          try {
            const result = await ShareImage.share(await Road.image(s, tripLook({ date: stampDate(s.date) })), `postcard-${s.id}.png`, `Postcard from ${s.name}`);
            if (result === 'downloaded') UI.toast('Postcard saved');
          } catch {
            UI.toast('Couldn’t make the image. Please try again.');
          }
          btn.textContent = 'Share';
          busy = false;
        });
      },
    });
  }

  // The whole trip: look back along the road, the climb, the album.
  function openTrip() {
    const st = tripStatus(), look = tripLook(), t = st.trip;
    const days = st.finished ? daysBetween(st.started, st.finished) + 1 : 0;
    const stat = (n, l) => `<div class="stat"><div class="stat-num">${n}</div><div class="stat-lbl">${l}</div></div>`;
    const here = st.total ? `${tripNext(st)}${tripHint(st)}` : 'Log a cardio session with a distance to set off';
    UI.sheet({
      title: st.done ? 'You made it to Leh!' : Trip.NAME,
      className: 'trip-sheet',
      html: `
        ${tripScene(st.km, look)}
        <div class="trip-scrub" ${st.km ? `role="slider" tabindex="0" aria-label="Look back along the road" aria-valuemin="0" aria-valuemax="${Math.round(st.km)}" aria-valuenow="${Math.round(st.km)}"` : ''}>${Road.profile(st)}</div>
        <p class="trip-cap" aria-live="off">${here}</p>
        ${st.km >= 1 ? `<div class="row trip-tools"><span class="muted">Drag the hills to look back</span>${reducedMotion() ? '' : '<button class="btn" data-replay>▶ Replay</button>'}</div>` : ''}
        ${st.done ? `<div class="trip-finish">${Road.stamp(stampDate(st.finished).join(' '))}<p><b>${Trip.FROM} to ${Trip.TO}, done!</b> ${fmtNum(days)} day${days === 1 ? '' : 's'}, ${t.sessions} session${t.sessions === 1 ? '' : 's'} and ${fmtMins(t.minutes)} on the road. Your longest was ${fmtKm(t.longest)}.</p></div>` : ''}
        <div class="trip-stats">${stat(fmtKm(st.km), `of ${Trip.KM} km`)}${stat(`${st.got}`, `of ${Trip.STOPS.length} postcards`)}${stat(`${st.found}`, `of ${Trip.FINDS.length} surprises`)}</div>
        <h3>Climbed on the treadmill</h3>
        <div class="trip-climb">
          <span class="jline"><span class="jend">${st.lastPeak ? st.lastPeak.icon : '👟'}</span><span class="jbar"><i style="width:${(st.peakPct * 100).toFixed(1)}%"></i></span><span class="jend ${st.peak ? 'todo' : ''}">${st.peak ? st.peak.icon : '🏁'}</span></span>
          <p><b>${fmtNum(st.up)} m</b> ${!st.up ? 'so far. Log a treadmill session with an incline and the metres add up here.' : `${st.lastPeak ? `so far, higher than ${st.lastPeak.name}. ` : 'so far. '}${st.peak ? `${fmtNum(st.peak.m - st.up)} m to ${st.peak.name}.` : ''}`}</p>
        </div>
        <h3>Postcards</h3>
        <div class="trip-album">${st.stops.map(s => s.date
          ? `<button data-postcard="${s.id}" aria-label="Postcard from ${s.name}">${postcard(s)}</button>`
          : `<div class="blank"><b>?</b><span>${s.km} km</span></div>`).join('')}</div>
        <h3>Surprises on the road</h3>
        <div class="trip-finds">${st.finds.map(f => `<button class="${f.date ? '' : 'hidden-find'}" data-find="${f.id}" aria-label="${f.date ? f.name : 'Not found yet'}">${Road.find(f.id)}<span>${f.date ? f.name : '?'}</span></button>`).join('')}</div>
        <p class="muted" style="font-size:12.5px;margin:14px 0 0">Your cardio distance moves Rep along the real road from Manali, and treadmill incline adds up as metres climbed. Distances and heights are approximate.</p>
        <div class="sheet-actions"><button class="btn primary" data-close>Close</button></div>`,
      onMount(el, api) {
        const go = tripDriver(el, look), cap = el.querySelector('.trip-cap'), bar = el.querySelector('.trip-scrub'), replay = el.querySelector('[data-replay]');
        let at = st.km, stop = null;
        function show(km) {
          at = clamp(km, 0, st.km);
          go(at);
          const s = st.stops.filter(x => x.km <= at + 0.05).pop();
          if (at >= st.km - 0.05) cap.innerHTML = here;
          else cap.textContent = `${Math.abs(s.km - at) < 1.5 ? s.name : `Past ${s.name}`}${s.date ? ` · ${shortDate(s.date)}` : ''}`;
          bar.setAttribute('aria-valuenow', Math.round(at));
          bar.setAttribute('aria-valuetext', `${fmtKm(at)}, ${cap.textContent}`);
        }
        const halt = () => { if (stop) { stop(); stop = null; } };
        if (st.km) {
          const move = (e) => { const r = bar.getBoundingClientRect(); show(Road.kmAt((e.clientX - r.left) / r.width)); };
          let on = false;
          bar.addEventListener('pointerdown', (e) => { halt(); on = true; bar.setPointerCapture(e.pointerId); move(e); });
          bar.addEventListener('pointermove', (e) => { if (on) move(e); });
          ['pointerup', 'pointercancel'].forEach(n => bar.addEventListener(n, () => { on = false; }));
          bar.addEventListener('keydown', (e) => {
            const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, Home: -999, End: 999 }[e.key];
            if (d) { e.preventDefault(); halt(); show(at + d); }
          });
        }
        if (replay) replay.addEventListener('click', () => {
          if (stop) return halt();
          replay.textContent = '■ Stop';
          let live = true;
          const end = roll({ from: 0, to: st.km, el, ms: clamp(st.km * 220, 5000, 45000), step: (km) => { if (live) show(km); }, done() { replay.textContent = '▶ Replay'; stop = null; } });
          stop = () => { const keep = at; live = false; end(); live = true; show(keep); };
        });
        el.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          if (b.hasAttribute('data-close')) api.close();
          else if (b.dataset.postcard) showPostcard(b.dataset.postcard);
          else if (b.dataset.find) {
            const f = st.finds.find(x => x.id === b.dataset.find), after = Trip.STOPS.filter(s => s.km < f.km).pop();
            UI.toast(f.date ? `<b>${f.name}.</b> ${f.note}` : `Still hidden, somewhere after ${after.name}.`);
          }
        });
      },
    });
  }

  // ==================================================================
  //  WRAPPED — js/wrapped.js has the numbers and the cards; this is the
  //  full-screen story viewer and the ways into it.
  // ==================================================================
  const WRAPPED_MIN = 3;             // workouts a year needs to be worth a story
  const yearCount = (year) => gameWorkouts().filter(w => w.done && +w.date.slice(0, 4) === year && w.exercises.length).length;
  // On Today during December (the year so far) and January (last year, final).
  function wrappedSeason() {
    const now = new Date(), m = now.getMonth();
    if (m !== 11 && m !== 0) return null;
    const year = m === 0 ? now.getFullYear() - 1 : now.getFullYear();
    return yearCount(year) >= WRAPPED_MIN ? { year, key: `${year}${m === 0 ? '-final' : ''}` } : null;
  }
  function wrappedCard() {
    const s = wrappedSeason();
    if (!s || Store.getSettings().wrappedSeen === s.key) return '';
    return `
      <button class="wrapped-card" data-action="open-wrapped" data-year="${s.year}">
        <span class="wrapped-gift">🎁</span>
        <span><b>Your ${s.year} Wrapped</b><span>${s.key.endsWith('final') ? 'The whole year, in a few cards' : 'Your year so far, in a few cards'}</span></span>
        <span class="wrapped-go">›</span>
      </button>`;
  }

  function wrappedSlides(year) {
    const opts = gameOpts(), workouts = gameWorkouts().filter(w => w.done);
    const volumes = Object.fromEntries(Game.ledger(workouts, opts).map(e => [e.id, e.volume]));
    const s = Wrapped.stats(workouts, { year, now: new Date(), muscleOf: exMuscle, volumes, kgPer: unitLabel() === 'lb' ? Game.KG_PER_LB : 1 });
    return Wrapped.slides(s, {
      unit: unitLabel(), fmtTotal, stops: Journey.STOPS, accent: Store.getSettings().accent || ACCENTS[0],
      rep: Buddy.parts, body: BodyMap.svg, bossSVG: Game.bossSVG,
      bossWins: Game.wins(workouts, opts).filter(x => +x.key.slice(0, 4) === year).map(x => x.boss),
    });
  }

  // Tap right or left (or swipe) to move, like phone stories. Cards wait
  // for you; nothing moves on by itself.
  function showWrapped(year) {
    if (yearCount(year) < WRAPPED_MIN || document.querySelector('.wrapped')) return;
    const cards = wrappedSlides(year), season = wrappedSeason();
    const opener = document.activeElement;
    let at = 0, busy = false, closed = false;
    const root = document.createElement('div');
    root.className = 'wrapped';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-label', `Your ${year} Wrapped`);
    root.innerHTML = `
      <div class="wrapped-stage" aria-live="polite"></div>
      <button class="wrapped-nav prev" aria-label="Previous card"></button>
      <button class="wrapped-nav next" aria-label="Next card"></button>
      <div class="wrapped-top">
        <div class="wrapped-bars">${cards.map(() => '<i></i>').join('')}</div>
        <button class="wrapped-close" aria-label="Close">✕</button>
      </div>
      <div class="wrapped-bottom"><button class="wrapped-share">Share this card</button></div>`;
    document.body.appendChild(root);
    document.body.classList.add('sheet-open');
    const stage = root.querySelector('.wrapped-stage'), bars = root.querySelectorAll('.wrapped-bars i');

    function paint() {
      const c = cards[at];
      root.style.setProperty('--w1', c.bg[0]);
      root.style.setProperty('--w2', c.bg[1]);
      root.classList.toggle('dark-ink', c.ink !== '#ffffff');
      stage.innerHTML = Wrapped.svg(c);
      bars.forEach((b, i) => b.classList.toggle('on', i <= at));
      root.querySelector('.prev').disabled = at === 0;
      root.querySelector('.next').setAttribute('aria-label', at === cards.length - 1 ? 'Finish' : 'Next card');
      if (c.id === 'finale') { confetti(); buzz([0, 60, 40, 60, 40, 140]); } else buzz(8);
    }
    function go(step) {
      if (at + step < 0) return;
      if (at + step >= cards.length) return close();
      at += step;
      paint();
    }
    function close() {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      root.classList.add('closing');
      setTimeout(() => {
        root.remove();
        if (!document.querySelector('.sheet-root')) document.body.classList.remove('sheet-open');
        if (opener && opener.isConnected) opener.focus({ preventScroll: true });
        // Seen this season: leave Today, but say where it went.
        if (season && season.year === year && Store.getSettings().wrappedSeen !== season.key) {
          Store.setSetting('wrappedSeen', season.key);
          render();
          UI.toast('Find it any time in History → Year');
        }
      }, 220);
    }
    const onKey = (e) => {
      if (e.key === 'Escape') close();
      else if (e.key === 'ArrowRight') go(1);
      else if (e.key === 'ArrowLeft') go(-1);
    };
    document.addEventListener('keydown', onKey);
    root.querySelector('.next').addEventListener('click', () => { if (!swiped) go(1); });
    root.querySelector('.prev').addEventListener('click', () => { if (!swiped) go(-1); });
    root.querySelector('.wrapped-close').addEventListener('click', close);

    // Swipe sideways to move, down to close.
    let x0 = null, y0 = 0, swiped = false;
    root.addEventListener('touchstart', (e) => { x0 = e.touches[0].clientX; y0 = e.touches[0].clientY; swiped = false; }, { passive: true });
    root.addEventListener('touchend', (e) => {
      if (x0 == null) return;
      const dx = e.changedTouches[0].clientX - x0, dy = e.changedTouches[0].clientY - y0;
      x0 = null;
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 45) return;
      swiped = true;                 // so the tap underneath doesn't count too
      setTimeout(() => { swiped = false; }, 400);
      if (Math.abs(dx) > Math.abs(dy)) go(dx < 0 ? 1 : -1);
      else if (dy > 90) close();
    }, { passive: true });

    root.querySelector('.wrapped-share').addEventListener('click', async (e) => {
      if (busy) return;
      busy = true;
      const btn = e.currentTarget, c = cards[at];
      btn.textContent = 'Preparing…';
      try {
        const result = await ShareImage.share(await Wrapped.image(c), `wrapped-${year}-${c.id}.png`, `My ${year} Wrapped`);
        if (result === 'downloaded') UI.toast('Image saved');
      } catch {
        UI.toast('Couldn’t make the image. Please try again.');
      }
      btn.textContent = 'Share this card';
      busy = false;
    });
    paint();
    root.querySelector('.next').focus({ preventScroll: true });
  }

  // ==================================================================
  //  VIEW: TODAY  (dashboard + log workouts)
  // ==================================================================
  function todayView() {
    // No backup nag in the middle of a workout.
    return (Store.getActiveWorkout() ? '' : backupBanner() + wrappedCard()) + todayBody();
  }
  function todayBody() {
    const active = Store.getActiveWorkout();
    // The heatmap sits above the start button, but below the workout once
    // one is in progress, so logging stays at the top of the screen.
    const dash = dashboardCard() + (active ? '' : muscleCard());

    if (!active) {
      // Enforce one workout per day: if today is already logged, offer to edit
      // it instead of letting the user start a second, separate workout.
      const todayStr = ymdLocal(new Date());
      const todayDone = finishedWorkouts().find(w => w.date === todayStr && w.exercises.length);
      if (todayDone) {
        return dashboardCard() + cardioCard() + bossCard() + muscleCard() + `
          <div class="card">
            <div class="row spread">
              <div>
                <div style="font-weight:700">${esc(workoutTitle(todayDone))} ✅</div>
                <div class="muted" style="font-size:13px; margin-top:2px">Today's workout is logged · ${workoutSummary(todayDone)}</div>
              </div>
            </div>
            <button class="btn primary block" style="margin-top:14px" data-action="edit-workout" data-id="${todayDone.id}">✏️ Edit today's workout</button>
            <button class="btn danger ghost block" style="margin-top:10px" data-action="delete-workout" data-id="${todayDone.id}">Delete today's workout</button>
          </div>`;
      }
      const routines = Store.getRoutines();
      const routineCards = routines.map(r => {
        const muscles = [...new Set(r.exercises.map(ex => ex.muscle || Store.findExercise(ex.name)?.muscle || 'Other'))];
        return `
          <button class="routine-card" data-action="open-routine" data-id="${r.id}">
            <div class="routine-name">${esc(r.name)}</div>
            <div class="routine-dots">${muscles.map(muscleDot).join('')}</div>
            <div class="routine-meta">${r.exercises.length} exercise${r.exercises.length !== 1 ? 's' : ''}</div>
          </button>`;
      }).join('');
      return `${dashboardCard()}
        <div class="card">
          <h2>Start a workout</h2>
          ${routines.length
            ? `<div class="routine-row">${routineCards}</div>`
            : `<p class="muted" style="font-size:13px; margin-top:0">Tip: save any finished workout as a routine (from History) to start it with one tap next time.</p>`}
          ${finishedWorkouts().length ? '<button class="btn block suggest-btn" data-action="suggest-workout">✨ What should I train today?</button>' : ''}
          <button class="btn primary block" style="margin-top:12px" data-action="start-workout">${routines.length ? 'Start empty workout' : 'Start a workout'}</button>
        </div>
        ${cardioCard()}
        ${bossCard()}
        ${muscleCard()}`;
    }

    return dash + liveBar() + `
      <div class="card">
        <div class="row spread" style="margin-bottom:12px">
          <div style="flex:1">
            <input class="workout-name" placeholder="Workout name (optional)"
                   value="${esc(active.name || '')}" data-action="edit-name" />
            <div class="muted" style="font-size:13px; margin-top:4px">${fmtDate(active.date)} · ${workoutSummary(active)}</div>
            <div class="timer-pill" aria-label="Workout time">⏱ <span id="wo-timer" data-start="${active.startedAt || active.createdAt}">${fmtClock(Date.now() - (active.startedAt || active.createdAt))}</span></div>
          </div>
          <button class="btn primary" data-action="finish-workout" style="margin-left:10px">Finish</button>
        </div>
        ${bodyweightField(active)}
        ${easyDaySwitch(active)}
        ${exerciseBlocks(active)}
        ${addExerciseButton()}
      </div>
      <button class="btn danger ghost block" data-action="discard-workout" style="margin-bottom:14px">Discard workout</button>
      ${cardioCard()}
      ${muscleCard()}`;
  }

  // ==================================================================
  //  VIEW: EDIT  (edit a past, finished workout)
  // ==================================================================
  function editView() {
    const w = editingId ? Store.getWorkout(editingId) : null;
    if (!w) return `<div class="empty"><p>Workout not found.</p></div>`;
    return `
      <button class="btn ghost" data-action="finish-edit" style="margin-bottom:12px">‹ Done editing</button>
      <div class="card">
        <label>Workout name (optional)</label>
        <input class="workout-name" placeholder="e.g. Push day"
               value="${esc(w.name || '')}" data-action="edit-name" style="margin-bottom:12px" />
        <label>Date</label>
        <input type="date" value="${w.date}" data-action="edit-date" style="margin-bottom:12px" />
        ${bodyweightField(w)}
        ${easyDaySwitch(w)}
        ${exerciseBlocks(w)}
        ${addExerciseButton()}
      </div>
      <button class="btn danger ghost block" data-action="delete-workout" data-id="${w.id}">Delete this workout</button>`;
  }

  // ==================================================================
  //  VIEW: HISTORY
  // ==================================================================
  function historyView() {
    // Prune abandoned empty finished workouts (e.g. an "add on this day" that
    // was opened but never filled in). Safe here: a workout mid-edit lives in
    // the Edit view, never in this list.
    Store.getWorkouts().forEach(w => { if (w.done && !w.exercises.length) Store.deleteWorkout(w.id); });
    const done = finishedWorkouts();

    // Group workouts by their date (YYYY-MM-DD). A day can hold more than one.
    const byDate = {};
    for (const w of done) (byDate[w.date] ||= []).push(w);

    const cardioDates = {};
    for (const c of Store.getCardio()) cardioDates[c.date] = (cardioDates[c.date] || 0) + c.minutes;

    // First time in: land on the current month.
    if (calYear == null) { const t = new Date(); calYear = t.getFullYear(); calMonth = t.getMonth(); }

    const first = new Date(calYear, calMonth, 1);
    const monthName = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    const daysInMonth = new Date(calYear, calMonth + 1, 0).getDate();
    const leadingBlanks = (first.getDay() + 6) % 7; // Monday-first grid offset
    const todayStr = ymdLocal(new Date());

    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      .map(d => `<div class="cal-wd">${d}</div>`).join('');

    const cells = [];
    for (let i = 0; i < leadingBlanks; i++) cells.push('<div class="cal-cell empty"></div>');
    for (let d = 1; d <= daysInMonth; d++) {
      const ds = `${calYear}-${String(calMonth + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      const cls = ['cal-cell'];
      if (byDate[ds]) cls.push('has');
      if (ds === todayStr) cls.push('today');
      if (ds === selectedDate) cls.push('selected');
      // One dot per muscle group trained that day, in its colour (max 4).
      const muscles = byDate[ds] ? [...new Set(byDate[ds].flatMap(w => w.exercises.map(exMuscle)))] : [];
      const dots = muscles.length
        ? `<span class="cal-dots">${muscles.slice(0, 4).map(m => `<i style="background:${muscleColor(m)}"></i>`).join('')}</span>` : '';
      cells.push(
        `<button class="${cls.join(' ')}" data-action="select-day" data-date="${ds}">
           <span class="cal-num">${d}</span>${cardioDates[ds] ? '<i class="cal-heart" role="img" aria-label="Cardio">♥</i>' : ''}${dots}
         </button>`);
    }

    const modeToggle = `
      <div class="seg-group cal-mode">
        <button class="seg ${calMode === 'month' ? 'on' : ''}" data-action="cal-mode" data-mode="month">Month</button>
        <button class="seg ${calMode === 'year' ? 'on' : ''}" data-action="cal-mode" data-mode="year">Year</button>
      </div>`;
    if (calMode === 'year') return modeToggle + yearView(byDate, cardioDates);

    const calendar = `
      ${modeToggle}
      <div class="card">
        <div class="cal-head">
          <button class="icon big" data-action="cal-prev" aria-label="Previous month">‹</button>
          <strong>${monthName}</strong>
          <button class="icon big" data-action="cal-next" aria-label="Next month">›</button>
        </div>
        <div class="cal-grid">${weekdays}${cells.join('')}</div>
      </div>`;

    // ---- Detail panel for the selected day ----
    let detail;
    if (selectedDate) {
      const list = byDate[selectedDate] || [];
      detail = list.length
        ? list.map(w => `
          <div class="card">
            <div class="date">${esc(workoutTitle(w))}</div>
            <div class="summary" style="margin-bottom:8px">${(w.name && w.name.trim()) ? fmtDate(w.date) + ' · ' : ''}${workoutSummary(w)}${w.easy && detailOn() ? ' · 🌿 Easy day' : ''}${workoutDuration(w) ? ' · ⏱ ' + fmtMinutes(workoutDuration(w)) : ''}${w.bodyweight ? ` · ⚖️ ${w.bodyweight} ${unitLabel()}` : ''}</div>
            ${w.exercises.map(ex => `
              <div class="exercise-block">
                <strong>${muscleDot(exMuscle(ex))}${esc(ex.name)}</strong>
                ${histMeta(w, ex)}
                ${ex.note ? `<div class="hist-note">📝 ${esc(ex.note)}</div>` : ''}
                <div class="muted" style="font-size:13px; margin-top:4px">
                  ${ex.sets.map((s, i) => `${i + 1}: ${s.reps || 0}×${s.weight || 0}`).join(' &nbsp; ') || 'no sets'}${ex.sets.some(s => s.weight) ? ` <span class="unit">${unitLabel()}</span>` : ''}
                </div>
              </div>`).join('')}
            <div class="row" style="gap:10px; margin-top:14px">
              <button class="btn block" data-action="edit-workout" data-id="${w.id}">✏️ Edit</button>
              <button class="btn block" data-action="copy-workout" data-id="${w.id}">⧉ Copy</button>
              <button class="btn block" data-action="recap-workout" data-id="${w.id}">📤 Share</button>
            </div>
            <button class="btn ghost block" style="margin-top:10px" data-action="save-routine" data-id="${w.id}">⭐ Save as routine</button>
            <button class="btn danger ghost block" style="margin-top:10px" data-action="delete-workout" data-id="${w.id}">Delete</button>
          </div>`).join('')
        : (selectedDate > todayStr
            // Future day → motivational, no logging (you can't train the future yet)
            ? `<div class="card center">
                 <div style="font-size:34px">🗓️</div>
                 <p class="muted" style="margin:6px 0 2px">${fmtDate(selectedDate)}</p>
                 <p style="font-weight:600; margin:0">${futureMessage(selectedDate)}</p>
               </div>`
            // Past/today empty day → let the user backfill a workout
            : `<div class="card center">
                 <p class="muted" style="margin-top:0">No workout logged on ${fmtDate(selectedDate)}.</p>
                 <button class="btn primary block" data-action="add-on-day" data-date="${selectedDate}">+ Add a workout for this day</button>
               </div>`);
      if (selectedDate <= todayStr) detail += cardioDay(selectedDate);
    } else if (!done.length && !Store.getCardio().length) {
      detail = `<div class="empty"><div class="big">📅</div><p>No finished workouts yet.<br/>Log one in the Today tab.</p></div>`;
    } else {
      detail = `<p class="muted center" style="font-size:13px">Tap a day to see what you did.${Object.keys(cardioDates).length ? ' <i class="heart">♥</i> marks cardio.' : ''}</p>`;
    }

    return calendar + detail;
  }

  // Year at a glance: 12 mini months, each day shaded by how many sets
  // were logged. Tap a month to open it.
  function yearView(byDate, cardioDates) {
    const cardioMins = Object.entries(cardioDates).reduce((n, [d, m]) => n + (+d.slice(0, 4) === calYear ? m : 0), 0);
    const setsOn = (ds) => (byDate[ds] || []).reduce((n, w) => n + w.exercises.reduce((k, ex) => k + ex.sets.length, 0), 0);
    const level = (n) => !n ? 0 : n <= 8 ? 1 : n <= 14 ? 2 : n <= 20 ? 3 : 4;
    const todayStr = ymdLocal(new Date());
    let workouts = 0, sets = 0;
    const months = Array.from({ length: 12 }, (_, m) => {
      const first = new Date(calYear, m, 1);
      const days = new Date(calYear, m + 1, 0).getDate();
      const blanks = (first.getDay() + 6) % 7;
      let count = 0;
      const cells = Array.from({ length: blanks }, () => '<i class="yr-cell blank"></i>');
      for (let d = 1; d <= days; d++) {
        const ds = `${calYear}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
        const n = setsOn(ds);
        if (byDate[ds]) { count += byDate[ds].length; workouts += byDate[ds].length; sets += n; }
        cells.push(`<i class="yr-cell lv${level(n)} ${ds === todayStr ? 'today' : ''}"></i>`);
      }
      return `
        <button class="yr-month" data-action="open-month" data-month="${m}">
          <div class="yr-name"><span>${first.toLocaleDateString(undefined, { month: 'short' })}</span>${count ? `<b>${count}</b>` : ''}</div>
          <div class="yr-grid">${cells.join('')}</div>
        </button>`;
    }).join('');
    return `
      <div class="card">
        <div class="cal-head">
          <button class="icon big" data-action="cal-prev" aria-label="Previous year">‹</button>
          <strong>${calYear}</strong>
          <button class="icon big" data-action="cal-next" aria-label="Next year">›</button>
        </div>
        <div class="yr-summary"><span><b data-count="${workouts}">${workouts}</b> workouts</span><span><b data-count="${sets}">${sets}</b> sets</span>${cardioMins ? `<span><b data-count="${cardioMins}">${cardioMins}</b> cardio min</span>` : ''}</div>
        <div class="yr-months">${months}</div>
        ${yearCount(calYear) >= WRAPPED_MIN ? `<button class="btn block wrapped-open" data-action="open-wrapped" data-year="${calYear}">🎁 Your ${calYear} Wrapped</button>` : ''}
        <div class="yr-legend">Less <i class="yr-cell lv0"></i><i class="yr-cell lv1"></i><i class="yr-cell lv2"></i><i class="yr-cell lv3"></i><i class="yr-cell lv4"></i> More</div>
      </div>`;
  }

  // ==================================================================
  //  VIEW: PROGRESS  (interactive line charts, no library)
  //
  //  Pipeline: metricSeries() → raw {date,value} points, then
  //  bucketPoints() groups them by Day/Week/Month (body weight averages
  //  per bucket; an exercise takes its best weight per bucket), then
  //  lineChartSVG() draws the result as an inline SVG.
  // ==================================================================

  // Estimated one-rep max (Epley). Sets over 12 reps are too far from a
  // single to estimate well, so they're ignored.
  function e1rm(s) {
    const w = Number(s.weight) || 0, r = Number(s.reps) || 0;
    if (!w || !r || r > 12) return 0;
    return r === 1 ? w : w * (1 + r / 30);
  }

  // Raw time series for a metric: [{date, value, e1rm}], oldest first.
  // value = body weight, or an exercise's best weight that day.
  function metricSeries(metric) {
    const out = [];
    for (const w of finishedWorkouts()) {
      if (metric === 'bodyweight') {
        if (typeof w.bodyweight === 'number' && w.bodyweight > 0) out.push({ date: w.date, value: w.bodyweight });
      } else {
        let best = 0, bestE = 0;
        for (const ex of w.exercises) if (ex.name === metric) for (const s of ex.sets) {
          best = Math.max(best, s.weight || 0);
          bestE = Math.max(bestE, e1rm(s));
        }
        const i = w.exercises.findIndex(ex => ex.name === metric);
        if (best > 0) out.push({ date: w.date, value: best, e1rm: bestE, light: w.exercises.some(ex => ex.name === metric && isEasy(ex)), tip: sessionBits(w, i).join(' · ') });
      }
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  }

  function bucketKeyLabel(dateStr, gran) {
    const d = new Date(dateStr + 'T00:00:00');
    if (gran === 'month') return { key: dateStr.slice(0, 7), label: d.toLocaleDateString(undefined, { month: 'short', year: '2-digit' }) };
    if (gran === 'week') { const s = startOfWeek(d); return { key: ymdLocal(s), label: s.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) }; }
    return { key: dateStr, label: d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) };
  }

  // Group a raw series into buckets. Body weight → average; exercise → best (max).
  function bucketPoints(metric, gran) {
    const raw = metricSeries(metric);
    const isBw = metric === 'bodyweight';
    const buckets = new Map();
    for (const pt of raw) {
      const { key, label } = bucketKeyLabel(pt.date, gran);
      if (!buckets.has(key)) buckets.set(key, { label, values: [], e: [], easy: true, tips: [] });
      const b = buckets.get(key);
      b.values.push(pt.value);
      b.e.push(pt.e1rm || 0);
      b.easy = b.easy && !!pt.light;
      if (pt.tip) b.tips.push(pt.tip);
    }
    return [...buckets.keys()].sort().map(k => {
      const b = buckets.get(k);
      const v = isBw ? b.values.reduce((a, c) => a + c, 0) / b.values.length : Math.max(...b.values);
      // Detailed tracking: easy sessions show as hollow dots, with their details in the tooltip.
      const extra = !isBw && detailOn() ? { easy: b.easy, tip: gran === 'day' && b.tips.length === 1 ? `${b.label} · ${b.tips[0]}` : b.easy ? `${b.label} · easy` : undefined } : {};
      return { label: b.label, value: Math.round(v * 10) / 10, e1rm: isBw ? 0 : Math.round(Math.max(...b.e) * 2) / 2, ...extra };
    });
  }

  // Geometry of the last chart drawn, for the touch scrubber.
  let chartGeo = null;

  function lineChartSVG(points, { showE1rm = false, markPRs = false, goal = 0 } = {}) {
    chartGeo = null;
    if (!points.length) return `<div class="empty" style="padding:30px 10px"><p class="muted">Not enough data yet — log a few more.</p></div>`;
    const W = 320, H = 180, padL = 34, padR = 12, padT = 14, padB = 26;
    const plotW = W - padL - padR, plotH = H - padT - padB;
    const values = points.map(p => p.value).concat(showE1rm ? points.map(p => p.e1rm).filter(Boolean) : [], goal || []);
    let min = Math.min(...values), max = Math.max(...values);
    if (min === max) { min -= 1; max += 1; } // flat line → give it vertical room
    const range = max - min;
    const X = i => points.length === 1 ? padL + plotW / 2 : padL + (i / (points.length - 1)) * plotW;
    const Y = v => padT + (1 - (v - min) / range) * plotH;

    const grid = [max, (min + max) / 2, min].map(t => {
      const yy = Y(t).toFixed(1);
      return `<line x1="${padL}" y1="${yy}" x2="${W - padR}" y2="${yy}" class="chart-grid"/>
              <text x="${padL - 6}" y="${yy}" class="chart-ylabel" dominant-baseline="middle" text-anchor="end">${Math.round(t * 10) / 10}</text>`;
    }).join('');

    const linePts = points.map((p, i) => `${X(i).toFixed(1)},${Y(p.value).toFixed(1)}`).join(' ');
    const area = points.length > 1
      ? `<polygon points="${padL},${padT + plotH} ${linePts} ${padL + plotW},${padT + plotH}" class="chart-area"/>` : '';
    // pathLength="1" lets CSS animate the line drawing in, whatever its real length.
    const line = points.length > 1 ? `<polyline points="${linePts}" class="chart-line" pathLength="1"/>` : '';
    const ePts = points.map((p, i) => p.e1rm ? `${X(i).toFixed(1)},${Y(p.e1rm).toFixed(1)}` : null).filter(Boolean);
    const eLine = showE1rm && ePts.length > 1 ? `<polyline points="${ePts.join(' ')}" class="chart-line-e1rm"/>` : '';

    const goalLine = goal ? `<line x1="${padL}" y1="${Y(goal).toFixed(1)}" x2="${W - padR}" y2="${Y(goal).toFixed(1)}" class="chart-goal"/>
      <text x="${padL + 3}" y="${(Y(goal) - 4).toFixed(1)}" class="chart-goal-label">Goal ${goal}</text>` : '';

    // A point is a PR when it beats every earlier point.
    let runMax = -Infinity;
    const isPR = points.map((p, i) => { const pr = i > 0 && p.value > runMax; runMax = Math.max(runMax, p.value); return pr; });
    const dots = points.map((p, i) => markPRs && isPR[i]
      ? `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.value).toFixed(1)}" r="5" class="chart-dot pr"/>`
      : `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.value).toFixed(1)}" r="3.5" class="chart-dot${p.easy ? ' easy' : ''}"/>`).join('');
    const step = Math.max(1, Math.ceil(points.length / 5));
    // The last point is always labelled, so skip one that would touch it.
    const lastI = points.length - 1;
    const xlabels = points.map((p, i) => (i === lastI || (i % step === 0 && X(lastI) - X(i) > 34))
      ? `<text x="${X(i).toFixed(1)}" y="${H - 8}" class="chart-xlabel" text-anchor="middle">${esc(p.label)}</text>` : '').join('');
    const scrub = `<g class="chart-scrub" visibility="hidden">
        <line x1="0" y1="${padT}" x2="0" y2="${padT + plotH}" class="chart-scrub-line"/>
        <circle r="6" class="chart-scrub-dot"/>
      </g>`;

    chartGeo = { W, points, xs: points.map((p, i) => X(i)), ys: points.map(p => Y(p.value)), isPR, markPRs, showE1rm };
    return `<div class="chart-wrap">
        <svg viewBox="0 0 ${W} ${H}" class="chart" preserveAspectRatio="xMidYMid meet">${grid}${goalLine}${area}${eLine}${line}${dots}${xlabels}${scrub}</svg>
        <div class="chart-tip" hidden></div>
      </div>`;
  }

  // Move the scrubber to the point nearest a pointer position.
  function scrubChart(wrap, clientX) {
    if (!chartGeo) return;
    const svg = wrap.querySelector('svg');
    const rect = svg.getBoundingClientRect();
    const vx = (clientX - rect.left) / rect.width * chartGeo.W;
    let i = 0;
    chartGeo.xs.forEach((x, k) => { if (Math.abs(x - vx) < Math.abs(chartGeo.xs[i] - vx)) i = k; });
    const p = chartGeo.points[i];
    const g = svg.querySelector('.chart-scrub');
    g.setAttribute('visibility', 'visible');
    g.querySelector('line').setAttribute('x1', chartGeo.xs[i]);
    g.querySelector('line').setAttribute('x2', chartGeo.xs[i]);
    g.querySelector('circle').setAttribute('cx', chartGeo.xs[i]);
    g.querySelector('circle').setAttribute('cy', chartGeo.ys[i]);
    const tip = wrap.querySelector('.chart-tip');
    tip.hidden = false;
    tip.innerHTML = `<div class="chart-tip-val">${p.value}${p.unit || ''}${chartGeo.isPR[i] && chartGeo.markPRs ? ' 🏆' : ''}</div>
      <div class="chart-tip-lbl">${esc(p.tip || p.label)}${chartGeo.showE1rm && p.e1rm ? ` · 1RM ≈ ${p.e1rm}` : ''}</div>`;
    const px = chartGeo.xs[i] / chartGeo.W * rect.width;
    tip.style.left = `${Math.max(0, Math.min(rect.width - tip.offsetWidth, px - tip.offsetWidth / 2))}px`;
    if (scrubChart.last !== i) { scrubChart.last = i; buzz(5); }
  }

  // The summary + chart for the current metric/granularity. Rebuilt on its
  // own (see renderChartRegion) when only the range or 1RM line changes.
  function chartRegionHTML() {
    const points = bucketPoints(progressMetric, progressGran);
    const isBw = progressMetric === 'bodyweight';
    const showE1rm = !isBw && showE1rmLine;
    let summary = '';
    // Detailed tracking: an easy day doesn't set the headline. It shows
    // your latest normal session (if there is one) and says so.
    const normal = points.filter(p => !p.easy);
    const head = normal.length ? normal : points;
    if (points.length) {
      const cur = head[head.length - 1].value;
      const delta = Math.round((cur - head[0].value) * 10) / 10;
      const up = delta >= 0;
      const curE = head[head.length - 1].e1rm;
      summary = `
        <div class="chart-summary">
          <span class="chart-cur">${cur}<small class="unit"> ${unitLabel()}</small></span>
          ${head.length > 1 ? `<span class="chart-delta ${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${Math.abs(delta)} <span class="muted">since start</span></span>` : ''}
          ${!isBw && curE ? `<span class="chart-e1rm-now muted">1RM ≈ ${curE}</span>` : ''}
        </div>${points[points.length - 1].easy && normal.length ? '<div class="chart-easy-note muted">Your last normal session. Easy days are the hollow dots.</div>' : ''}`;
    }
    const legend = !isBw && points.length ? `
      <div class="chart-legend">
        <span><i class="lg-line"></i>Best weight</span>
        <span><i class="lg-pr"></i>PR</span>
        ${points.some(p => p.easy) ? '<span><i class="lg-easy"></i>Easy</span>' : ''}
        <button class="chip small ${showE1rm ? 'sel' : ''}" data-action="toggle-e1rm">Est. 1RM</button>
      </div>` : '';
    return summary + lineChartSVG(points, { showE1rm, markPRs: !isBw, goal: isBw ? 0 : getGoals()[progressMetric]?.target })
      + legend
      + (points.length > 1 ? `<p class="muted center chart-hint">Touch and drag the chart to see each point.</p>` : '')
      + (isBw ? '' : plateauStrip(progressMetric) + goalStrip(progressMetric));
  }
  function renderChartRegion() {
    const el = document.getElementById('chart-region');
    if (el) el.innerHTML = chartRegionHTML();
  }
  // Everything the Progress picker shows about each chartable exercise:
  // muscle, sessions, last date, best weight and a short trend.
  function progressCatalog() {
    const done = finishedWorkouts();
    const map = new Map();
    for (const w of done) for (const ex of w.exercises) {
      const best = Math.max(0, ...ex.sets.map(s => Number(s.weight) || 0));
      if (!best) continue;
      let it = map.get(ex.name);
      if (!it) map.set(ex.name, it = { name: ex.name, muscle: exMuscle(ex), sessions: 0, last: '', best: 0, byDate: {} });
      it.sessions++;
      if (w.date > it.last) it.last = w.date;
      it.best = Math.max(it.best, best);
      it.byDate[w.date] = Math.max(it.byDate[w.date] || 0, best);
    }
    const list = [...map.values()].map(it => ({ ...it, trend: Object.keys(it.byDate).sort().slice(-8).map(d => it.byDate[d]) }));
    const bw = done.filter(w => typeof w.bodyweight === 'number' && w.bodyweight > 0).sort((a, b) => (a.date < b.date ? -1 : 1));
    const body = bw.length ? { name: 'bodyweight', sessions: bw.length, last: bw[bw.length - 1].date, best: bw[bw.length - 1].bodyweight, trend: bw.slice(-8).map(w => w.bodyweight) } : null;
    return { list, body };
  }

  // A tiny trend line for picker rows.
  function sparkline(values) {
    if (values.length < 2) return '<svg class="spark" viewBox="0 0 56 20"></svg>';
    const min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
    const pts = values.map((v, i) => `${(i / (values.length - 1) * 54 + 1).toFixed(1)},${(18 - (v - min) / span * 16).toFixed(1)}`).join(' ');
    const up = values[values.length - 1] >= values[0];
    return `<svg class="spark ${up ? 'up' : 'down'}" viewBox="0 0 56 20"><polyline points="${pts}" /></svg>`;
  }

  const metricLabel = (m) => (m === 'bodyweight' ? 'Body weight' : m);
  const shortDate = (d) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  function pickerRow(it, isBody) {
    const sel = progressMetric === it.name;
    return `
      <button class="pm-row ${sel ? 'sel' : ''}" data-metric="${esc(it.name)}" data-muscle="${isBody ? '' : esc(it.muscle)}" data-search="${esc(metricLabel(it.name).toLowerCase())}">
        <span class="pm-icon">${isBody ? '⚖️' : muscleDot(it.muscle)}</span>
        <span class="pm-text">
          <span class="pm-name">${esc(metricLabel(it.name))}</span>
          <span class="pm-sub">${it.sessions} ${isBody ? 'weigh-in' : 'session'}${it.sessions > 1 ? 's' : ''} · last ${shortDate(it.last)}</span>
        </span>
        ${sparkline(it.trend)}
        <span class="pm-best"><span class="pm-val">${it.best}<small> ${unitLabel()}</small></span><span class="pm-lbl">${isBody ? 'latest' : 'best'}</span></span>
      </button>`;
  }

  // Bottom sheet to choose what to chart: search, muscle filter, and a
  // list grouped by muscle. Replaces the old sideways-scrolling chip rows.
  function openMetricPicker() {
    const { list, body } = progressCatalog();
    const muscles = MUSCLES.filter(m => list.some(it => it.muscle === m));
    if (!muscles.includes(progressMuscle)) progressMuscle = 'All';
    const groups = muscles.map(m => `
      <div class="pm-group" data-muscle="${m}">
        <div class="pm-head">${muscleDot(m)}${m}</div>
        ${list.filter(it => it.muscle === m).sort((a, b) => (a.last < b.last ? 1 : -1)).map(it => pickerRow(it)).join('')}
      </div>`).join('');
    UI.sheet({
      title: 'Choose what to chart',
      className: 'metric-sheet',
      html: `
        <div class="pm-top">
          <input class="pm-search" type="search" placeholder="Search exercises…" autocomplete="off" />
          <div class="chips pm-filters">
            ${['All', ...muscles].map(m => `<button class="chip filter-chip ${m === progressMuscle ? 'sel' : ''}" data-muscle="${m}">${m === 'All' ? 'All' : muscleDot(m) + m}</button>`).join('')}
          </div>
        </div>
        <div class="pm-list">
          ${body ? `<div class="pm-group pm-body">${pickerRow(body, true)}</div>` : ''}
          ${groups}
          <p class="muted center pm-empty" hidden>No exercises match.</p>
        </div>`,
      onMount(el, api) {
        const search = el.querySelector('.pm-search');
        const apply = () => {
          const q = search.value.trim().toLowerCase();
          let any = false;
          el.querySelectorAll('.pm-group').forEach(g => {
            let shown = 0;
            g.querySelectorAll('.pm-row').forEach(r => {
              const isBody = !r.dataset.muscle;
              const ok = (!q || r.dataset.search.includes(q)) && (isBody ? progressMuscle === 'All' : progressMuscle === 'All' || r.dataset.muscle === progressMuscle);
              r.hidden = !ok; if (ok) shown++;
            });
            g.hidden = !shown; if (shown) any = true;
          });
          el.querySelector('.pm-empty').hidden = any;
        };
        apply();
        search.addEventListener('input', apply);
        el.addEventListener('click', (e) => {
          const f = e.target.closest('.filter-chip');
          if (f) {
            progressMuscle = f.dataset.muscle;
            el.querySelectorAll('.pm-filters .filter-chip').forEach(c => c.classList.toggle('sel', c === f));
            apply();
            return;
          }
          const row = e.target.closest('.pm-row');
          if (row) { progressMetric = row.dataset.metric; buzz(15); api.close(); render(); }
        });
        // Start at the selected row.
        // Start at the selected row if it's further down (search stays pinned).
        const selRow = el.querySelector('.pm-row.sel:not([hidden])');
        if (selRow) el.scrollTop = Math.max(0, selRow.offsetTop - el.clientHeight / 2);
      },
    });
  }

  // ==================================================================
  //  STRENGTH GOALS — settings.goals = { exercise: { target, start, since } }
  //  Whether a goal is reached comes from the log, so edits and undo
  //  stay correct.
  // ==================================================================
  const getGoals = () => Store.getSettings().goals || {};
  const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00') - new Date(a + 'T00:00:00')) / 864e5);

  // Straight-line fit through the last ten weeks of sessions: how much
  // the best weight moves per day. Needs four sessions over two weeks.
  function recentPace(series) {
    if (!series.length) return null;
    const last = series[series.length - 1].date;
    const pts = series.map(p => ({ x: -daysBetween(p.date, last), y: p.value })).filter(p => p.x >= -70);
    if (pts.length < 4 || pts[pts.length - 1].x - pts[0].x < 14) return null;
    const mx = pts.reduce((n, p) => n + p.x, 0) / pts.length, my = pts.reduce((n, p) => n + p.y, 0) / pts.length;
    const sxx = pts.reduce((n, p) => n + (p.x - mx) ** 2, 0);
    return sxx ? pts.reduce((n, p) => n + (p.x - mx) * (p.y - my), 0) / sxx : null;
  }

  function goalInfo(name, target, series = metricSeries(name)) {
    const best = Math.max(0, ...series.map(p => p.value));
    const hit = series.find(p => p.value >= target);
    series = series.filter(p => !p.light); // planned light days aren’t a trend
    const info = { best, target, left: roundW(Math.max(0, target - best)), reached: hit ? hit.date : null, text: '' };
    if (hit) return info;
    const recent = series.slice(-5);
    const est = Math.max(0, ...recent.map(p => p.e1rm || 0));
    const pace = recentPace(series);
    if (pace == null) {
      info.text = 'An estimated date shows up after four sessions spread over at least two weeks.';
    } else if (pace * 7 < 0.05) {
      info.text = 'No upward trend lately, so there’s no date yet. A rep or a small plate more gets it moving.';
    } else {
      const days = Math.ceil((target - recent[recent.length - 1].value) / pace);
      const perWeek = `+${Math.round(pace * 70) / 10} ${unitLabel()} a week`;
      if (days > 365) info.text = `More than a year away at your recent pace (${perWeek}).`;
      else {
        const when = new Date(); when.setDate(when.getDate() + days);
        info.when = when;
        info.text = `Around ${when.toLocaleDateString(undefined, { day: 'numeric', month: 'long', ...(when.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) })} at your recent pace (${perWeek}).`;
      }
    }
    // Sets of eight can hide a much bigger single.
    if (est >= target) info.text += ` Your recent sets already suggest a one-rep max of about ${fmtNum(est)} ${unitLabel()}, so you could try it sooner, with a good warm-up and a spotter.`;
    return info;
  }
  // From where you were when you set the goal, to the target.
  const goalPct = (g, best) => clamp((best - g.start) / (g.target - g.start || 1) * 100, 0, 100);
  const goalBar = (g, best) => `<span class="goal-bar"><i style="width:${Math.max(3, goalPct(g, best)).toFixed(0)}%"></i></span>`;

  // Under the chart of the exercise you're looking at.
  function goalStrip(name) {
    const g = getGoals()[name];
    if (!g) return `<button class="btn ghost block goal-set" data-action="edit-goal" data-name="${esc(name)}">🎯 Set a goal for ${esc(name)}</button>`;
    const i = goalInfo(name, g.target);
    return `
      <button class="goal-strip ${i.reached ? 'reached' : ''}" data-action="edit-goal" data-name="${esc(name)}">
        <span class="row spread"><b>${i.reached ? '🎉 Goal reached' : '🎯 Goal'}: ${g.target} ${unitLabel()}</b><span class="muted">${i.reached ? esc(shortDate(i.reached)) : `${i.left} ${unitLabel()} to go`}</span></span>
        ${goalBar(g, i.best)}
        <span class="goal-text">${i.reached ? 'Tap to set your next one.' : esc(i.text)}</span>
      </button>`;
  }

  // All goals at a glance, when there's one besides the chart you're on.
  function goalsCard() {
    const goals = getGoals(), names = Object.keys(goals);
    if (!names.some(n => n !== progressMetric)) return '';
    return `
      <div class="card">
        <h2>Your goals</h2>
        ${names.map(n => {
          const i = goalInfo(n, goals[n].target);
          return `<button class="goal-row" data-action="progress-metric" data-metric="${esc(n)}" data-top="1">
            <span class="row spread"><b>${esc(n)}</b><span class="muted">${i.reached ? '🎉 reached' : `${i.best} / ${goals[n].target} ${unitLabel()}`}</span></span>
            ${goalBar(goals[n], i.best)}</button>`;
        }).join('')}
      </div>`;
  }

  // Party time when the set you just ticked reaches a goal.
  function cheerGoal(workout, before) {
    const hits = goalsHit(workout);
    if (workout.done || hits.length <= before) return false;
    const g = hits[hits.length - 1];
    buzz([0, 60, 40, 60, 40, 160]); confetti();
    Buddy.react('pr', `GOAL! ${g.target} ${unitLabel()} on ${g.name}! 🎯🏆`);
    return true;
  }

  function editGoal(name) {
    const goals = getGoals(), g = goals[name], series = metricSeries(name);
    const best = Math.max(0, ...series.map(p => p.value));
    const done = g && best >= g.target;
    const round = best < (unitLabel() === 'lb' ? 60 : 30) ? 5 : 10;
    const first = Math.floor(best / round) * round + round;
    const ideas = [first, first + round, first + round * 2];
    UI.sheet({
      title: `Goal for ${esc(name)}`,
      html: `
        <p class="sheet-msg" style="margin-bottom:14px">Your best so far is ${best} ${unitLabel()}.</p>
        <div class="goal-input">
          <button class="btn" data-d="-1" aria-label="Less">−</button>
          <label><input type="number" inputmode="decimal" step="any" min="0" aria-label="Target weight" value="${g && !done ? g.target : ideas[0]}"><span>${unitLabel()}</span></label>
          <button class="btn" data-d="1" aria-label="More">+</button>
        </div>
        <div class="chips goal-ideas">${ideas.map(v => `<button class="chip" data-v="${v}">${v} ${unitLabel()}</button>`).join('')}</div>
        <p class="goal-note" aria-live="polite"></p>
        <button class="btn primary block" data-save>${g && !done ? 'Update goal' : 'Set goal'}</button>
        ${g ? '<button class="btn ghost block" style="margin-top:10px" data-remove>Remove goal</button>' : ''}`,
      onMount(el, api) {
        const input = el.querySelector('input'), note = el.querySelector('.goal-note'), save = el.querySelector('[data-save]');
        const value = () => roundW(parseFloat(input.value) || 0);
        const refresh = () => {
          const v = value();
          save.disabled = !(v > best);
          note.textContent = !v ? 'Pick a weight to aim for.' : v <= best ? 'You’ve already lifted that. Aim a bit higher!' : goalInfo(name, v, series).text;
          el.querySelectorAll('[data-v]').forEach(c => c.classList.toggle('sel', +c.dataset.v === v));
        };
        input.addEventListener('input', refresh);
        el.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (!b) return;
          if (b.dataset.d) { input.value = roundW(Math.max(0, value() + b.dataset.d * weightStep())); buzz(8); refresh(); }
          else if (b.dataset.v) { input.value = b.dataset.v; buzz(8); refresh(); }
          else if (b.hasAttribute('data-save')) {
            Store.setSetting('goals', { ...getGoals(), [name]: { target: value(), start: best, since: ymdLocal(new Date()) } });
            api.close(); render(); buzz(20);
            Buddy.react('cheer', `${value()} ${unitLabel()}! We’re going to get there 🎯`);
          } else if (b.hasAttribute('data-remove')) {
            const before = getGoals(), { [name]: gone, ...rest } = before;
            Store.setSetting('goals', rest);
            api.close(); render();
            UI.toast('Goal removed', { action: 'Undo', onAction: () => { Store.setSetting('goals', { ...getGoals(), [name]: gone }); render(); } });
          }
        });
        refresh();
      },
    });
  }

  // Goals this workout reaches for the first time. While it's still going,
  // only ticked sets count.
  function goalsHit(w) {
    return Object.entries(getGoals()).filter(([name, g]) => {
      const top = Math.max(0, ...w.exercises.filter(ex => ex.name === name)
        .flatMap(ex => ex.sets.filter(s => w.done || s.done).map(s => Number(s.weight) || 0)));
      return top >= g.target && !finishedWorkouts().some(x => x.id !== w.id && x.exercises.some(ex => ex.name === name && ex.sets.some(s => s.weight >= g.target)));
    }).map(([name, g]) => ({ name, target: g.target }));
  }

  // Two halves once there is cardio to show: lifting and cardio.
  function progressView() {
    if (!Store.getCardio().length) return strengthProgress();
    const tab = progressTab || (finishedWorkouts().length ? 'strength' : 'cardio');
    return `
      <div class="seg-group cal-mode">
        ${[['strength', 'Strength'], ['cardio', 'Cardio']].map(([k, l]) => `<button class="seg ${k === tab ? 'on' : ''}" data-action="progress-tab" data-tab="${k}">${l}</button>`).join('')}
      </div>` + (tab === 'cardio' ? cardioProgress() : strengthProgress());
  }
  function strengthProgress() {
    const done = finishedWorkouts();
    if (!done.length) {
      return `<div class="empty"><div class="big">📈</div><p>Finish some workouts to see progress.</p></div>`;
    }
    const { list, body } = progressCatalog();
    if (!body && !list.length) {
      return `<div class="empty"><div class="big">📈</div><p>Log some weights (or your body weight) to see charts.</p></div>`;
    }
    // Keep the selected metric valid.
    const current = progressMetric === 'bodyweight' ? body : list.find(it => it.name === progressMetric);
    if (!current) progressMetric = body ? 'bodyweight' : [...list].sort((a, b) => (a.last < b.last ? 1 : -1))[0].name;
    const cur = progressMetric === 'bodyweight' ? body : list.find(it => it.name === progressMetric);
    const isBody = progressMetric === 'bodyweight';

    // Quick switch: body weight + the exercises you trained most recently.
    // (The one being charted is already on the big button, so it's left out.)
    const others = [...(body ? [body] : []), ...[...list].sort((a, b) => (a.last < b.last ? 1 : -1))]
      .filter(it => it.name !== progressMetric).slice(0, 4);
    const quick = others.map(it => {
      const b = it.name === 'bodyweight';
      return `<button class="chip quick-metric ${it.name === progressMetric ? 'sel' : ''}" data-action="progress-metric" data-metric="${esc(it.name)}">${b ? '<i class="qm-emoji">⚖️</i>' : muscleDot(it.muscle)}<span>${esc(metricLabel(it.name))}</span></button>`;
    }).join('');

    const grans = ['day', 'week', 'month'].map(g =>
      `<button class="seg ${g === progressGran ? 'on' : ''}" data-action="progress-gran" data-gran="${g}">${g[0].toUpperCase() + g.slice(1)}</button>`).join('');
    const total = list.length + (body ? 1 : 0);

    return `
      <div class="card">
        <button class="metric-picker" data-action="open-metric-picker">
          <span class="pm-icon big">${isBody ? '⚖️' : muscleDot(cur.muscle)}</span>
          <span class="pm-text">
            <span class="pm-name">${esc(metricLabel(progressMetric))}</span>
            <span class="pm-sub">${isBody ? `${cur.sessions} weigh-in${cur.sessions > 1 ? 's' : ''} · last ${shortDate(cur.last)}`
              : `${esc(cur.muscle)} · ${cur.sessions} session${cur.sessions > 1 ? 's' : ''} · best ${cur.best} ${unitLabel()}`}</span>
          </span>
          <span class="pm-change">${total > 1 ? `All ${total}` : ''} <span class="chev">▾</span></span>
        </button>
        ${total > 1 ? `<div class="quick-metrics">${quick}</div>` : ''}
        <div class="seg-group">${grans}</div>
        <div id="chart-region">${chartRegionHTML()}</div>
      </div>
      ${goalsCard()}
      ${journeyCard()}
      ${trophiesCard()}`;
  }

  // ==================================================================
  //  ACHIEVEMENTS — milestones computed from your data (nothing extra is
  //  stored except which ones you've already seen). Totals only, no
  //  streaks: missing a day never takes anything away.
  // ==================================================================
  function achievementStats() {
    const done = finishedWorkouts().slice().sort((a, b) => (isBefore(a, b) ? -1 : 1));
    const goal = Store.getSettings().weeklyGoal;
    let sets = 0, prs = 0, bw1 = false, bw15 = false, big = false, early = false, late = false;
    const best = {}, perWeek = {}, musclesPerWeek = {}, names = new Set();
    let lastBw = 0;
    for (const w of done) {
      if (typeof w.bodyweight === 'number' && w.bodyweight > 0) lastBw = w.bodyweight;
      const wk = weekKey(new Date(w.date + 'T00:00:00'));
      perWeek[wk] = (perWeek[wk] || 0) + 1;
      musclesPerWeek[wk] ||= new Set();
      if (w.startedAt) {
        const h = new Date(w.startedAt).getHours();
        if (h < 7) early = true;
        if (h >= 21) late = true;
      }
      for (const ex of w.exercises) {
        names.add(ex.name);
        musclesPerWeek[wk].add(exMuscle(ex));
        let top = 0;
        for (const s of ex.sets) {
          if (!(s.reps || s.weight)) continue;
          sets++;
          top = Math.max(top, s.weight || 0);
        }
        if (best[ex.name] != null && top > best[ex.name]) prs++;
        if (top) best[ex.name] = Math.max(best[ex.name] || 0, top);
        if (lastBw && top >= lastBw) bw1 = true;
        if (lastBw && top >= lastBw * 1.5) bw15 = true;
        if (top >= bigLiftThreshold()) big = true;
      }
    }
    const goalWeeks = Object.values(perWeek).filter(n => goal && n >= goal).length;
    const allSix = ['Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core'];
    const rounded = Object.values(musclesPerWeek).some(set => allSix.every(m => set.has(m)));
    return { workouts: done.length, sets, prs, goalWeeks, rounded, bw1, bw15, big, early, late, exercises: names.size };
  }
  const bigLiftThreshold = () => unitLabel() === 'lb' ? 225 : 100;

  const ACHIEVEMENTS = [
    { id: 'w1', icon: '🎯', title: 'First rep', desc: 'Finish your first workout.', of: s => [s.workouts, 1] },
    { id: 'w10', icon: '🔟', title: 'Ten down', desc: 'Finish 10 workouts.', of: s => [s.workouts, 10] },
    { id: 'w25', icon: '🥉', title: 'Regular', desc: 'Finish 25 workouts.', of: s => [s.workouts, 25] },
    { id: 'w50', icon: '🥈', title: 'Committed', desc: 'Finish 50 workouts.', of: s => [s.workouts, 50] },
    { id: 'w100', icon: '🥇', title: 'Centurion', desc: 'Finish 100 workouts.', of: s => [s.workouts, 100] },
    { id: 's100', icon: '💯', title: '100 sets', desc: 'Log 100 sets in total.', of: s => [s.sets, 100] },
    { id: 's500', icon: '🧱', title: '500 sets', desc: 'Log 500 sets in total.', of: s => [s.sets, 500] },
    { id: 's1000', icon: '🏔️', title: '1,000 sets', desc: 'Log 1,000 sets in total.', of: s => [s.sets, 1000] },
    { id: 'pr1', icon: '🏆', title: 'First PR', desc: 'Lift more than your previous best on any exercise.', of: s => [s.prs, 1] },
    { id: 'pr10', icon: '👑', title: 'PR machine', desc: 'Set 10 personal records.', of: s => [s.prs, 10] },
    { id: 'g1', icon: '✅', title: 'Goal getter', desc: 'Hit your weekly goal in any week.', of: s => [s.goalWeeks, 1] },
    { id: 'g10', icon: '📆', title: 'Ten good weeks', desc: 'Hit your weekly goal in 10 different weeks (they don’t need to be in a row).', of: s => [s.goalWeeks, 10] },
    { id: 'round', icon: '🧩', title: 'Well-rounded', desc: 'Train chest, back, shoulders, arms, legs and core in the same week.', of: s => [s.rounded ? 1 : 0, 1] },
    { id: 'var10', icon: '🗂️', title: 'Explorer', desc: 'Log 10 different exercises.', of: s => [s.exercises, 10] },
    { id: 'bw1', icon: '💪', title: 'Bodyweight club', desc: 'Lift your own body weight on any exercise.', of: s => [s.bw1 ? 1 : 0, 1] },
    { id: 'bw15', icon: '🦍', title: '1.5× club', desc: 'Lift one and a half times your body weight.', of: s => [s.bw15 ? 1 : 0, 1] },
    { id: 'big', icon: '🔩', title: '100 club', desc: () => `Lift ${bigLiftThreshold()} ${unitLabel()} in a single set.`, of: s => [s.big ? 1 : 0, 1] },
    { id: 'early', icon: '🌅', title: 'Early bird', desc: 'Start a workout before 7 am.', of: s => [s.early ? 1 : 0, 1] },
    { id: 'late', icon: '🦉', title: 'Night owl', desc: 'Start a workout after 9 pm.', of: s => [s.late ? 1 : 0, 1] },
  ];

  const achDesc = (a) => typeof a.desc === 'function' ? a.desc() : a.desc;

  function achievementStatus() {
    const s = achievementStats();
    return ACHIEVEMENTS.map(a => {
      const [cur, target] = a.of(s);
      return { ...a, cur: Math.min(cur, target), target, unlocked: cur >= target };
    });
  }
  // Achievements unlocked since last checked; marks them seen.
  function takeNewAchievements() {
    const unlocked = achievementStatus().filter(a => a.unlocked);
    const seen = Store.getSettings().seenAchievements || [];
    const fresh = unlocked.filter(a => !seen.includes(a.id));
    if (fresh.length) Store.setSetting('seenAchievements', unlocked.map(a => a.id));
    return fresh;
  }

  function trophiesCard() {
    const list = achievementStatus();
    const got = list.filter(a => a.unlocked).length;
    const newIds = new Set(takeNewAchievements().map(a => a.id));
    // Collapsed: unlocked first, then the closest to unlocking.
    const ordered = list.slice().sort((a, b) => (b.unlocked - a.unlocked) || (b.cur / b.target - a.cur / a.target));
    const shown = showAllTrophies ? ordered : ordered.slice(0, 8);
    return `
      <div class="card">
        <div class="row spread"><h2 style="margin:0">Trophies</h2><span class="muted" style="font-size:13px">${got} / ${list.length}</span></div>
        <div class="trophy-grid">
          ${shown.map(a => `
            <button class="trophy ${a.unlocked ? 'got' : ''}" data-action="trophy" data-id="${a.id}">
              ${newIds.has(a.id) ? '<span class="trophy-new">NEW</span>' : ''}
              <span class="trophy-icon">${a.icon}</span>
              <span class="trophy-title">${a.title}</span>
              ${a.unlocked ? '' : `<span class="trophy-bar"><i style="width:${(a.cur / a.target * 100).toFixed(0)}%"></i></span>`}
            </button>`).join('')}
        </div>
        <button class="btn ghost block" style="margin-top:10px" data-action="toggle-trophies">${showAllTrophies ? 'Show fewer' : `See all ${list.length}`}</button>
      </div>`;
  }

  function showTrophy(id) {
    const a = achievementStatus().find(x => x.id === id);
    if (!a) return;
    UI.sheet({
      html: `
        <div class="center">
          <div class="trophy-big ${a.unlocked ? 'got' : ''}">${a.icon}</div>
          <h2 style="margin:10px 0 4px">${a.title}</h2>
          <p class="muted" style="margin:0 0 14px">${esc(achDesc(a))}</p>
          ${a.unlocked
            ? `<div class="pr-line" style="justify-content:center"><span>Unlocked ✓</span></div>`
            : `<div class="trophy-bar big"><i style="width:${(a.cur / a.target * 100).toFixed(0)}%"></i></div>
               <p class="muted" style="font-size:13px">${a.cur} / ${a.target}</p>`}
          <button class="btn primary block" style="margin-top:12px" data-close>OK</button>
        </div>`,
      onMount(el, api) { el.querySelector('[data-close]').addEventListener('click', api.close); },
    });
  }

  // ==================================================================
  //  VIEW: SETTINGS  (goal + templates + export/import + reset)
  // ==================================================================
  function settingsView() {
    const goal = Store.getSettings().weeklyGoal;
    const exs = Store.getExercises();
    const groups = MUSCLES.filter(m => exs.some(e => e.muscle === m));
    const manage = groups.map(m => `
      <div class="ex-group">
        <div class="ex-group-head">${muscleDot(m)}${m}</div>
        ${exs.filter(e => e.muscle === m).map(e => `
          <div class="ex-row">
            <span class="ex-row-name">${esc(e.name)}</span>
            <div class="row" style="gap:2px">
              <button class="icon" data-action="edit-template" data-name="${esc(e.name)}" aria-label="Edit ${esc(e.name)}">✏️</button>
              <button class="icon" data-action="delete-template" data-name="${esc(e.name)}" aria-label="Delete ${esc(e.name)}">✕</button>
            </div>
          </div>`).join('')}
      </div>`).join('');
    const st = Store.getSettings();
    const themeSeg = ['auto', 'dark', 'light'].map(t =>
      `<button class="seg ${st.theme === t ? 'on' : ''}" data-action="set-theme" data-theme="${t}">${t[0].toUpperCase() + t.slice(1)}</button>`).join('');
    const swatches = ACCENTS.map(c =>
      `<button class="swatch ${c.toLowerCase() === (st.accent || ACCENTS[0]).toLowerCase() ? 'sel' : ''}" style="--sw:${c}" data-action="set-accent" data-color="${c}" aria-label="Accent ${c}"></button>`).join('');
    return `
      <div class="card">
        <h2>Appearance</h2>
        <label>Theme</label>
        <div class="seg-group" style="margin:0 0 14px">${themeSeg}</div>
        <label>Accent colour</label>
        <div class="swatches">${swatches}</div>
      </div>

      <div class="card">
        <h2>Buddy</h2>
        <p class="muted" style="font-size:13px; margin-top:0">Rep cheers you on and now and then hops onto a button to show you a feature. Tap for a pep talk, drag to move, drag down to send on a break.</p>
        ${[['buddy', 'Show Rep', ['On', 'Off'], buddySettings().enabled ? 0 : 1],
           ['buddyQuiet', 'Speech bubbles', ['On', 'Quiet'], buddySettings().quiet ? 1 : 0],
           ['buddyTipsOn', 'Feature tips', ['On', 'Off'], buddySettings().tipsOn ? 0 : 1]].map(([key, label, opts, sel]) => `
          <label>${label}</label>
          <div class="seg-group" style="margin:0 0 12px">
            ${opts.map((o, i) => `<button class="seg ${i === sel ? 'on' : ''}" data-action="buddy-setting" data-key="${key}" data-idx="${i}">${o}</button>`).join('')}
          </div>`).join('')}
      </div>

      <div class="card">
        <h2>Detailed tracking</h2>
        <p class="muted" style="font-size:13px; margin-top:0">For when you want more than sets and reps: mark easy days so they’re never the number to beat, see the order you did each exercise in, and how long each one took.</p>
        <div class="seg-group" style="margin:0">
          ${[['1', 'On'], ['0', 'Off']].map(([v, l]) => `<button class="seg ${detailOn() === (v === '1') ? 'on' : ''}" data-action="set-detailed" data-on="${v}">${l}</button>`).join('')}
        </div>
      </div>

      <div class="card">
        <h2>Units</h2>
        <div class="seg-group" style="margin:0">
          ${['kg', 'lb'].map(u => `<button class="seg ${unitLabel() === u ? 'on' : ''}" data-action="set-unit" data-unit="${u}">${u}</button>`).join('')}
        </div>
      </div>

      <div class="card">
        <h2>Weekly goal</h2>
        <p class="muted" style="font-size:13px; margin-top:0">How many workouts you're aiming for each week. Drives the ring on the Today tab.</p>
        <div class="row" style="justify-content:center; gap:18px">
          <button class="btn stepper" data-action="goal-dec">−</button>
          <div class="center"><div style="font-size:32px; font-weight:800">${goal}</div><div class="muted" style="font-size:12px">per week</div></div>
          <button class="btn stepper" data-action="goal-inc">+</button>
        </div>
      </div>

      <div class="card">
        <h2>Cardio goal</h2>
        <p class="muted" style="font-size:13px; margin-top:0">Minutes per week. 150 is the usual health advice for moderate cardio, like a brisk incline walk.</p>
        <div class="row" style="justify-content:center; gap:18px">
          <button class="btn stepper" data-action="cardio-goal" data-d="-1" aria-label="Lower cardio goal">−</button>
          <div class="center"><div style="font-size:32px; font-weight:800">${st.cardioGoal}</div><div class="muted" style="font-size:12px">min per week</div></div>
          <button class="btn stepper" data-action="cardio-goal" data-d="1" aria-label="Raise cardio goal">+</button>
        </div>
      </div>

      <div class="card">
        <h2>Routines</h2>
        ${Store.getRoutines().length ? Store.getRoutines().map(r => `
          <div class="ex-row">
            <span class="ex-row-name">${esc(r.name)} <span class="muted" style="font-size:12px">· ${r.exercises.length} exercises</span></span>
            <div class="row" style="gap:2px">
              <button class="icon" data-action="rename-routine" data-id="${r.id}" aria-label="Rename ${esc(r.name)}">✏️</button>
              <button class="icon" data-action="delete-routine" data-id="${r.id}" aria-label="Delete ${esc(r.name)}">✕</button>
            </div>
          </div>`).join('') : '<p class="muted" style="font-size:13px; margin:0">No routines yet. Open a workout in History and tap “Save as routine”.</p>'}
      </div>

      <div class="card">
        <h2>Manage exercises</h2>
        <p class="muted" style="font-size:13px; margin-top:0">Grouped by muscle. Tap ✏️ to rename or re-tag, ✕ to remove. Past workouts keep their data.</p>
        ${manage || '<p class="muted">No exercises yet.</p>'}
        <hr class="sep" />
        <div class="stack">
          <input id="new-template" placeholder="New exercise name…" />
          <div class="row">
            ${muscleSelect('new-template-muscle', 'Other')}
            <button class="btn" data-action="add-template">Add</button>
          </div>
        </div>
      </div>

      <div class="card">
        <h2>Backup</h2>
        <p class="muted" style="font-size:13px; margin-top:0">Your data lives only on this device. Back it up somewhere safe (Drive, Files, a chat with yourself).</p>
        <div class="backup-status">
          <div>🕒 Last backup: <b>${lastBackupText()}</b></div>
          <div>${storagePersisted
            ? '🛡️ Storage is protected from automatic clearing.'
            : '⚠️ Your browser may clear this data if the phone runs low on space or the app goes unused for a while. Installing it to your home screen helps.'}</div>
        </div>
        <div class="stack">
          <button class="btn primary block" data-action="share-backup">📤 Share backup…</button>
          <button class="btn block" data-action="export">⬇︎ Download backup (.json)</button>
          <button class="btn block" data-action="import">⬆︎ Import data from file</button>
        </div>
      </div>

      <div class="card">
        <h2>Danger zone</h2>
        <button class="btn danger block" data-action="reset">Erase all data</button>
      </div>

      <p class="muted center" style="font-size:12px">Workout Tracker · offline PWA · no account, no server.</p>`;
  }

  // ==================================================================
  //  RENDER + ROUTING
  // ==================================================================
  const TITLES = { today: 'Today', history: 'History', progress: 'Progress', settings: 'Settings', edit: 'Edit workout' };
  let editingId = null;            // id of the past workout being edited (null = editing the active one)
  let editReturn = 'history';      // which view to return to after editing (Today or History)
  let calYear = null, calMonth = null; // month currently shown in the History calendar
  let selectedDate = null;         // YYYY-MM-DD tapped in the calendar (null = none)
  let calMode = 'month';           // History: 'month' calendar or 'year' overview
  let progressMetric = 'bodyweight'; // metric charted in Progress
  let progressTab = null;          // strength | cardio (null = whichever has data)
  let cardioWeek = null;           // Cardio: bar tapped in the weekly chart (null = this week)
  let cardioMachine = null;        // Cardio: machine shown in the speed chart
  let progressGran = 'day';        // Day | Week | Month bucketing
  let pickerMuscle = 'All';        // exercise picker: active muscle filter
  let pickerSearch = '';           // exercise picker: search text
  let progressMuscle = 'All';      // Progress: active muscle filter for exercises
  let bodyMode = 'sets';           // Muscles card: sets in 7 days, or how rested
  let bodySelected = null;         // muscle tapped on the Today heatmap
  let showE1rmLine = false;        // Progress: overlay estimated 1RM line
  let showAllTrophies = false;     // Progress: trophy grid expanded
  const openNotes = new Set();     // "workoutId:exIndex" with the note box open

  // The workout the editor handlers act on: the one being edited, else the active one.
  function editableWorkout() {
    return editingId ? Store.getWorkout(editingId) : Store.getActiveWorkout();
  }

  let lastRenderedView = null;
  function render() {
    let html;
    switch (currentView) {
      case 'history': html = historyView(); break;
      case 'progress': html = progressView(); break;
      case 'settings': html = settingsView(); break;
      case 'edit': html = editView(); break;
      default: html = todayView();
    }
    app.innerHTML = html;
    title.textContent = TITLES[currentView];
    tabs.forEach(t => t.classList.toggle('active', t.dataset.view === currentView));
    // Only animate + jump to top when the VIEW changes. In-place re-renders
    // (adding a set, ticking a set) keep the scroll position so the page
    // doesn't jump to the top mid-edit.
    if (currentView !== lastRenderedView) {
      if (lastRenderedView && typeof Buddy !== 'undefined') Buddy.viewChanged();
      if (!inViewTransition) { app.classList.remove('fade'); void app.offsetWidth; app.classList.add('fade'); }
      window.scrollTo(0, 0);
      playEntryAnimations();
    }
    lastRenderedView = currentView;
    moveTabIndicator();
    app.querySelectorAll('.ex-note').forEach(autoGrow);
  }

  // ---------- motion ----------
  const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // On entering a view: the goal ring fills from empty and numbers count up.
  function playEntryAnimations() {
    if (reducedMotion()) return;
    app.querySelectorAll('.ring-fill').forEach(c => {
      const target = c.getAttribute('stroke-dashoffset');
      c.style.transition = 'none';
      c.setAttribute('stroke-dashoffset', c.getAttribute('stroke-dasharray'));
      void c.getBoundingClientRect();
      c.style.transition = '';
      requestAnimationFrame(() => c.setAttribute('stroke-dashoffset', target));
    });
    app.querySelectorAll('[data-count]').forEach(el => {
      const to = Number(el.dataset.count);
      if (!to) return;
      const decimals = String(el.dataset.count).includes('.') ? 1 : 0;
      const t0 = performance.now(), dur = 700;
      (function tick(now) {
        const k = Math.min(1, (now - t0) / dur);
        const eased = 1 - Math.pow(1 - k, 3);
        el.textContent = (to * eased).toFixed(decimals);
        if (k < 1) requestAnimationFrame(tick);
      })(t0);
    });
  }

  // A pill behind the active tab that slides between tabs.
  const tabOrder = ['today', 'history', 'progress', 'settings'];
  const tabIndicator = document.createElement('span');
  tabIndicator.className = 'tab-indicator';
  document.querySelector('.tabbar').appendChild(tabIndicator);
  function moveTabIndicator() {
    const i = tabOrder.indexOf(currentView);
    if (i >= 0) tabIndicator.style.setProperty('--i', i);
  }

  // Tab switches slide left/right with the View Transitions API where the
  // browser supports it; elsewhere the plain fade is used.
  let inViewTransition = false;
  function go(view) {
    if (view !== 'edit') editingId = null;
    const from = tabOrder.indexOf(currentView), to = tabOrder.indexOf(view);
    if (document.startViewTransition && !reducedMotion() && from >= 0 && to >= 0 && from !== to) {
      document.documentElement.dataset.dir = to > from ? 'fwd' : 'back';
      inViewTransition = true;
      const t = document.startViewTransition(() => { currentView = view; render(); });
      t.finished.finally(() => { inViewTransition = false; });
      return;
    }
    currentView = view;
    render();
  }

  tabs.forEach(t => t.addEventListener('click', () => go(t.dataset.view)));

  // ==================================================================
  //  EVENT DELEGATION
  //  One listener on the container handles every button/input via
  //  data-action. Adding a feature = add a case, not a new listener.
  // ==================================================================
  app.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const { action } = el.dataset;
    // The editor actions below act on whichever workout is being edited
    // (the active one in Today, or a past one in the Edit view).
    const editable = editableWorkout();

    switch (action) {
      // ---- Today ----
      case 'start-workout': Store.startWorkout(); render(); break;
      case 'open-routine': openRoutine(el.dataset.id); break;
      case 'save-routine': {
        const w = Store.getWorkout(el.dataset.id);
        if (w) showSaveRoutine(w);
        break;
      }
      case 'rename-routine': showRenameRoutine(el.dataset.id); break;
      case 'delete-routine': {
        const before = Store.getRoutines();
        const r = before.find(x => x.id === el.dataset.id);
        Store.deleteRoutine(el.dataset.id); render();
        if (r) undoToast(`Deleted routine ${esc(r.name)}`, () => Store.setRoutines(before));
        break;
      }

      // ---- Shared editor actions (Today + Edit) ----
      case 'open-picker': openPicker(); break;
      case 'toggle-note': {
        const key = `${editable.id}:${el.dataset.ex}`;
        const ex = editable.exercises[+el.dataset.ex];
        if (openNotes.has(key) && !ex.note) openNotes.delete(key); else openNotes.add(key);
        render();
        const ta = app.querySelector(`.ex-note[data-ex="${el.dataset.ex}"]`);
        if (ta) { ta.focus(); autoGrow(ta); }
        break;
      }
      case 'body-muscle': {
        bodySelected = bodySelected === el.dataset.muscle ? null : el.dataset.muscle;
        const card = document.getElementById('muscle-card');
        if (card) card.innerHTML = muscleCardInner();
        break;
      }
      case 'body-mode': {
        bodyMode = el.dataset.mode; buzz(10);
        const card = document.getElementById('muscle-card');
        if (card) card.innerHTML = muscleCardInner();
        break;
      }
      case 'suggest-workout': showSuggestion(); break;
      case 'train-muscle': pickerMuscle = el.dataset.muscle; pickerSearch = ''; openPicker(); break;
      case 'remove-exercise': {
        const idx = +el.dataset.ex, wid = editable.id;
        const [removed] = editable.exercises.splice(idx, 1);
        Store.upsertWorkout(editable); render();
        undoToast(`Removed ${esc(removed.name)}`, () => {
          const w = Store.getWorkout(wid);
          if (!w) return;
          w.exercises.splice(Math.min(idx, w.exercises.length), 0, removed);
          Store.upsertWorkout(w);
        });
        break;
      }
      case 'move-exercise': {
        const from = +el.dataset.ex, to = from + Number(el.dataset.dir);
        const arr = editable.exercises;
        if (to < 0 || to >= arr.length) break;
        [arr[from], arr[to]] = [arr[to], arr[from]]; // swap
        Store.upsertWorkout(editable); render(); break;
      }

      case 'add-set': {
        const ex = editable.exercises[+el.dataset.ex];
        const last = ex.sets[ex.sets.length - 1];
        // Pre-fill the new set with the previous set's values (common in lifting).
        ex.sets.push(last ? { reps: last.reps, weight: last.weight, done: false } : { reps: '', weight: '', done: false });
        Store.upsertWorkout(editable); render(); break;
      }
      case 'remove-set': removeSet(editable, +el.dataset.ex, +el.dataset.si); break;
      case 'toggle-set-done': toggleSetDone(editable, +el.dataset.ex, +el.dataset.si); break;
      case 'use-target': useTarget(editable, +el.dataset.ex, el.dataset.kind); break;
      case 'toggle-easy': toggleEasy(editable, +el.dataset.ex); break;
      case 'easy-day': toggleEasyDay(editable); break;
      case 'step':
        // Pointer presses are handled in pointerdown (with hold-to-repeat);
        // only keyboard "clicks" (detail 0) step here.
        if (e.detail === 0) stepValue(el);
        break;
      case 'exercise-done': {
        // Toggle the whole exercise: mark all its sets done, or clear them.
        const ex = editable.exercises[+el.dataset.ex];
        const allDone = ex.sets.length && ex.sets.every(s => s.done);
        const goalsBefore = goalsHit(editable).length;
        ex.sets.forEach(s => { if (s.done !== !allDone) { s.done = !allDone; stampSet(editable, s); } });
        if (!allDone) buzz(60);
        lockGhost(editable);
        const ghostBeaten = withBattle(() => {
          Store.upsertWorkout(editable);
          animateNext({ finishedEx: allDone ? null : +el.dataset.ex });
        });
        if (cheerGoal(editable, goalsBefore)) break;
        if (ghostBeaten) Buddy.react('pr', pickOne(BUDDY_LINES.ghost));
        else if (!allDone) Buddy.react('cheer', pickOne(BUDDY_LINES.exerciseDone));
        break;
      }

      case 'finish-workout': {
        // Drop empty sets, then mark done.
        editable.exercises.forEach(ex => ex.sets = ex.sets.filter(s => s.reps || s.weight));
        editable.exercises = editable.exercises.filter(ex => ex.sets.length);
        if (!editable.exercises.length) { UI.toast('Log at least one set before finishing.'); return; }
        // Body weight is required on the very first workout (none recorded yet).
        const hasPriorBw = Store.getWorkouts().some(x => x.id !== editable.id && typeof x.bodyweight === 'number' && x.bodyweight > 0);
        const bwOk = typeof editable.bodyweight === 'number' && editable.bodyweight > 0;
        if (!hasPriorBw && !bwOk) {
          UI.toast('Enter your body weight to finish — it\'s required on your first workout.');
          app.querySelector('.bw-input')?.focus();
          return;
        }
        settleShakeUps(editable);
        editable.done = true;
        editable.finishedAt = Date.now();
        Store.upsertWorkout(editable);
        render();
        showRecap(editable, { fresh: true }); // closing it lands on History
        break;
      }
      case 'discard-workout': {
        const snapshot = structuredClone(editable);
        Store.deleteWorkout(editable.id); render();
        undoToast('Workout discarded', () => {
          if (Store.getActiveWorkout()) { UI.toast('Finish the current workout first.'); return; }
          Store.upsertWorkout(snapshot);
        });
        break;
      }

      // ---- Edit past workout ----
      case 'edit-workout':
        e.stopPropagation();
        editReturn = currentView === 'today' ? 'today' : 'history'; // come back here after
        editingId = el.dataset.id;
        go('edit');
        break;
      case 'recap-workout': {
        const w = Store.getWorkout(el.dataset.id);
        if (w) showRecap(w);
        break;
      }
      case 'copy-workout':
        e.stopPropagation();
        showCopyPicker(el.dataset.id);
        break;
      case 'add-on-day': {
        // Backfill a workout on a past/empty day, then open it in the editor.
        const w = Store.startWorkoutOn(el.dataset.date);
        editReturn = 'history';
        editingId = w.id;
        go('edit');
        break;
      }
      case 'finish-edit': {
        // Tidy up empty rows on the way out; drop the workout if fully emptied.
        const w = editableWorkout();
        if (w) {
          w.exercises.forEach(ex => ex.sets = ex.sets.filter(s => s.reps || s.weight));
          w.exercises = w.exercises.filter(ex => ex.sets.length);
          if (w.exercises.length) Store.upsertWorkout(w); else Store.deleteWorkout(w.id);
        }
        go(editReturn);
        break;
      }

      // ---- History (calendar) ----
      case 'select-day':
        // Toggle: tapping the selected day again clears the detail panel.
        selectedDate = (selectedDate === el.dataset.date) ? null : el.dataset.date;
        render(); break;
      case 'cal-prev':
        if (calMode === 'year') calYear--;
        else { calMonth--; if (calMonth < 0) { calMonth = 11; calYear--; } }
        selectedDate = null; render(); break;
      case 'cal-next':
        if (calMode === 'year') calYear++;
        else { calMonth++; if (calMonth > 11) { calMonth = 0; calYear++; } }
        selectedDate = null; render(); break;
      case 'cal-mode': calMode = el.dataset.mode; selectedDate = null; render(); break;
      case 'open-month': calMode = 'month'; calMonth = +el.dataset.month; selectedDate = null; render(); break;
      case 'delete-workout': {
        e.stopPropagation();
        const id = el.dataset.id;
        const snapshot = structuredClone(Store.getWorkout(id));
        Store.deleteWorkout(id);
        if (editingId === id) go(editReturn); // was deleting from the Edit view
        else render();
        if (snapshot) undoToast(`Deleted ${esc(workoutTitle(snapshot))}`, () => Store.upsertWorkout(snapshot));
        break;
      }

      // ---- Progress ----
      // These update in place (toggle classes + rebuild only the chart region),
      // so the horizontal chip rows never rebuild and keep their scroll position.
      case 'progress-tab': progressTab = el.dataset.tab; cardioWeek = null; buzz(8); render(); window.scrollTo(0, 0); break;
      case 'cardio-week': cardioWeek = +el.dataset.i; buzz(8); render(); break;
      case 'cardio-machine': cardioMachine = el.dataset.machine; render(); break;
      case 'cardio-log': openCardio({ machine: el.dataset.machine, date: el.dataset.date }); break;
      case 'cardio-edit': openCardio({ id: el.dataset.id }); break;
      case 'cardio-goal': Store.setSetting('cardioGoal', clamp(Store.getSettings().cardioGoal + el.dataset.d * 10, 30, 600)); render(); break;
      case 'progress-metric': progressMetric = el.dataset.metric; buzz(15); render();
        if (el.dataset.top) window.scrollTo({ top: 0, behavior: 'smooth' });
        break;
      case 'open-metric-picker': openMetricPicker(); break;
      case 'open-boss': showBoss(); break;
      case 'open-wrapped': showWrapped(+el.dataset.year); break;
      case 'open-race': showRace(); break;
      case 'open-journey': showJourney(); break;
      case 'open-trip': openTrip(); break;
      case 'plateau-later': postponePlateau(el.dataset.name); break;
      case 'edit-goal': editGoal(el.dataset.name); break;
      case 'progress-gran':
        progressGran = el.dataset.gran;
        document.querySelectorAll('.seg-group .seg')
          .forEach(c => c.classList.toggle('on', c.dataset.gran === progressGran));
        renderChartRegion();
        break;
      case 'trophy': showTrophy(el.dataset.id); break;
      case 'toggle-trophies': showAllTrophies = !showAllTrophies; render(); break;
      case 'toggle-e1rm': showE1rmLine = !showE1rmLine; renderChartRegion(); break;

      // ---- Settings ----
      case 'set-unit': changeUnit(el.dataset.unit); break;
      case 'set-detailed': Store.setSetting('detailed', el.dataset.on === '1'); buzz(10); render(); break;
      case 'buddy-setting': {
        const idx = +el.dataset.idx;
        const value = { buddy: idx === 0, buddyQuiet: idx === 1, buddyTipsOn: idx === 0 }[el.dataset.key];
        Store.setSetting(el.dataset.key, value);
        applyBuddySettings();
        render();
        break;
      }
      case 'set-theme': Store.setSetting('theme', el.dataset.theme); applyTheme(); render(); break;
      case 'set-accent': Store.setSetting('accent', el.dataset.color); applyTheme(); render(); break;
      case 'goal-inc': Store.setSetting('weeklyGoal', clamp(Store.getSettings().weeklyGoal + 1, 1, 14)); render(); break;
      case 'goal-dec': Store.setSetting('weeklyGoal', clamp(Store.getSettings().weeklyGoal - 1, 1, 14)); render(); break;
      case 'add-template': {
        const input = document.getElementById('new-template');
        const muscle = document.getElementById('new-template-muscle')?.value || 'Other';
        Store.addExercise(input.value, muscle);
        input.value = '';
        render(); break;
      }
      case 'edit-template':
        showExerciseEditor(el.dataset.name); break;
      case 'delete-template': {
        const before = Store.getExercises();
        Store.removeExercise(el.dataset.name); render();
        undoToast(`Removed ${esc(el.dataset.name)}`, () => Store.setExercises(before));
        break;
      }
      case 'export': exportData(); break;
      case 'share-backup': shareBackup(); break;
      case 'backup-later':
        Store.setSetting('backupSnoozeUntil', Date.now() + 3 * 86400e3);
        el.closest('.backup-banner')?.remove();
        break;
      case 'import': importData(); break;
      case 'reset':
        UI.confirm({
          title: 'Erase all data?',
          message: 'This removes every workout, cardio session, exercise and setting on this device. Export a backup first if you might want them back.',
          confirmLabel: 'Erase everything', danger: true,
        }).then(ok => {
          if (!ok) return;
          const backup = Store.exportAll();
          Store.clearAll(); render();
          UI.toast('All data erased', { action: 'Undo', duration: 8000, onAction: () => { Store.importAll(backup); render(); } });
        });
        break;
    }
  });

  // Save inputs as the user types (event delegation). We do NOT re-render
  // here, so the field keeps focus while typing.
  app.addEventListener('input', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const w = editableWorkout();
    if (!w) return;

    if (el.dataset.action === 'set-input') {
      const set = w.exercises[+el.dataset.ex].sets[+el.dataset.si];
      set[el.dataset.field] = el.value === '' ? '' : Number(el.value);
      Store.upsertWorkout(w);
      refreshBeat(el.closest('.set-row'), set);
      if (set.done) refreshLiveBar();
    } else if (el.dataset.action === 'edit-note') {
      w.exercises[+el.dataset.ex].note = el.value;
      Store.upsertWorkout(w);
      autoGrow(el);
    } else if (el.dataset.action === 'edit-name') {
      w.name = el.value;
      Store.upsertWorkout(w);
    } else if (el.dataset.action === 'edit-date' && el.value) {
      w.date = el.value; // YYYY-MM-DD from the native date picker
      Store.upsertWorkout(w);
    } else if (el.dataset.action === 'edit-bodyweight') {
      w.bodyweight = el.value === '' ? '' : Number(el.value);
      Store.upsertWorkout(w);
    }
  });

  // Chart scrubber: touch or drag across a Progress chart.
  let scrubbing = null;
  app.addEventListener('pointerdown', (e) => {
    const wrap = e.target.closest('.chart-wrap');
    if (!wrap) return;
    scrubbing = wrap;
    scrubChart(wrap, e.clientX);
  });
  app.addEventListener('pointermove', (e) => { if (scrubbing) scrubChart(scrubbing, e.clientX); });
  window.addEventListener('pointerup', () => { scrubbing = null; });
  window.addEventListener('pointercancel', () => { scrubbing = null; });

  // ==================================================================
  //  GESTURES on set rows
  //  - press and hold −/+ to keep stepping
  //  - swipe a set right to tick it, left to delete it
  //  The row has touch-action: pan-y, so vertical drags still scroll the
  //  page and only horizontal drags reach us.
  // ==================================================================
  let hold = null;        // { timeout, interval } while a −/+ is held
  let swipe = null;       // in-progress swipe state
  let suppressClick = false;
  const SWIPE_AT = 80;    // px past which releasing triggers the action

  function stopHold() {
    if (!hold) return;
    clearTimeout(hold.timeout); clearInterval(hold.interval);
    hold = null;
  }

  app.addEventListener('pointerdown', (e) => {
    if (e.button > 0) return;
    const stepBtn = e.target.closest('.step');
    if (stepBtn) {
      stopHold();
      stepValue(stepBtn);
      hold = { timeout: setTimeout(() => { if (hold) hold.interval = setInterval(() => stepValue(stepBtn), 90); }, 420) };
    }
    const row = e.target.closest('.set-row');
    if (row) swipe = { row, id: e.pointerId, x0: e.clientX, y0: e.clientY, dx: 0, active: false, armed: false };
  });

  app.addEventListener('pointermove', (e) => {
    if (!swipe || e.pointerId !== swipe.id) return;
    const dx = e.clientX - swipe.x0, dy = e.clientY - swipe.y0;
    if (!swipe.active) {
      if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) { swipe = null; stopHold(); return; }
      if (Math.abs(dx) < 12) return;
      swipe.active = true;
      stopHold();
      swipe.row.setPointerCapture(e.pointerId);
      swipe.row.classList.add('dragging');
      if (document.activeElement && swipe.row.contains(document.activeElement)) document.activeElement.blur();
    }
    swipe.dx = dx;
    swipe.row.style.transform = `translateX(${dx}px)`;
    const wrap = swipe.row.parentElement;
    wrap.classList.toggle('to-done', dx > 0);
    wrap.classList.toggle('to-del', dx < 0);
    const armed = Math.abs(dx) > SWIPE_AT;
    if (armed !== swipe.armed) { swipe.armed = armed; wrap.classList.toggle('armed', armed); if (armed) buzz(12); }
  });

  function endSwipe() {
    stopHold();
    if (!swipe) return;
    const s = swipe;
    swipe = null;
    if (!s.active) return;
    suppressClick = true;                       // the release must not also "click"
    setTimeout(() => { suppressClick = false; }, 60);
    const { row } = s;
    const w = editableWorkout();
    const exI = +row.dataset.ex, si = +row.dataset.si;
    row.classList.remove('dragging');
    const markSeen = () => { if (!Store.getSettings().swipeHintSeen) Store.setSetting('swipeHintSeen', true); };
    if (s.dx > SWIPE_AT && w) {
      markSeen();
      toggleSetDone(w, exI, si);
    } else if (s.dx < -SWIPE_AT && w) {
      markSeen();
      row.style.transform = 'translateX(-110%)';
      setTimeout(() => removeSet(w, exI, si), 160);
    } else {
      row.style.transform = '';
      row.parentElement.classList.remove('to-done', 'to-del', 'armed');
    }
  }
  // On window, so releasing outside the list still ends a hold or swipe.
  window.addEventListener('pointerup', endSwipe);
  window.addEventListener('pointercancel', endSwipe);
  // Swallow the click that follows a swipe (capture phase, before the handlers).
  app.addEventListener('click', (e) => {
    if (suppressClick) { e.stopPropagation(); e.preventDefault(); suppressClick = false; }
  }, true);

  // ==================================================================
  //  RECAP — shown when a workout is finished, and from History's Share.
  // ==================================================================
  function recapData(w) {
    const sets = w.exercises.flatMap(ex => ex.sets.filter(s => s.reps || s.weight).map(s => ({ ...s, name: ex.name })));
    const reps = sets.reduce((n, s) => n + (Number(s.reps) || 0), 0);
    const top = sets.reduce((b, s) => (s.weight || 0) > (b ? b.weight || 0 : 0) ? s : b, null);
    const perMuscle = {};
    for (const ex of w.exercises) {
      const n = ex.sets.filter(s => s.reps || s.weight).length;
      if (n) perMuscle[exMuscle(ex)] = (perMuscle[exMuscle(ex)] || 0) + n;
    }
    const muscles = Object.entries(perMuscle).sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count, color: muscleColor(name) }));
    const dur = workoutDuration(w);
    const stats = [
      dur ? { label: 'duration', value: fmtMinutes(dur) } : { label: 'exercises', value: w.exercises.length },
      { label: 'sets', value: sets.length },
      { label: 'reps', value: reps },
      top && top.weight ? { label: `top lift · ${top.name}`, value: `${top.weight} ${unitLabel()} × ${top.reps || 0}` } : { label: 'exercises', value: w.exercises.length },
    ];
    return { stats, muscles, prs: detectPRs(w), top, beat: beatCount(w) };
  }

  function showRecap(w, { fresh = false } = {}) {
    const d = recapData(w);
    const unlocked = fresh ? takeNewAchievements() : [];
    const maxCount = Math.max(1, ...d.muscles.map(m => m.count));
    const stops = fresh ? newStops(w) : [], goalWins = goalsHit(w);
    if (fresh) {
      // Un-ticked sets count once you finish, so this can be the final blow.
      const b = bossState();
      const won = b.defeated && Store.getSettings().bossCelebrated !== b.key;
      if (won) Store.setSetting('bossCelebrated', b.key);
      if (d.prs.length || unlocked.length || won || stops.length || goalWins.length) { buzz([0, 80, 40, 80, 40, 140]); beep(); confetti(); }
      else buzz([0, 60, 40, 60]);
    }
    UI.sheet({
      className: 'recap-sheet',
      html: `
        <div class="recap-head">
          ${buddySettings().enabled && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
            ? Buddy.figure({ anim: d.prs.length ? 'pr' : 'dance' })
            : `<div class="recap-emoji">${d.prs.length ? '🏆' : '💪'}</div>`}
          <div class="recap-kicker">${fresh ? 'Workout complete' : 'Workout recap'}</div>
          <h2 class="recap-title">${esc(workoutTitle(w))}</h2>
          <div class="muted">${(w.name && w.name.trim()) ? fmtDate(w.date) + ' · ' : ''}${workoutSummary(w)}</div>
        </div>
        <div class="recap-stats">
          ${d.stats.map(s => `<div class="recap-stat"><div class="recap-num">${esc(s.value)}</div><div class="recap-lbl">${esc(s.label)}</div></div>`).join('')}
        </div>
        ${recapFight(w)}
        ${recapRace(w)}
        ${goalWins.map(g => `<div class="recap-fight goal-win"><span class="recap-ghost beaten">🎯</span>
          <div><b>Goal reached: ${esc(g.name)} ${g.target} ${unitLabel()}!</b><span class="muted">You set it, you lifted it.</span></div></div>`).join('')}
        ${stops.map(s => `<div class="recap-fight"><span class="recap-ghost beaten">${s.icon}</span>
          <div><b>You’ve now lifted ${s.name}!</b><span class="muted">${fmtTotal(liftedKg())} in total · lifting journey</span></div></div>`).join('')}
        ${d.beat ? `<div class="recap-beat">▲ ${d.beat} set${d.beat > 1 ? 's' : ''} beat last time</div>` : ''}
        ${d.prs.length ? `
          <div class="recap-section">
            <div class="recap-sub">🏆 New personal record${d.prs.length > 1 ? 's' : ''}</div>
            ${d.prs.map(p => `<div class="pr-line"><strong>${esc(p.name)}</strong><span>${p.weight} ${unitLabel()}</span></div>`).join('')}
          </div>` : ''}
        ${unlocked.length ? `
          <div class="recap-section">
            <div class="recap-sub">🎉 Trophy unlocked</div>
            <div class="recap-trophies">${unlocked.map(a => `<div class="recap-trophy"><span>${a.icon}</span>${a.title}</div>`).join('')}</div>
          </div>` : ''}
        ${d.muscles.length ? `
          <div class="recap-section">
            <div class="recap-sub">Sets per muscle</div>
            ${d.muscles.map((m, i) => `
              <div class="recap-bar-row">
                <span class="recap-bar-name">${muscleDot(m.name)}${m.name}</span>
                <div class="recap-bar-track"><div class="recap-bar" style="--w:${(m.count / maxCount * 100).toFixed(0)}%; --c:${m.color}; --i:${i}"></div></div>
                <b>${m.count}</b>
              </div>`).join('')}
          </div>` : ''}
        ${w.routineId && Store.getRoutines().some(r => r.id === w.routineId) ? '' : `<button class="btn ghost block" style="margin-top:18px" data-recap="routine">⭐ Save as routine</button>`}
        <div class="sheet-actions">
          <button class="btn" data-recap="share">📤 Share</button>
          <button class="btn primary" data-recap="done">${fresh ? 'Done' : 'Close'}</button>
        </div>`,
      onMount(el, api) {
        // Grow the bars after the sheet slides in.
        setTimeout(() => el.classList.add('bars-in'), 250);
        el.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-recap]');
          if (!b) return;
          if (b.dataset.recap === 'done') { api.close(); return; }
          if (b.dataset.recap === 'routine') { showSaveRoutine(w, () => b.remove()); return; }
          b.disabled = true;
          try {
            const blob = await ShareImage.render({
              title: workoutTitle(w),
              subtitle: `${(w.name && w.name.trim()) ? fmtDate(w.date) + ' · ' : ''}${workoutSummary(w)}`,
              stats: d.stats,
              muscles: d.muscles,
              prs: d.prs.map(p => ({ name: p.name, value: `${p.weight} ${unitLabel()}` })),
            });
            const result = await ShareImage.share(blob, `workout-${w.date}.png`, workoutTitle(w));
            if (result === 'downloaded') UI.toast('Image saved to your downloads');
          } finally { b.disabled = false; }
        });
      },
      onClose() {
        if (!fresh) return;
        // Land on the finished workout in the History calendar.
        const dt = new Date(w.date + 'T00:00:00');
        calYear = dt.getFullYear(); calMonth = dt.getMonth(); selectedDate = w.date;
        go('history');
        setTimeout(() => Buddy.react(d.prs.length ? 'pr' : 'dance', pickOne(d.prs.length ? BUDDY_LINES.pr : BUDDY_LINES.finish)), 450);
      },
    });
  }

  // ---------- Units ----------
  // Switching kg ⇄ lb can also convert every stored weight, so old
  // workouts stay correct; or just relabel if they were logged wrong.
  function changeUnit(unit) {
    const from = unitLabel();
    if (unit === from) return;
    const hasData = Store.getWorkouts().some(w => w.bodyweight || w.exercises.some(ex => ex.sets.some(s => s.weight)));
    if (!hasData) { Store.setSetting('unit', unit); render(); return; }
    UI.sheet({
      title: `Switch to ${unit}?`,
      html: `
        <p class="sheet-msg">Convert the weights you've already logged (sets, body weight, routines) from ${from} to ${unit}, or keep the numbers and only change the label?</p>
        <button class="btn primary block" data-u="convert">Convert my numbers to ${unit}</button>
        <button class="btn block" style="margin-top:10px" data-u="label">Keep numbers, change label</button>
        <button class="btn ghost block" style="margin-top:10px" data-u="cancel">Cancel</button>`,
      onMount(el, api) {
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-u]');
          if (!b) return;
          if (b.dataset.u !== 'cancel') {
            if (b.dataset.u === 'convert') {
              const backup = Store.exportAll();
              Store.convertWeights(unit === 'lb' ? 2.20462 : 1 / 2.20462);
              Store.setSetting('unit', unit);
              render();
              UI.toast(`Converted to ${unit}`, { action: 'Undo', onAction: () => { Store.importAll(backup); render(); } });
            } else {
              Store.setSetting('unit', unit);
              render();
            }
          }
          api.close();
        });
      },
    });
  }

  // ---------- Routines: save / rename ----------
  function routineNameSheet({ title, value, saveLabel, onSave }) {
    UI.sheet({
      title,
      html: `
        <label>Routine name</label>
        <input type="text" id="routine-name" value="${esc(value)}" placeholder="e.g. Push day" />
        <div class="sheet-actions">
          <button class="btn ghost" data-r="cancel">Cancel</button>
          <button class="btn primary" data-r="save">${saveLabel}</button>
        </div>`,
      onMount(el, api) {
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-r]');
          if (!b) return;
          if (b.dataset.r === 'cancel') { api.close(); return; }
          const name = el.querySelector('#routine-name').value.trim();
          if (!name) { el.querySelector('#routine-name').focus(); return; }
          onSave(name);
          api.close();
        });
      },
    });
  }
  function showSaveRoutine(w, after) {
    routineNameSheet({
      title: 'Save as routine', value: w.name || '', saveLabel: 'Save',
      onSave(name) {
        Store.saveRoutineFrom(w, name);
        UI.toast(`Saved “${esc(name)}” · start it from Today`);
        if (after) after();
        render();
      },
    });
  }
  // ---------- Routine details ----------
  // Tapping a routine on Today shows what's in it first: each exercise
  // with the sets you'd start with. Start is one more tap.
  function startRoutine(id) {
    // A routine remembers its exercises; the numbers come from the
    // last time you did each one, so you're always building on it.
    const w = Store.startFromRoutine(id);
    if (w) {
      w.exercises.forEach(ex => { const fresh = prefillSets(ex.name, w); if (fresh[0].reps || fresh[0].weight) ex.sets = fresh; });
      Store.upsertWorkout(w);
    }
    buzz(30); render(); plateauHeadsUp(w);
  }
  function openRoutine(id) {
    const r = Store.getRoutines().find(x => x.id === id);
    if (!r) return;
    const probe = { id: 'routine-preview', date: ymdLocal(new Date()), exercises: [] };
    const pool = finishedWorkouts(), stuck = findPlateaus();
    const lastDone = pool.filter(w => w.routineId === id).map(w => w.date).sort().pop();
    let sets = 0;
    const rows = r.exercises.map((ex, i) => {
      const last = lastTimeFor(ex.name, probe, pool);
      const start = last && last.sets.length ? last.sets : ex.sets.filter(s => s.reps || s.weight);
      sets += start.length || ex.sets.length;
      const muscle = ex.muscle || Store.findExercise(ex.name)?.muscle || 'Other';
      const nums = !start.length ? '' : start.some(s => Number(s.weight)) ? `${start.map(fmtSet).join(' · ')} ${unitLabel()}` : `${start.map(s => s.reps || 0).join(' · ')} reps`;
      const numsOrCount = start.length ? nums : `${ex.sets.length} set${ex.sets.length !== 1 ? 's' : ''}`;
      return `
        <li class="rp-ex">
          <span class="rp-no">${i + 1}</span>
          <div class="rp-body">
            <div class="rp-name">${muscleDot(muscle)}${esc(ex.name)}${stuck[ex.name] ? ' <span class="rp-stuck">🧱 stuck</span>' : ''}</div>
            <div class="rp-sets">${numsOrCount}${last ? ` <span class="rp-when">· ${shortDate(last.date)}</span>` : ''}</div>
          </div>
        </li>`;
    }).join('');
    const muscles = [...new Set(r.exercises.map(ex => ex.muscle || Store.findExercise(ex.name)?.muscle || 'Other'))];
    UI.sheet({
      title: esc(r.name),
      className: 'routine-sheet',
      html: `
        <div class="rp-head">
          <span class="routine-dots">${muscles.map(muscleDot).join('')}</span>
          <span class="muted">${r.exercises.length} exercise${r.exercises.length !== 1 ? 's' : ''} · ${sets} set${sets !== 1 ? 's' : ''}${lastDone ? ` · last done ${shortDate(lastDone)}` : ''}</span>
        </div>
        <p class="rp-note muted">You’ll start with these numbers, from the last time you did each exercise.</p>
        <ol class="rp-list">${rows}</ol>
        <div class="sheet-actions">
          <button class="btn ghost" data-rp="cancel">Not now</button>
          <button class="btn primary" data-rp="start">Start workout</button>
        </div>`,
      onMount(el, api) {
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-rp]');
          if (!b) return;
          api.close();
          if (b.dataset.rp === 'start') startRoutine(id);
        });
      },
    });
  }
  function showRenameRoutine(id) {
    const r = Store.getRoutines().find(x => x.id === id);
    if (!r) return;
    routineNameSheet({ title: 'Rename routine', value: r.name, saveLabel: 'Save', onSave(name) { Store.renameRoutine(id, name); render(); } });
  }

  // ---------- Copy workout to a date ----------
  function showCopyPicker(sourceId) {
    const today = ymdLocal(new Date());
    UI.sheet({
      title: 'Copy workout to…',
      html: `
        <label>Date</label>
        <input type="date" id="copy-date" value="${today}" />
        <div class="sheet-actions">
          <button class="btn ghost" data-copy="cancel">Cancel</button>
          <button class="btn primary" data-copy="confirm">Copy</button>
        </div>`,
      onMount(el, api) {
        el.addEventListener('click', async (e) => {
          const b = e.target.closest('[data-copy]');
          if (!b) return;
          if (b.dataset.copy === 'cancel') { api.close(); return; }
          const date = el.querySelector('#copy-date').value;
          if (!date) return;
          const clash = Store.getWorkouts().some(w => w.done && w.date === date && w.exercises.length);
          if (clash && !(await UI.confirm({
            title: 'That day already has a workout',
            message: 'Add this as another workout on the same day?',
            confirmLabel: 'Add anyway',
          }))) return;
          const nw = Store.duplicateWorkout(sourceId, date);
          api.close();
          if (nw) { editReturn = 'history'; editingId = nw.id; go('edit'); } // open the copy to tweak
        });
      },
    });
  }

  // ---------- Edit an exercise template (rename + re-tag) ----------
  function showExerciseEditor(name) {
    const ex = Store.findExercise(name);
    if (!ex) return;
    UI.sheet({
      title: 'Edit exercise',
      html: `
        <label>Name</label>
        <input type="text" id="ex-edit-name" value="${esc(ex.name)}" />
        <label style="margin-top:12px">Muscle group</label>
        ${muscleSelect('ex-edit-muscle', ex.muscle)}
        <div class="sheet-actions">
          <button class="btn ghost" data-exedit="cancel">Cancel</button>
          <button class="btn primary" data-exedit="save">Save</button>
        </div>`,
      onMount(el, api) {
        el.addEventListener('click', (e) => {
          const b = e.target.closest('[data-exedit]');
          if (!b) return;
          if (b.dataset.exedit === 'cancel') { api.close(); return; }
          const newName = el.querySelector('#ex-edit-name').value.trim();
          const muscle = el.querySelector('#ex-edit-muscle').value;
          if (!newName) return;
          Store.updateExercise(name, newName, muscle);
          api.close();
          render();
        });
      },
    });
  }

  // ---------- Export / Import wiring ----------
  const backupName = () => `workouts-${ymdLocal(new Date())}.json`;
  function markBackedUp() {
    Store.setSetting('lastExportAt', Date.now());
    if (currentView === 'settings' || currentView === 'today') render();
  }
  function exportData() {
    const blob = new Blob([Store.exportAll()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = backupName();
    a.click();
    URL.revokeObjectURL(url);
    markBackedUp();
  }
  // Send the backup through the phone's share sheet (Drive, Files, mail,
  // a chat...). Some browsers won't share .json, so try plain text next,
  // and fall back to a download.
  async function shareBackup() {
    const text = Store.exportAll();
    const candidates = [
      new File([text], backupName(), { type: 'application/json' }),
      new File([text], backupName(), { type: 'text/plain' }),
    ];
    const file = navigator.canShare && candidates.find(f => navigator.canShare({ files: [f] }));
    if (!file) {
      exportData();
      UI.toast('Sharing files isn’t supported here — downloaded instead');
      return;
    }
    try {
      await navigator.share({ files: [file], title: 'Workout Tracker backup' });
      markBackedUp();
      UI.toast('Backup shared ✓');
    } catch (err) {
      if (err.name !== 'AbortError') { exportData(); UI.toast('Couldn’t share — downloaded instead'); }
    }
  }

  // "3 days ago" for the last backup, or "never".
  function lastBackupText() {
    const t = Store.getSettings().lastExportAt;
    if (!t) return 'never';
    const days = Math.floor((Date.now() - t) / 86400e3);
    return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`;
  }
  // Nudge on Today once there's something worth losing and the last backup
  // is over a week old (or never). "Later" hides it for 3 days.
  function backupBanner() {
    const st = Store.getSettings();
    if (finishedWorkouts().length + Store.getCardio().length < 3) return '';
    if (st.lastExportAt && Date.now() - st.lastExportAt < 7 * 86400e3) return '';
    if (st.backupSnoozeUntil && Date.now() < st.backupSnoozeUntil) return '';
    return `
      <div class="card backup-banner">
        <div class="row" style="align-items:flex-start">
          <div style="font-size:26px">🛟</div>
          <div style="flex:1">
            <div style="font-weight:700">Back up your workouts</div>
            <div class="muted" style="font-size:13px; margin-top:2px">Last backup: ${lastBackupText()}. Your data only lives on this phone.</div>
          </div>
        </div>
        <div class="row" style="margin-top:12px">
          <button class="btn ghost" style="flex:1" data-action="backup-later">Later</button>
          <button class="btn primary" style="flex:1" data-action="share-backup">Back up now</button>
        </div>
      </div>`;
  }

  // Ask the browser not to evict our storage. Installed PWAs usually get
  // this; in a normal tab the browser may say no.
  let storagePersisted = false;
  (async () => {
    try {
      if (!navigator.storage || !navigator.storage.persist) return;
      storagePersisted = await navigator.storage.persisted() || await navigator.storage.persist();
      if (currentView === 'settings') render();
    } catch { /* not supported — fine */ }
  })();
  function importData() {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'application/json,.json';
    input.onchange = () => {
      const file = input.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        try {
          Store.importAll(reader.result);
          go('history');
          UI.toast('Import successful ✓');
        } catch (err) {
          UI.alert({ title: 'Import failed', message: esc(err.message) });
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  // ---------- Workout timer ----------
  // Tick the elapsed time shown on an in-progress workout (text only, no re-render).
  setInterval(() => {
    const el = document.getElementById('wo-timer');
    if (el) el.textContent = fmtClock(Date.now() - Number(el.dataset.start));
  }, 1000);

  // ==================================================================
  //  BUDDY — what "Rep" says. js/buddy.js draws and animates it; the
  //  lines live here because they depend on your workout data.
  // ==================================================================
  const pickOne = (list) => list[Math.floor(Math.random() * list.length)];
  const BUDDY_LINES = {
    morning: ['Good morning! Ready to move? ☀️', 'Rise and grind!', 'Morning! Coffee first, then gains?'],
    afternoon: ['Afternoon! Perfect time for a session.', 'Hey! Got 30 minutes for me?', 'Midday pump, anyone? 💪'],
    evening: ['Evening! Let’s end the day strong.', 'Workout before dinner? I’ll wait.', 'Hey you. One good session tonight?'],
    night: ['Up late? Sleep is training too. 😴', 'Night owl mode! Don’t skip sleep.', 'Rest tonight, lift tomorrow. Deal?'],
    pep: [
      'One more rep. Then another.', 'Strong is built, not bought.', 'Hydrate! 💧', 'You vs. you yesterday. Go win.',
      'Small steps still move you forward.', 'Form first, ego later.', 'Consistency beats intensity.',
      'Future you says thanks!', 'Breathe out on the push. 😤', 'Rest days are part of the plan.',
      'You showed up. That’s the hardest part.', 'Light weight! …probably. 😅', 'I believe in you. Also in protein.',
      'Slow and controlled. You’ve got this.', 'Progress, not perfection.',
    ],
    cheer: ['Nice!', 'Clean!', 'Strong! 💪', 'Yes!', 'Boom!', 'Smooth!', 'That’s it!', 'Keep going!'],
    exerciseDone: ['Exercise done! ✅', 'Crushed it!', 'On to the next one!', 'Done and dusted!'],
    finish: ['Workout complete! 🎉', 'You did it! Dance break! 🕺', 'Another one in the books!'],
    beat: ['Beat last time! ▲', 'Stronger than last time! 📈', 'Progress! ▲', 'That’s a step up! 💪'],
    beatAll: ['Beat last time on EVERY set! 🔥', 'Every set better than last time! 🚀'],
    easy: ['Easy does it. Good recovery is part of the plan 🌿', 'Lighter today, stronger next time 🌿', 'Smart call. Next time we go for it! 🌿'],
    target: ['Target set: {t}. Let’s go! 🎯', '{t} today? You’ve got this! 💪', 'Locked in: {t} 🎯'],
    light: ['Light and easy today. That’s how you come back stronger 🌱', 'Easy does it! Recovery is training too 🌱'],
    range: ['New rep range, new challenge! 🔨', 'Let’s surprise those muscles! 🔨'],
    ghost: ['You beat your ghost! 👻💨', 'Bye-bye, ghost! New best workout! 👻', 'Past you can’t keep up! 👻'],
    pr: ['NEW PR! 🏆 Who IS this?!', 'Personal record! I’m so proud 🥹', 'Stronger than ever! 🏆'],
  };

  function daysSinceLastWorkout() {
    const done = finishedWorkouts();
    if (!done.length) return null;
    const last = done.reduce((a, w) => (w.date > a ? w.date : a), '');
    const ms = new Date(ymdLocal(new Date()) + 'T00:00:00') - new Date(last + 'T00:00:00');
    return Math.round(ms / 86400e3);
  }

  // Hello line: something about your week or last workout when there's
  // something to say, otherwise a time-of-day greeting.
  function buddyGreeting() {
    const h = new Date().getHours();
    const timeLine = pickOne(h >= 5 && h < 12 ? BUDDY_LINES.morning : h < 17 && h >= 12 ? BUDDY_LINES.afternoon : h < 22 && h >= 17 ? BUDDY_LINES.evening : BUDDY_LINES.night);
    const active = Store.getActiveWorkout();
    if (active) {
      const mins = Math.floor((Date.now() - (active.startedAt || active.createdAt)) / 60000);
      return mins > 0 && mins < 240 ? `Back at it — ${mins} min in. You’ve got this! 💪` : 'Back at it! You’ve got this 💪';
    }
    const cardio = Store.getCardio(), lastCardio = Cardio.sorted(cardio).pop();
    if (!finishedWorkouts().length && cardio.length) return timeLine;
    if (!finishedWorkouts().length) return 'Hi! I’m Rep, your workout buddy. Let’s log your first one!';
    const ideas = [];
    const days = daysSinceLastWorkout(), cardioDays = lastCardio ? daysBetween(lastCardio.date, ymdLocal(new Date())) : Infinity;
    if (cardio.length) {
      const left = Store.getSettings().cardioGoal - cardioMinutesThisWeek();
      if (left <= 0) ideas.push('Cardio goal for the week: done! 🚴');
      else if (left <= 40) ideas.push(`${left} more cardio minutes to hit this week’s goal. One session does it!`);
    }
    const road = tripStatus();
    if (road.total && !road.done) ideas.push(road.left <= 6 ? `Only ${fmtKm(road.left)} to ${road.next.name}! One more session? 🏔️` : `We’re past ${road.last.name} on the road to Leh. ${road.next.name} is next! 🏔️`);
    const goal = Store.getSettings().weeklyGoal, week = workoutsThisWeek();
    if (days === 0) ideas.push('Already trained today — legend! 🏆', 'Today’s done. Eat well, sleep well.');
    // Cardio days aren't rest days, so Rep doesn't miss you after one.
    else if (cardioDays < days) {
      if (cardioDays === 0) ideas.push('Cardio done today! Your heart says thanks ❤️');
      else if (days >= 2) ideas.push(`${days} days since you lifted. Your muscles are fully charged ⚡`);
    }
    else if (days >= 4) ideas.push(`It’s been ${days} days… I missed you! 🥺`);
    else if (days >= 2) ideas.push(`${days} rest days — you’re fully charged ⚡`);
    const gift = wrappedSeason();
    if (gift && Store.getSettings().wrappedSeen !== gift.key) ideas.push(`Your ${gift.year} Wrapped is here! Shall we look back together? 🎁`);
    const b = bossState();
    if (b.defeated) ideas.push(`${b.boss.name} is down! 🏆 A new boss comes Monday.`);
    else if (b.damage > 0) ideas.push(`${b.boss.name} has ${fmtNum(b.left)} health left. Let’s finish it! ⚔️`);
    else ideas.push(`${b.boss.name} is this week’s boss. Ready to fight? ⚔️`);
    const trip = Journey.status(liftedKg());
    if (trip.next && trip.pct > 0.5) ideas.push(`${fmtTotal(trip.left)} more and you’ve lifted ${trip.next.name}! ${trip.next.icon}`);
    else if (trip.last) ideas.push(`You’ve lifted ${trip.last.name} so far! ${trip.last.icon}`);
    const wall = Object.entries(findPlateaus()).sort((a, b) => b[1].sessions - a[1].sessions)[0];
    if (wall) ideas.push(`${wall[0]} hasn’t moved in ${wall[1].sessions} sessions. I have an idea for next time 🧱🔨`);
    const near = Object.entries(getGoals()).map(([name, g]) => ({ name, ...goalInfo(name, g.target) }))
      .filter(g => !g.reached).sort((a, b) => a.left / a.target - b.left / b.target)[0];
    if (near) ideas.push(`${near.left} ${unitLabel()} to your ${near.name} goal. We’re on it! 🎯`);
    if (goal && week >= goal) ideas.push('Weekly goal: smashed! Bonus round? 😎');
    else if (goal && goal - week === 1) ideas.push('Just ONE more workout to hit your weekly goal!');
    else if (week === 0) ideas.push('New week, clean slate. Let’s go!');
    else if (goal) ideas.push(`${week} of ${goal} this week. Keep it rolling!`);
    const st = Store.getSettings();
    if (finishedWorkouts().length >= 3 && (!st.lastExportAt || Date.now() - st.lastExportAt > 7 * 86400e3)) ideas.push('Psst… back up your data! 🛟');
    return ideas.length && Math.random() < 0.75 ? pickOne(ideas) : timeLine;
  }

  // Idle chatter: quiet during a workout, otherwise a pep line now and then.
  const buddyChatter = () => (Store.getActiveWorkout() ? null : pickOne(BUDDY_LINES.pep));
  const buddyTapLine = () => (Math.random() < 0.3 ? buddyGreeting() : pickOne(BUDDY_LINES.pep));


  // ---------- Feature tips: Rep hops onto a real button and explains it.
  // Each tip: the element to stand on, and what to say. Only tips whose
  // element is on screen are used; each one rests 3 days after showing.
  const TIP_REST_MS = 3 * 86400e3;
  function buddyTipCandidates() {
    const $ = (sel) => app.querySelector(sel);
    const st = Store.getSettings();
    const active = Store.getActiveWorkout();
    const list = [];
    const add = (id, sel, text) => { const el = typeof sel === 'string' ? $(sel) : sel; if (el) list.push({ id, el, text }); };
    switch (currentView) {
      case 'today':
        if (active) {
          add('add-exercise', '.add-ex-btn', 'Add exercises to this workout here ➕');
          add('plateau', '.target.plateau', 'This one’s been stuck for a while. Tap a change to shake it up! 🔨');
          add('target', '.target:not(.plateau) .target-chip.rec', 'Tap a target to fill in today’s sets. Beat last time!');
          add('tick-set', '[data-action="toggle-set-done"]:not(.on)', 'Tick a set when it’s done — or swipe the row right. I’ll cheer!');
          add('hold-stepper', '[data-action="step"]', 'Hold + or − to change numbers fast.');
          add('live-boss', '.live-row', 'Every set you tick hits the boss. Beat last time for a critical hit! ⚔️');
          add('race', '.live-row.race', 'That ghost is you, last time. Lift more on each set to pull ahead! 👻');
          add('finish', '[data-action="finish-workout"]', 'Done? Tap Finish to see your recap 🎉');
          add('notes', '[data-action="toggle-note"]', 'Add a note to any exercise — seat height, how it felt…');
        } else {
          add('start-workout', '[data-action="start-workout"]', 'Press this to start logging a workout 💪');
          add('wrapped', '.wrapped-card', 'Your year is wrapped up in here. Tap to open it! 🎁');
          add('cardio', '.cardio-btns', 'Treadmill or bike today? Log it here. It only takes a few seconds 🚴');
          add('trip', '.trip-row', 'Your cardio kilometres take us to Leh! Tap to see the road 🏔️');
          add('suggest', '.suggest-btn', 'Can’t decide? I’ll pick your most rested muscles and build the workout ✨');
          add('rest-map', '[data-action="body-mode"][data-mode="rest"]', 'See which muscles are rested and which need more time.');
          add('boss', '.boss-card', 'This week’s boss! Train to bring its health down ⚔️');
          add('routines', '[data-action="open-routine"]', 'Your routines! Tap one to see what’s in it, then start.');
          add('ring', '.ring-wrap', 'Your weekly goal ring. Fill it up! Change the goal in Settings.');
          add('heatmap', '.bm-chip:not(.zero)', 'Tap a muscle to see what you trained for it this week.');
          add('backup', '[data-action="export"], [data-action="share-backup"]', 'Back up your data here — it only lives on this phone.');
        }
        add('tab-progress', document.querySelector('.tabbar [data-view="progress"]'), 'Your charts and trophies live in Progress 📈');
        break;
      case 'history':
        add('year-view', '[data-action="cal-mode"][data-mode="year"]', 'Tap Year to see your whole year at a glance.');
        add('pick-day', '[data-action="select-day"].has', 'Tap a highlighted day to see that workout.');
        add('recap', '[data-action="recap-workout"]', 'Open the recap to share it as an image 📸');
        add('save-routine', '[data-action="save-routine"]', 'Save a workout as a routine to repeat it with one tap.');
        add('copy', '[data-action="copy-workout"]', 'Copy this workout to today in one tap.');
        add('add-past', '[data-action="add-on-day"]', 'Forgot to log? Add a workout for any day here.');
        break;
      case 'progress':
        add('cardio-progress', '[data-action="progress-tab"][data-tab="cardio"]:not(.on)', 'Your cardio has its own charts. Tap to see them ❤️');
        add('trip-card', '.trip-card', 'That’s us on the road to Leh! Tap for postcards and surprises 📮');
        add('goal', '.goal-set', 'Pick a weight to aim for and I’ll guess when we get there 🎯');
        add('granularity', '[data-action="progress-gran"]:not(.on)', 'Switch to Week or Month to see the bigger picture.');
        add('metric-picker', '.metric-picker', 'Tap here to chart any exercise — search it or filter by muscle.');
        add('quick-metric', '.quick-metric:not(.sel)', 'Your recent exercises — one tap to switch the chart.');
        add('journey', '.journey-card', 'Everything you’ve ever lifted, added up. Tap to see how far we’ve climbed! 🗺️');
        add('trophies', '[data-action="trophy"]', 'Trophies! Tap one to see how to unlock it 🏆');
        break;
      case 'settings':
        add('accent', '.swatches', 'Pick a colour — my headband changes too!');
        add('goal', '[data-action="goal-inc"]', 'Set how many workouts a week you’re aiming for.');
        add('export', '[data-action="export"]', 'Download a backup now and then. Future you will thank you.');
        break;
    }
    const seen = st.buddyTips || {}, now = Date.now();
    // Never-seen tips first (in the order above), then the oldest; skip
    // ones shown recently.
    return list.filter(t => !seen[t.id] || now - seen[t.id] > TIP_REST_MS)
      .sort((a, b) => (seen[a.id] || 0) - (seen[b.id] || 0));
  }
  function buddyTipShown(id) {
    Store.setSetting('buddyTips', { ...(Store.getSettings().buddyTips || {}), [id]: Date.now() });
  }

  function buddySettings() {
    const st = Store.getSettings();
    return { enabled: st.buddy !== false, quiet: !!st.buddyQuiet, tipsOn: st.buddyTipsOn !== false };
  }
  function applyBuddySettings() {
    const b = buddySettings();
    document.body.classList.toggle('has-buddy', b.enabled);
    Buddy.configure(b);
  }

  // ---------- Theme ----------
  // Resolve auto/dark/light, set the accent, and tint the phone's status bar.
  function applyTheme() {
    const { theme = 'dark', accent } = Store.getSettings();
    const light = theme === 'light' || (theme === 'auto' && window.matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = light ? 'light' : 'dark';
    if (accent) document.documentElement.style.setProperty('--accent', accent);
    else document.documentElement.style.removeProperty('--accent');
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  }
  window.matchMedia('(prefers-color-scheme: light)').addEventListener('change', () => {
    if (Store.getSettings().theme === 'auto') applyTheme();
  });
  applyTheme();

  // ---------- Offline badge ----------
  const offlineBadge = document.getElementById('offline-badge');
  function updateOnline() { offlineBadge.hidden = navigator.onLine; }
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();

  // ---------- boot ----------
  // Clean up any empty finished workouts left over from an abandoned backfill,
  // so stats and the "today logged" check stay accurate.
  Store.getWorkouts().forEach(w => { if (w.done && !w.exercises.length) Store.deleteWorkout(w.id); });
  // First run with trophies: count what's already earned as seen, so the
  // first recap doesn't announce a pile of old milestones.
  Buddy.init({ greet: buddyGreeting, tapLine: buddyTapLine, chatter: buddyChatter,
    tips: buddyTipCandidates, tipShown: buddyTipShown, ...buddySettings() });
  document.body.classList.toggle('has-buddy', buddySettings().enabled);
  // The boss collection starts empty in the week this feature arrives.
  if (!Store.getSettings().bossSince) Store.setSetting('bossSince', weekKey(new Date()));
  if (!Store.getSettings().seenAchievements) {
    Store.setSetting('seenAchievements', achievementStatus().filter(a => a.unlocked).map(a => a.id));
  }
  render();
})();
