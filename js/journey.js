/* ==================================================================
   journey.js — the lifting journey: everything you've ever lifted adds
   up, and each milestone is something that heavy. It only ever goes
   forward, so a week off costs nothing.

   No DOM and no Store access: app.js passes the total in.
     Journey.status(kg) → { passed, next, pct, kg }
     Journey.map(status, { rep, weight }) → HTML for the scrolling map

   Weights are in kg and approximate (the usual published figures).
================================================================== */
const Journey = (() => {
  const STOPS = [
    { kg: 500, icon: '🎹', name: 'a concert grand piano' },
    { kg: 1500, icon: '🚗', name: 'a family car' },
    { kg: 6000, icon: '🐘', name: 'an African elephant' },
    { kg: 12000, icon: '🚌', name: 'a double-decker bus' },
    { kg: 30000, icon: '🐳', name: 'a humpback whale' },
    { kg: 40000, icon: '🚛', name: 'a fully loaded truck' },
    { kg: 78000, icon: '🚀', name: 'a Space Shuttle' },
    { kg: 140000, icon: '🐋', name: 'a blue whale' },
    { kg: 204000, icon: '🗽', name: 'the Statue of Liberty' },
    { kg: 420000, icon: '🛰️', name: 'the International Space Station' },
    { kg: 575000, icon: '✈️', name: 'a fully loaded Airbus A380' },
    { kg: 1900000, icon: '🌲', name: 'the largest tree on Earth' },
    { kg: 2900000, icon: '🌕', name: 'a fuelled Moon rocket' },
    { kg: 10100000, icon: '🗼', name: 'the Eiffel Tower' },
  ];

  function status(kg) {
    const passed = STOPS.filter(s => kg >= s.kg).length;
    const next = STOPS[passed] || null;
    const from = passed ? STOPS[passed - 1].kg : 0;
    return { kg, passed, last: STOPS[passed - 1] || null, next, left: next ? next.kg - kg : 0,
             pct: next ? (kg - from) / (next.kg - from) : 1 };
  }

  // ---------------- the map ----------------
  // Drawn bottom to top: a meadow, hills, clouds, then out to the stars.
  const W = 340, GAP = 104, FOOT = 92, HEAD = 80;
  const H = FOOT + HEAD + STOPS.length * GAP;
  const node = (i) => ({ x: i < 0 ? 170 : [92, 226, 120, 250][i % 4], y: H - FOOT - (i + 1) * GAP }); // -1 = the start
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const n1 = (v) => Math.round(v * 10) / 10;
  const pt = (p) => `${n1(p.x)} ${n1(p.y)}`;
  // The bend between two stops, and the same bend cut off at t.
  function bend(a, b) {
    const m = (a.y + b.y) / 2;
    return [a, { x: a.x, y: m }, { x: b.x, y: m }, b];
  }
  function cut([a, b, c, d], t) {
    const ab = lerp(a, b, t), bc = lerp(b, c, t), cd = lerp(c, d, t);
    const abc = lerp(ab, bc, t), bcd = lerp(bc, cd, t);
    return [a, ab, abc, lerp(abc, bcd, t)];
  }
  const curve = ([, b, c, d]) => `C${pt(b)} ${pt(c)} ${pt(d)}`;

  function scenery() {
    // Fixed pseudo-random spots, so the map looks the same every time.
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const stars = Array.from({ length: 70 }, () =>
      `<circle cx="${n1(rnd() * W)}" cy="${n1(rnd() * H * 0.4)}" r="${n1(0.6 + rnd() * 1.3)}" opacity="${n1(0.35 + rnd() * 0.6)}"/>`).join('');
    const cloud = (x, y, s, o) => `<g transform="translate(${x} ${y}) scale(${s})" opacity="${o}"><ellipse cx="0" cy="0" rx="34" ry="11"/><circle cx="-12" cy="-7" r="11"/><circle cx="7" cy="-11" r="15"/><circle cx="21" cy="-4" r="9"/></g>`;
    const tree = (x, y, s) => `<g transform="translate(${x} ${y}) scale(${s})"><rect x="-2.500" y="-8" width="5" height="10" fill="#7a5230"/><path d="M0 -44 L13 -22 H7 L17 -6 H-17 L-7 -22 H-13 Z" fill="#2f7d4d"/></g>`;
    const b = H;
    return `
      <defs>
        <linearGradient id="jsky" x1="0" y1="1" x2="0" y2="0">
          <stop offset="0" stop-color="#bfe8f7"/><stop offset=".22" stop-color="#7cc4ee"/><stop offset=".42" stop-color="#4483cf"/>
          <stop offset=".58" stop-color="#2d3f8f"/><stop offset=".74" stop-color="#1a1f55"/><stop offset="1" stop-color="#0c0d26"/>
        </linearGradient>
      </defs>
      <rect width="${W}" height="${H}" fill="url(#jsky)"/>
      <g fill="#fff">${stars}</g>
      <circle cx="284" cy="${n1(H * 0.13)}" r="30" fill="#e9c46a"/><ellipse cx="284" cy="${n1(H * 0.13)}" rx="50" ry="10" fill="none" stroke="#f3dfa8" stroke-width="5" transform="rotate(-16 284 ${n1(H * 0.13)})" opacity=".85"/>
      <circle cx="44" cy="${n1(H * 0.3)}" r="18" fill="#e0725c"/><circle cx="38" cy="${n1(H * 0.3 - 5)}" r="4" fill="#c25843"/><circle cx="50" cy="${n1(H * 0.3 + 6)}" r="3" fill="#c25843"/>
      <g fill="#fff">${cloud(60, b - 760, 1.1, .5)}${cloud(290, b - 700, .9, .55)}${cloud(40, b - 600, .8, .7)}${cloud(286, b - 520, 1.2, .8)}${cloud(70, b - 440, 1, .9)}${cloud(306, b - 360, .8, .9)}</g>
      <path d="M0 ${b - 190} L46 ${b - 300} L86 ${b - 222} L132 ${b - 330} L196 ${b - 210} L250 ${b - 306} L${W} ${b - 196} V${b} H0 Z" fill="#6a8fc0"/>
      <path d="M46 ${b - 300} l-13 31 l11 -5 l8 8 l9 -13 Z M132 ${b - 330} l-15 37 l13 -7 l9 10 l13 -15 Z M250 ${b - 306} l-17 30 l14 -5 l8 8 l12 -13 Z" fill="#fff"/>
      <path d="M0 ${b - 176} Q80 ${b - 236} 170 ${b - 176} T${W} ${b - 184} V${b} H0 Z" fill="#5cab6b"/>
      <path d="M0 ${b - 96} Q90 ${b - 150} 190 ${b - 96} T${W} ${b - 110} V${b} H0 Z" fill="#74c27a"/>
      ${tree(24, b - 112, .9)}${tree(50, b - 122, .7)}${tree(304, b - 116, 1)}${tree(326, b - 110, .75)}${tree(282, b - 178, .6)}
      <path d="M0 ${b - 40} Q120 ${b - 72} ${W} ${b - 44} V${b} H0 Z" fill="#8fd58c"/>`;
  }

  const cap = (s) => s[0].toUpperCase() + s.slice(1);
  function map(st, { rep = '', weight }) {
    let full = '', walked = '', here = node(-1);
    full = walked = `M${pt(node(-1))}`;
    STOPS.forEach((s, i) => {
      const b = bend(node(i - 1), node(i));
      full += curve(b);
      if (i < st.passed) { walked += curve(b); here = node(i); }
      // Stay clear of the two stops, so Rep never stands on top of one.
      else if (i === st.passed) { const c = cut(b, (st.passed ? 0.24 : 0) + st.pct * (st.passed ? 0.5 : 0.74)); walked += curve(c); here = c[3]; }
    });
    const at = (p) => `left:${n1(p.x / W * 100)}%;top:${n1(p.y / H * 100)}%`;
    return `
      <div class="jmap" style="aspect-ratio:${W}/${H}">
        <svg viewBox="0 0 ${W} ${H}" aria-hidden="true">
          ${scenery()}
          <path d="${full}" class="jroad"/><path d="${full}" class="jdash"/><path d="${walked}" class="jwalked"/>
        </svg>
        ${STOPS.map((s, i) => {
          const got = i < st.passed, p = node(i);
          return `
          <div class="jstop ${got ? 'got' : ''} ${i === st.passed ? 'next' : ''} ${p.x > W / 2 ? 'flip' : ''}" style="${at(p)}">
            <span class="jicon">${s.icon}</span>
            <span class="jlabel"><b>${cap(s.name)}</b>${got ? '✓ ' : ''}${weight(s.kg)}</span>
          </div>`;
        }).join('')}
        <div class="jhere" style="${at(here)}">${rep}</div>
      </div>`;
  }

  return { STOPS, status, map };
})();
