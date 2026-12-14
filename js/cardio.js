/* ==================================================================
   cardio.js — cardio sessions: the maths and the machine drawings.

   A session is kept apart from workouts (Store.getCardio()):
     { id, date, createdAt, machine: 'treadmill'|'bike',
       minutes, distance: km|null, level: incline %|bike level|null }

   Nothing here touches the page or storage. Totals only, no streaks:
   a missed day never takes anything away.
================================================================== */
const Cardio = (() => {
  const MACHINES = {
    treadmill: { name: 'Treadmill', level: 'Incline', step: 0.5, max: 40, minutes: 30, fmtLevel: v => v ? `${v}% incline` : 'flat' },
    bike: { name: 'Bike', level: 'Level', step: 1, max: 99, minutes: 30, fmtLevel: v => `level ${v}` },
  };
  const round1 = (n) => Math.round(n * 10) / 10;
  const round2 = (n) => Math.round(n * 100) / 100;

  // Oldest first; two on one day stay in the order they were logged.
  const sorted = (list) => [...list].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt);
  const last = (list, machine) => sorted(list).filter(c => c.machine === machine).pop() || null;

  // Average km/h, or null when no distance was logged.
  const speed = (c) => c.distance > 0 && c.minutes > 0 ? round1(c.distance / (c.minutes / 60)) : null;

  function totals(list) {
    return {
      sessions: list.length,
      minutes: list.reduce((n, c) => n + c.minutes, 0),
      km: round1(list.reduce((n, c) => n + (c.distance || 0), 0)),
      longest: list.reduce((n, c) => Math.max(n, c.minutes), 0),
      furthest: round2(list.reduce((n, c) => Math.max(n, c.distance || 0), 0)),
    };
  }

  // The last `n` weeks (Monday first), oldest first, empty weeks included.
  // `weekKey(date)` gives the Monday as YYYY-MM-DD.
  function weeks(list, { n, now, weekKey }) {
    const out = [];
    for (let i = n - 1; i >= 0; i--) {
      const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i * 7);
      out.push({ key: weekKey(d), minutes: 0, sessions: 0, km: 0 });
    }
    const byKey = Object.fromEntries(out.map(w => [w.key, w]));
    for (const c of list) {
      const w = byKey[weekKey(new Date(c.date + 'T00:00:00'))];
      if (w) { w.minutes += c.minutes; w.sessions++; w.km = round2(w.km + (c.distance || 0)); }
    }
    return out;
  }

  // How this session compares with the last one on the same machine. Only
  // says "faster" when the incline or level is at least as hard, since
  // slowing down for a steeper hill isn't going backwards.
  function compare(c, prev) {
    const a = speed(c), b = prev && speed(prev);
    if (!a) return null;
    const diff = b ? round1(a - b) : null;
    const harder = !!prev && (c.level || 0) > (prev.level || 0), easier = !!prev && (c.level || 0) < (prev.level || 0);
    return { speed: a, last: b || null, diff, faster: diff > 0 && !easier, harder };
  }

  // ---------------- drawings ----------------
  // Each machine is two layers, one behind Rep and one in front, in a
  // 180 × 140 box. css/style.css moves the belt and turns the wheel.
  const svg = (cls, inner) => `<svg class="cm ${cls}" viewBox="0 0 180 140" aria-hidden="true">${inner}</svg>`;
  const ART = {
    treadmill: {
      back: `
        <path class="cm-frame" d="M128 113 L143 43"/>
        <path class="cm-frame" d="M143 60 L112 66"/>
        <rect class="cm-dark" x="127" y="27" width="34" height="23" rx="6" transform="rotate(12 144 38)"/>
        <rect class="cm-screen" x="132" y="32" width="24" height="12" rx="3" transform="rotate(12 144 38)"/>`,
      front: `
        <g transform="rotate(-5 90 118)">
          <rect class="cm-dark" x="22" y="112" width="128" height="13" rx="6.5"/>
          <path class="cm-belt" d="M30 114.5 H142"/>
          <circle class="cm-hub" cx="29" cy="118.5" r="3"/><circle class="cm-hub" cx="143" cy="118.5" r="3"/>
        </g>
        <rect class="cm-dark" x="26" y="128" width="12" height="6" rx="3"/><rect class="cm-dark" x="134" y="122" width="12" height="12" rx="3"/>`,
    },
    bike: {
      back: `
        <path class="cm-leg far" d="M82 94 L92 122"/>
        <path class="cm-frame" d="M78 92 L90 118 M90 118 L126 106 L119 58"/>
        <path class="cm-frame" d="M119 60 L105 66"/>
        <rect class="cm-dark" x="110" y="42" width="24" height="17" rx="5" transform="rotate(10 122 50)"/>
        <rect class="cm-screen" x="114" y="46" width="16" height="8" rx="2.5" transform="rotate(10 122 50)"/>`,
      front: `
        <path class="cm-dark" d="M58 91 Q78 84 98 91 Q97 99 78 99 Q59 99 58 91 Z"/>
        <path class="cm-base" d="M48 133 H148 M90 118 V133 M128 110 V133"/>
        <g class="cm-wheel"><circle class="cm-tyre" cx="128" cy="109" r="19"/><path class="cm-spoke" d="M128 93 V125 M112 109 H144 M117 98 L139 120 M139 98 L117 120"/></g>
        <circle class="cm-hub" cx="128" cy="109" r="4"/>
        <g class="cm-crank"><path class="cm-arm" d="M90 106 V130"/><rect class="cm-pedal" x="83" y="103" width="14" height="5" rx="2.5"/><rect class="cm-pedal" x="83" y="128" width="14" height="5" rx="2.5"/></g>
        <circle class="cm-hub" cx="90" cy="118" r="5"/>
        <path class="cm-leg" d="M80 95 L90 122"/>`,
    },
  };
  // Small line icons for buttons and rows.
  const ICON = {
    treadmill: '<path d="M3 19.5 H17.5 L20.5 5.5 H16.5"/><circle cx="10.5" cy="4.5" r="1.8" class="f"/><path d="M10.5 8 L9.5 12 L12 14 L11.5 17 M9.5 12 L7 16.5 M10.3 8.6 L13.5 10.5 M10.3 8.6 L7 10.5"/>',
    bike: '<circle cx="5.5" cy="16.5" r="3.6"/><circle cx="18.5" cy="16.5" r="3.6"/><path d="M5.5 16.5 L9 9.5 H15.5 L18.5 16.5 M9 9.5 L12 16.5 L15.5 9.5 M7.5 7 H10.5 M15.5 9.5 L14.8 6.5 H17.5"/>',
  };
  const icon = (machine) => `<svg class="cardio-icon" viewBox="0 0 24 24" aria-hidden="true">${ICON[machine] || ICON.treadmill}</svg>`;

  // Rep (any markup) on the machine. Without Rep, just the machine.
  const scene = (machine, rep = '') => `
    <div class="cardio-scene ${machine}">${svg('back', ART[machine].back)}${rep ? `<div class="cs-rep">${rep}</div>` : ''}${svg('front', ART[machine].front)}</div>`;

  return { MACHINES, sorted, last, speed, totals, weeks, compare, scene, icon };
})();
