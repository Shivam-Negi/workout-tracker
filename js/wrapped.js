/* ==================================================================
   wrapped.js — your year in story cards.

     Wrapped.stats(workouts, opts) → the year's numbers (no DOM)
     Wrapped.slides(stats, opts)   → [{ id, bg, ink, svg }]
     Wrapped.svg(slide, { share }) → one card as SVG
     Wrapped.image(slide)          → Promise<Blob>, the same card as a PNG

   Every card is a single SVG, 1080×1920 (the phone story size), so what
   you share looks exactly like what you see.

   opts = { year, now, unit, muscleOf(ex), colors, volumes: {workoutId: n},
            fmtTotal(kg), stops, kgPer, bossWins, bossSVG, rep, body, accent }
================================================================== */
const Wrapped = (() => {
  const W = 1080, H = 1920;
  const pad2 = (n) => String(n).padStart(2, '0');
  const day = (iso) => new Date(iso + 'T00:00:00');
  const num = (v) => Number(v) || 0;
  const filled = (ex) => ex.sets.filter(s => s.reps || s.weight);
  const top = (obj) => Object.entries(obj).sort((a, b) => b[1] - a[1]);

  // ---------------- the numbers ----------------
  // workouts: finished ones, any order, all years (older years are only
  // used to tell whether a record really was one).
  function stats(workouts, { year, now, muscleOf, volumes = {}, kgPer = 1 }) {
    const all = workouts.filter(w => w.exercises.some(ex => filled(ex).length))
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : num(a.createdAt) - num(b.createdAt)));
    const mine = all.filter(w => +w.date.slice(0, 4) === year);
    const s = {
      year, done: now.getFullYear() > year, workouts: mine.length, last: mine.length ? mine[mine.length - 1].date : null,
      sets: 0, reps: 0, kg: 0, ms: 0, timed: 0, prs: 0, days: new Set(), exercises: 0,
      months: Array.from({ length: 12 }, () => ({ workouts: 0, kg: 0 })), weekdays: Array(7).fill(0), hours: [],
      muscles: [], favourites: [], heaviest: null, improved: null,
    };
    const best = {}, muscles = {}, uses = {};
    for (const w of all) {
      const inYear = +w.date.slice(0, 4) === year;
      const d = day(w.date), kg = num(volumes[w.id]) * kgPer;
      if (inYear) {
        s.days.add(w.date);
        s.kg += kg;
        s.months[d.getMonth()].workouts++; s.months[d.getMonth()].kg += kg;
        s.weekdays[(d.getDay() + 6) % 7]++;
        if (w.startedAt) s.hours.push(new Date(w.startedAt).getHours());
        const ms = w.startedAt && w.finishedAt ? w.finishedAt - w.startedAt : 0;
        if (ms > 0 && ms < 6 * 3600e3) { s.ms += ms; s.timed++; }
      }
      const tops = {};               // an exercise added twice still counts as one
      for (const ex of w.exercises) {
        const sets = filled(ex);
        if (!sets.length) continue;
        const heavy = Math.max(...sets.map(x => num(x.weight)));
        tops[ex.name] = Math.max(tops[ex.name] || 0, heavy);
        if (!inYear) continue;
        const u = uses[ex.name] ||= { name: ex.name, sessions: new Set(), sets: 0, muscle: muscleOf(ex), tops: [] };
        u.sessions.add(w.id); u.sets += sets.length; u.muscle = muscleOf(ex);
        muscles[muscleOf(ex)] = (muscles[muscleOf(ex)] || 0) + sets.length;
        s.sets += sets.length;
        for (const x of sets) {
          s.reps += num(x.reps);
          if (num(x.weight) > (s.heaviest ? s.heaviest.weight : 0)) s.heaviest = { name: ex.name, weight: num(x.weight), reps: num(x.reps), date: w.date };
        }
      }
      for (const [name, t] of Object.entries(tops)) {
        if (!t) continue;
        if (inYear) {
          if (best[name] && t > best[name]) s.prs++;
          uses[name].tops.push(t);
        }
        best[name] = Math.max(best[name] || 0, t);
      }
    }
    s.activeDays = s.days.size;
    s.muscles = top(muscles).map(([name, sets]) => ({ name, sets, share: sets / s.sets }));
    const list = Object.values(uses).map(u => ({ ...u, sessions: u.sessions.size }));
    s.exercises = list.length;
    s.favourites = list.slice().sort((a, b) => b.sessions - a.sessions || b.sets - a.sets).slice(0, 5);
    // Biggest jump from the first session of the year to the year's best.
    s.improved = list.filter(u => u.tops.length >= 4).map(u => {
      const from = u.tops[0], to = Math.max(...u.tops);
      return { name: u.name, from, to, pct: (to - from) / from, tops: u.tops };
    }).filter(u => u.to > u.from).sort((a, b) => b.pct - a.pct)[0] || null;
    const m = s.months.reduce((b, x, i) => (x.kg > s.months[b].kg || (x.kg === s.months[b].kg && x.workouts > s.months[b].workouts) ? i : b), 0);
    s.month = s.months.filter(x => x.workouts).length >= 2 ? { index: m, ...s.months[m] } : null;
    s.style = style(s);
    return s;
  }

  // A friendly title for how you trained. First match wins.
  const MUSCLE_TITLE = {
    Legs: ['The Leg Day Legend', '🦵'], Chest: ['The Bench Boss', '🛡️'], Back: ['The Back Builder', '🧗'],
    Arms: ['The Sleeve Stretcher', '💪'], Shoulders: ['The Boulder Shoulders', '🪨'], Core: ['The Core Commander', '🧱'],
  };
  function style(s) {
    const n = s.hours.length, share = (f) => s.hours.filter(f).length / n;
    const weekend = (s.weekdays[5] + s.weekdays[6]) / (s.workouts || 1), m = s.muscles[0];
    if (n >= 5 && share(h => h >= 4 && h < 9) >= 0.5) return { title: 'The Early Bird', icon: '🌅', why: 'Most of your workouts were done before the day got going.' };
    if (n >= 5 && share(h => h >= 20 || h < 4) >= 0.5) return { title: 'The Night Owl', icon: '🦉', why: 'When others wind down, you warm up.' };
    if (s.workouts >= 5 && weekend >= 0.5) return { title: 'The Weekend Warrior', icon: '⚔️', why: 'Your weekends were made for lifting.' };
    if (m && m.share >= 0.36 && MUSCLE_TITLE[m.name]) return { title: MUSCLE_TITLE[m.name][0], icon: MUSCLE_TITLE[m.name][1], why: `${Math.round(m.share * 100)}% of your sets went to ${m.name.toLowerCase()}.` };
    if (s.exercises >= 25) return { title: 'The Explorer', icon: '🧭', why: `${s.exercises} different exercises. You like to mix it up.` };
    if (s.sets / (s.workouts || 1) >= 20) return { title: 'The Grinder', icon: '⚙️', why: `${Math.round(s.sets / s.workouts)} sets in an average workout. No half measures.` };
    if (s.prs >= 20) return { title: 'The Record Breaker', icon: '🏆', why: `${s.prs} personal records in one year.` };
    return { title: 'The All-Rounder', icon: '🎯', why: 'A bit of everything, done well.' };
  }

  // ---------------- drawing helpers ----------------
  const FONT = '-apple-system, BlinkMacSystemFont, &quot;Segoe UI&quot;, Roboto, sans-serif';
  const esc = (t) => String(t).replace(/[\u0000-\u001f]/g, ' ').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  let ctx;
  function width(text, size, weight) {
    if (typeof document === 'undefined') return String(text).length * size * 0.56;
    ctx ||= document.createElement('canvas').getContext('2d');
    ctx.font = `${weight} ${size}px -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`;
    return ctx.measureText(text).width;
  }
  function wrap(text, max, size, weight) {
    const lines = [];
    for (const word of String(text).split(/\s+/)) {
      const cur = lines[lines.length - 1];
      if (cur != null && width(`${cur} ${word}`, size, weight) <= max) lines[lines.length - 1] = `${cur} ${word}`;
      else lines.push(word);
    }
    return lines;
  }
  // Centred text that wraps onto at most `lines` rows, shrinking (down to
  // `min`) and then shortening to fit.
  function text(y, str, { size = 48, weight = 700, max = 880, lines = 1, x = W / 2, anchor = 'middle', fill = 'currentColor', opacity = 1, gap = 1.16, min = Math.round(size * 0.62) } = {}) {
    let rows;
    for (; ; size -= 2) {
      rows = wrap(str, max, size, weight);
      if (rows.length <= lines && rows.every(r => width(r, size, weight) <= max)) break;
      if (size - 2 >= min) continue;
      // Still too long at the smallest size: cut it short with an ellipsis.
      let last = rows.slice(lines - 1).join(' ');
      const cut = rows.length > lines || width(last, size, weight) > max;
      while (last.length > 1 && width(`${last}…`, size, weight) > max) last = last.slice(0, -1).trimEnd();
      rows = [...rows.slice(0, lines - 1), cut ? `${last}…` : last];
      break;
    }
    return `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}" fill="${fill}" opacity="${opacity}">${rows.map((r, i) =>
      `<tspan x="${x}" dy="${i ? Math.round(size * gap) : 0}">${esc(r)}</tspan>`).join('')}</text>`;
  }
  // Appears after `d` seconds on screen; plain in the shared image.
  const show = (d, html) => `<g class="w-in" style="--d:${d}s">${html}</g>`;
  const emoji = (x, y, size, e) => `<text x="${x}" y="${y}" font-size="${size}" text-anchor="middle">${e}</text>`;
  // A drawing from another module, placed as a nested SVG.
  const place = (x, y, w, h, box, inner, cls = '') => `<svg x="${x}" y="${y}" width="${w}" height="${h}" viewBox="${box}" class="${cls}" overflow="visible">${inner}</svg>`;
  const bar = (x, y, w, h, fill) => `<rect class="w-grow" x="${x}" y="${y}" width="${Math.max(h, w).toFixed(1)}" height="${h}" rx="${h / 2}" fill="${fill}"/>`;
  const strip = (svg) => svg.replace(/^\s*<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');

  // Rep and the body map get their colours from the app's stylesheet,
  // which an image file can't see, so the cards carry their own copy.
  const STYLE = (accent) => `
    .wr .b-shadow{fill:rgba(0,0,0,.22)} .wr .b-leg,.wr .b-hair{fill:#2b2f3a} .wr .b-arm rect{fill:#ffd2b6} .wr .b-arm.l,.wr .b-arm.r{transform-origin:0 0} .wr .b-dumbbell rect{fill:#8a94a6}
    .wr .b-body,.wr .b-band,.wr .b-tails{fill:${accent}} .wr .b-belly{fill:#fff;opacity:.2} .wr .b-head{fill:#ffdcc4}
    .wr .b-eyes ellipse{fill:#1e2230} .wr .b-shine{fill:#fff} .wr .b-eyes-happy{fill:none;stroke:#1e2230;stroke-width:2.6;stroke-linecap:round}
    .wr .b-blush{fill:#ff8fa3;opacity:.6} .wr .b-mouth-smile{fill:none;stroke:#7a2a3a;stroke-width:2.2;stroke-linecap:round}
    .wr .b-sparks{fill:#ffcc4f} .wr .b-mouth-open,.wr .b-eyes-closed,.wr .b-zzz{display:none}
    .wr.calm .b-eyes-happy,.wr.calm .b-sparks,.wr.glad .b-sparks{display:none} .wr.glad .b-eyes,.wr.star .b-eyes{display:none}
    .wr.glad .b-eyes-happy,.wr.star .b-eyes-happy{display:inline} .wr.star .b-sparks{display:inline}
    .wb .bm-base{fill:rgba(255,255,255,.16)} .wb .bm-muscle{fill:rgba(255,255,255,.16);stroke:rgba(255,255,255,.3);stroke-width:.8}
    .wb .bm-muscle.hit{fill:var(--mc);fill-opacity:var(--fo)} .wb .bm-label{display:none}
    .wm .m-ko{display:inline} .wm .m-eyes{display:none}`;

  // ---------------- the cards ----------------
  function slides(s, o) {
    const n = (v) => Math.round(v).toLocaleString();
    const rep = (x, y, w, { mood = 'glad', up = '' } = {}) => {
      let parts = o.rep;
      if (up) parts = parts.replace('<g class="b-arm l">', '<g class="b-arm l" transform="rotate(155 31.5 75)">');
      if (up === 'both') parts = parts.replace('<g class="b-arm r">', '<g class="b-arm r" transform="rotate(-155 68.5 75)">');
      return place(x, y, w, w * 1.2, '0 0 100 120', parts, `wr ${mood}`);
    };
    const month = (i, f = 'long') => new Date(s.year, i, 1).toLocaleDateString(undefined, { month: f });
    const many = (v, one, more = one + 's') => `${n(v)} ${v === 1 ? one : more}`;
    const out = [];
    const add = (id, bg, svg, ink = '#ffffff') => out.push({ id, bg, ink, accent: o.accent, svg });

    // 1. Hello
    add('hello', ['#ffdc63', '#ff9a2e'], `
      ${show(0.1, text(400, 'Your', { size: 84, weight: 700 }) + text(620, String(s.year), { size: 250, weight: 900 }) + text(740, 'Wrapped', { size: 110, weight: 900 }))}
      ${show(0.45, rep(290, 830, 500, { up: 'left' }))}
      ${show(0.8, text(1590, s.done ? 'What a year. Let’s look back!' : `${s.workouts >= 20 ? 'What a year' : 'A great start'} so far. Let’s look back!`, { size: 52, weight: 700, lines: 2 }))}`, '#2b2f3a');

    // 2. How often, with a dot for every day: January to June on top, the
    // rest below, one column per week.
    let off = '', on = '';
    for (const [from, y] of [[0, 900], [6, 1170]]) {
      const d = new Date(s.year, from, 1);
      for (let i = (d.getDay() + 6) % 7; d.getFullYear() === s.year && d.getMonth() < from + 6; d.setDate(d.getDate() + 1), i++) {
        const iso = `${s.year}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
        const c = `<rect x="${94 + Math.floor(i / 7) * 33}" y="${y + (i % 7) * 33}" width="26" height="26" rx="7"/>`;
        if (s.days.has(iso)) on += c; else off += c;
      }
    }
    const hours = Math.round(s.ms / 3600e3);
    add('workouts', ['#5b8cff', '#2434a6'], `
      ${show(0.1, text(390, 'You showed up', { size: 64, weight: 600, opacity: 0.85 }))}
      ${show(0.25, text(660, n(s.workouts), { size: 270, weight: 900 }) + text(780, s.workouts === 1 ? 'time' : 'times', { size: 84, weight: 800 }))}
      ${show(0.6, `<g fill="#ffffff" opacity=".16">${off}</g><g fill="#ffd95a">${on}</g>`)}
      ${show(0.9, text(1520, `${n(s.sets)} sets and ${n(s.reps)} reps`, { size: 56, weight: 800 })
        + (hours >= 2 && s.timed >= 3 ? text(1600, `${n(hours)} hours of training`, { size: 46, weight: 600, opacity: 0.85 }) : ''))}`);

    // 3. Total weight
    if (s.kg > 0) {
      const stop = o.stops.filter(x => x.kg <= s.kg).pop(), times = stop ? s.kg / stop.kg : 0;
      add('total', ['#8a5bff', '#35188f'], `
        ${show(0.1, text(400, 'Altogether, you lifted', { size: 60, weight: 600, opacity: 0.85 }))}
        ${show(0.25, text(590, o.fmtTotal(s.kg), { size: 170, weight: 900, max: 920 }))}
        ${stop ? show(0.6, `<circle cx="540" cy="1010" r="250" fill="#ffffff" opacity=".12"/>` + emoji(540, 1110, 290, stop.icon))
          + show(0.9, text(1400, times >= 2 ? `That’s ${Math.floor(times)} times the weight of ${stop.name}` : `That’s heavier than ${stop.name}`, { size: 62, weight: 800, lines: 3 })) : ''}`);
    }

    // 4. Favourite exercise
    const fav = s.favourites[0];
    if (fav && s.favourites.length >= 2) {
      const most = fav.sessions;
      add('favourite', ['#ff7c96', '#a32468'], `
        ${show(0.1, text(370, 'You kept coming back to', { size: 58, weight: 600, opacity: 0.88 }))}
        ${show(0.25, text(520, fav.name, { size: 124, weight: 900, lines: 2, max: 920, gap: 1.05 }))}
        ${show(0.5, text(760, `${many(fav.sessions, 'session')} and ${many(fav.sets, 'set')}`, { size: 50, weight: 700 }))}
        ${s.favourites.map((f, i) => show(0.7 + i * 0.1, `
          ${text(940 + i * 135, f.name, { size: 42, weight: 700, x: 120, anchor: 'start', max: 700 })}
          ${text(940 + i * 135, `${f.sessions}×`, { size: 42, weight: 800, x: 960, anchor: 'end' })}
          <rect x="120" y="${962 + i * 135}" width="840" height="26" rx="13" fill="#ffffff" opacity=".18"/>
          ${bar(120, 962 + i * 135, 840 * f.sessions / most, 26, i ? '#ffffff' : '#ffe066')}`)).join('')}`);
    }

    // 5. Muscles
    if (s.muscles.length >= 2) {
      const counts = Object.fromEntries(s.muscles.map(m => [m.name, m.sets]));
      const lit = { Chest: '#ff8f8f', Back: '#ffe066', Shoulders: '#ffb84d', Arms: '#ff9ad5', Legs: '#7dffb8', Core: '#9fe3ff', Other: '#ffffff' };
      const shown = s.muscles.slice(0, 6);
      add('muscles', ['#19b892', '#09545f'], `
        ${show(0.1, text(360, 'Your most trained muscle', { size: 56, weight: 600, opacity: 0.88 }))}
        ${show(0.25, text(490, s.muscles[0].name, { size: 136, weight: 900 }))}
        ${show(0.5, place(215, 540, 650, 609, '0 0 220 206', strip(o.body({ counts, colors: lit })), 'wb'))}
        ${shown.map((m, i) => show(0.7 + i * 0.07, `
          <circle cx="${i % 2 ? 590 : 130}" cy="${1236 + Math.floor(i / 2) * 100}" r="17" fill="${lit[m.name]}"/>
          ${text(1252 + Math.floor(i / 2) * 100, m.name, { size: 44, weight: 700, x: (i % 2 ? 590 : 130) + 40, anchor: 'start', max: 230 })}
          ${text(1252 + Math.floor(i / 2) * 100, `${Math.max(1, Math.round(m.share * 100))}%`, { size: 44, weight: 800, x: i % 2 ? 950 : 490, anchor: 'end' })}`)).join('')}
        ${show(1.15, text(1580, `Shaded by your ${n(s.sets)} sets`, { size: 36, weight: 600, opacity: 0.75 }))}`);
    }

    // 6. Heaviest lift, on a bar that bends
    if (s.heaviest) {
      const h = s.heaviest;
      const plates = (dir) => [0, 1, 2].map(i => `<rect x="${540 + dir * (300 + i * 52) - 21}" y="${(870 + i * 26).toFixed(0)}" width="42" height="${300 - i * 52}" rx="18" fill="${['#ffe066', '#ffffff', '#ffc09a'][i]}"/>`).join('');
      add('heaviest', ['#ff8a4c', '#a82a1c'], `
        ${show(0.1, text(380, 'Your heaviest lift', { size: 60, weight: 600, opacity: 0.9 }))}
        ${show(0.25, text(600, `${h.weight.toLocaleString()} ${o.unit}`, { size: 210, weight: 900, max: 920 }))}
        ${show(0.4, text(710, h.name, { size: 72, weight: 800, lines: 2 }))}
        ${show(0.65, `<path d="M110 1052 Q540 984 970 1052" fill="none" stroke="#3b1410" stroke-opacity=".75" stroke-width="22" stroke-linecap="round"/>${plates(-1)}${plates(1)}`)}
        ${show(0.95, text(1360, `${h.reps > 1 ? `For ${h.reps} reps, on ` : 'On '}${day(h.date).toLocaleDateString(undefined, { day: 'numeric', month: 'long' })}`, { size: 50, weight: 700 })
          + (s.prs ? text(1470, `You set ${many(s.prs, 'personal record')} this year`, { size: 46, weight: 600, opacity: 0.88 }) : ''))}`);
    }

    // 7. Biggest improvement
    if (s.improved) {
      const im = s.improved, lo = Math.min(...im.tops), span = im.to - lo || 1;
      const pts = im.tops.map((v, i) => [130 + i / (im.tops.length - 1) * 820, 1290 - (v - lo) / span * 330]);
      const line = pts.map(p => p.map(Math.round).join(' ')).join(' L');
      const peak = pts[im.tops.indexOf(im.to)];
      add('improved', ['#4cc46a', '#0c5a41'], `
        ${show(0.1, text(370, 'Your biggest jump', { size: 60, weight: 600, opacity: 0.9 }))}
        ${show(0.25, text(570, `+${Math.round(im.pct * 100)}%`, { size: 220, weight: 900 }))}
        ${show(0.4, text(690, im.name, { size: 76, weight: 800, lines: 2 }))}
        ${show(0.65, `<path d="M${line} L950 1330 L130 1330 Z" fill="#ffffff" opacity=".16"/><path class="w-draw" pathLength="1" d="M${line}" fill="none" stroke="#ffffff" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
          <circle cx="${Math.round(peak[0])}" cy="${Math.round(peak[1])}" r="22" fill="#ffe066" stroke="#0c5a41" stroke-width="8"/>`)}
        ${show(0.95, text(1470, `From ${im.from.toLocaleString()} to ${im.to.toLocaleString()} ${o.unit}`, { size: 64, weight: 800 }))}`);
    }

    // 8. Strongest month
    if (s.month) {
      const max = Math.max(...s.months.map(m => m.kg || m.workouts)), val = (m) => (max ? (s.month.kg ? m.kg : m.workouts) / max : 0);
      add('month', ['#45b9ff', '#124a9c'], `
        ${show(0.1, text(400, 'Your strongest month', { size: 60, weight: 600, opacity: 0.9 }))}
        ${show(0.25, text(560, month(s.month.index), { size: 150, weight: 900 }))}
        ${show(0.4, text(670, `${many(s.month.workouts, 'workout')}${s.month.kg ? `, ${o.fmtTotal(s.month.kg)} lifted` : ''}`, { size: 50, weight: 700 }))}
        ${show(0.6, s.months.map((m, i) => {
          const h = Math.max(14, val(m) * 520), x = 108 + i * 73;
          return `<rect class="w-rise" x="${x}" y="${(1330 - h).toFixed(0)}" width="50" height="${h.toFixed(0)}" rx="16" fill="${i === s.month.index ? '#ffe066' : '#ffffff'}" opacity="${i === s.month.index ? 1 : m.workouts ? 0.6 : 0.2}"/>
            ${text(1392, month(i, 'narrow'), { size: 32, weight: 700, x: x + 25, opacity: 0.85 })}`;
        }).join(''))}`);
    }

    // 9. Bosses
    const wins = o.bossWins || [];
    if (wins.length) {
      const ids = [...new Set(wins.map(b => b.id))].slice(0, 8), big = ids.length <= 2;
      const cols = ids.length === 1 ? 1 : ids.length <= 4 ? 2 : 3, size = [0, 560, 400, 250][cols], gap = 40;
      add('bosses', ['#5a4796', '#191232'], `
        ${show(0.1, text(370, 'You defeated', { size: 60, weight: 600, opacity: 0.88 }))}
        ${show(0.25, text(570, many(wins.length, 'boss', 'bosses'), { size: 160, weight: 900 }))}
        ${ids.map((id, i) => {
          const row = Math.floor(i / cols), inRow = Math.min(cols, ids.length - row * cols), rowW = inRow * size + (inRow - 1) * gap;
          return show(0.5 + i * 0.12, place(W / 2 - rowW / 2 + (i % cols) * (size + gap), (big ? 760 : 670) + row * (size * 0.92 + gap), size, size * 110 / 120, '0 0 120 110', strip(o.bossSVG(id)), 'wm'));
        }).join('')}
        ${show(1.1, text(1590, wins.length === 1 ? `${wins[0].name} never saw it coming` : 'They never saw it coming', { size: 54, weight: 700, lines: 2 }))}`);
    }

    // 10. Training style
    if (s.workouts >= 5) {
      const wd = s.weekdays.indexOf(Math.max(...s.weekdays));
      const dayName = new Date(2024, 0, 1 + wd).toLocaleDateString(undefined, { weekday: 'long' }); // 1 Jan 2024 was a Monday
      add('style', ['#ff5fa8', '#6a24b8'], `
        ${show(0.1, text(370, 'Your lifting style', { size: 60, weight: 600, opacity: 0.9 }))}
        ${show(0.35, `<circle cx="540" cy="720" r="235" fill="#ffffff" opacity=".16"/>` + emoji(540, 815, 260, s.style.icon))}
        ${show(0.6, text(1110, s.style.title, { size: 108, weight: 900, lines: 2, gap: 1.05 }))}
        ${show(0.85, text(1330, s.style.why, { size: 50, weight: 600, lines: 3, max: 840 }))}
        ${show(1.05, text(1570, `Favourite day: ${dayName}`, { size: 46, weight: 800 }))}`);
    }

    // 11. Everything on one card
    const tiles = [
      [n(s.workouts), s.workouts === 1 ? 'workout' : 'workouts'], s.kg > 0 && [o.fmtTotal(s.kg), 'lifted'],
      [n(s.sets), 'sets'], [n(s.prs), s.prs === 1 ? 'personal record' : 'personal records'],
      fav && [fav.name, 'favourite exercise'], s.muscles[0] && [s.muscles[0].name, 'top muscle'],
    ].filter(Boolean);
    add('finale', ['#27306b', '#0b0e22'], `
      ${show(0.1, text(330, `My ${s.year} Wrapped`, { size: 92, weight: 900 }))}
      ${show(0.3, rep(345, 400, 390, { mood: 'star', up: 'both' }))}
      ${tiles.map(([v, l], i) => {
        const x = i % 2 ? 552 : 88, y = 930 + Math.floor(i / 2) * 206;
        return show(0.5 + i * 0.08, `<rect x="${x}" y="${y}" width="440" height="182" rx="34" fill="#ffffff" opacity=".1"/>
          ${text(y + 92, v, { size: 62, weight: 900, x: x + 36, anchor: 'start', max: 368, fill: i ? '#ffffff' : '#ffe066' })}
          ${text(y + 144, l, { size: 34, weight: 600, x: x + 36, anchor: 'start', opacity: 0.75, max: 368 })}`);
      }).join('')}
      ${show(1.1, text(1640, s.done ? `Here’s to ${s.year + 1}!` : 'And the year isn’t over yet!', { size: 50, weight: 800 }))}`);
    return out;
  }

  // ---------------- output ----------------
  // On screen the page paints the background, so tall phones are filled
  // edge to edge; the shared image needs its own, plus the app's name.
  function svg(slide, { share = false } = {}) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" ${share ? `width="${W}" height="${H}"` : ''} color="${slide.ink}" font-family="${FONT}">
      <style>${STYLE(slide.accent)}</style>
      ${share ? `<defs><linearGradient id="wbg" x1="0" y1="0" x2=".45" y2="1"><stop offset="0" stop-color="${slide.bg[0]}"/><stop offset="1" stop-color="${slide.bg[1]}"/></linearGradient></defs>
        <rect width="${W}" height="${H}" fill="url(#wbg)"/>
        ${text(1800, 'Workout Tracker', { size: 36, weight: 700, opacity: 0.6 })}` : ''}
      ${slide.svg}</svg>`;
  }

  function image(slide) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = W; canvas.height = H;
        canvas.getContext('2d').drawImage(img, 0, 0, W, H);
        canvas.toBlob(b => (b ? resolve(b) : reject(new Error('empty image'))), 'image/png');
      };
      img.onerror = () => reject(new Error('could not draw the card'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg(slide, { share: true }));
    });
  }

  return { stats, slides, svg, image };
})();
