/* ==================================================================
   road.js — the drawings for Rep's road trip.

     Road.svg(km, opts)      one picture of the road at that kilometre
     Road.drive(svgEl, km)   move that same picture along (every frame)
     Road.postcard(stop, …)  a stop as a postcard, also as an image file
     Road.find(id), Road.profile(…), Road.stamp(…)

   A picture is layers, back to front: sky, far peaks, ridges, hills,
   things beside the road, the road, then Rep. They slide at different
   speeds. Colours and weather are blended between the LOOKS below, so
   forest turns to snow and then to desert as the kilometres pass.
   Everything depends only on the kilometre, so the road always looks
   the same when you come back to a place.
================================================================== */
const Road = (() => {
  const W = 360, H = 220, GROUND = 178, WHEELS = 199, REP = 112, PX = 120; // PX = pixels per kilometre
  const TUNNEL = [25.5, 34.5];

  // ---------------- small helpers ----------------
  const n1 = (v) => Math.round(v * 10) / 10;
  const hash = (i) => { const x = Math.sin(i * 127.1 + 11.7) * 43758.5453; return x - Math.floor(x); };
  const rgb = (h) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const mix = (a, b, t) => { const A = rgb(a), B = rgb(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
  const rect = (x, y, w, h, f, r = 0) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${f}"${r ? ` rx="${r}"` : ''}/>`;
  const path = (d, f) => `<path d="${d}" fill="${f}"/>`;
  const line = (d, c, w = 2) => `<path d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
  const dot = (x, y, r, f) => `<circle cx="${x}" cy="${y}" r="${r}" fill="${f}"/>`;
  const put = (x, y, inner, s = 1) => `<g transform="translate(${n1(x)} ${n1(y)})${s !== 1 ? ` scale(${s})` : ''}">${inner}</g>`;

  // ---------------- what each part of the route looks like ----------------
  // c: sky top, sky bottom, far peaks, ridges, hills, land.
  // v: falling snow, height of the ridges, river.
  const LOOKS = [
    [0, ['#5fb0e8', '#d3eef8', '#9fb9d6', '#5c9080', '#3f7f56', '#62a262'], [0, 1, 0]],
    [21, ['#5fb0e8', '#d3eef8', '#a3bbd6', '#628f80', '#467f58', '#6aa263'], [0, 1, 0]],
    [37, ['#58aeea', '#d8effa', '#adc0d8', '#7f9f80', '#69a060', '#8ab868'], [0, 1, 1]],
    [75, ['#52a9e8', '#d8effa', '#b3c0d6', '#9aa084', '#82a262', '#9dbb6c'], [0, 1, 1]],
    [100, ['#52a3e2', '#dcecf6', '#b8c2d6', '#a59b86', '#96a06c', '#b0b079'], [0, 1, 0.7]],
    [124, ['#5d9fd6', '#e0ebf4', '#c3cbdc', '#a19a96', '#958f86', '#aca494'], [0.05, 1.05, 0]],
    [141, ['#86aed2', '#e9f0f7', '#dde6f1', '#bccadb', '#dbe5ee', '#f1f6fa'], [1, 1.1, 0]],
    [153, ['#86aed2', '#e9f0f7', '#dde6f1', '#bccadb', '#dbe5ee', '#f1f6fa'], [1, 1.1, 0]],
    [168, ['#3f9ae4', '#d4ebf9', '#c9b0a2', '#c19272', '#b8855c', '#d0ab7e'], [0, 0.95, 0]],
    [205, ['#3a94e2', '#dcebf6', '#b9a0b4', '#b5866e', '#a56c50', '#c8986f'], [0, 1.1, 0]],
    [226, ['#6fa6d6', '#e8edf5', '#dde0ec', '#c0aeae', '#d0cccf', '#e8e5e6'], [0.6, 1.1, 0]],
    [234, ['#6fa6d6', '#e8edf5', '#dde0ec', '#c0aeae', '#d0cccf', '#e8e5e6'], [0.5, 1.1, 0]],
    [248, ['#3f97e0', '#f0e6d8', '#c9a488', '#bb7d54', '#aa6842', '#cd9c6d'], [0, 1.15, 0]],
    [263, ['#2c8be2', '#dcf0fc', '#b8a2b6', '#c9aa7c', '#d2b67e', '#dcc48c'], [0, 0.3, 0]],
    [303, ['#2c8be2', '#dcf0fc', '#b8a2b6', '#c9aa7c', '#d2b67e', '#dcc48c'], [0, 0.35, 0]],
    [316, ['#7fabd4', '#e9f0f8', '#e2e8f2', '#c5cfde', '#dfe6ee', '#f3f6fa'], [1, 1.1, 0]],
    [328, ['#7fabd4', '#e9f0f8', '#e2e8f2', '#c5cfde', '#dfe6ee', '#f3f6fa'], [1, 1.1, 0]],
    [345, ['#3f97e2', '#e2eef6', '#b48ca4', '#ad625e', '#a3704e', '#b4a062'], [0, 1, 0]],
    [372, ['#46a0e6', '#e6eef2', '#bf9c98', '#b0755f', '#8f9454', '#a0ae62'], [0, 1, 0.5]],
    [390, ['#46a0e6', '#ecebdf', '#c6a68f', '#b98f6d', '#8fa058', '#a5b468'], [0, 0.95, 1]],
    [418, ['#459fe8', '#f6e4c6', '#cfa98c', '#ba906d', '#93a45c', '#b6b36e'], [0, 0.95, 1]],
    [430, ['#459fe8', '#f9deb8', '#d2aa8a', '#bb8f6a', '#9aa05e', '#c4ac78'], [0, 0.9, 0]],
  ];
  const LIGHT = { // sky top, sky bottom, tint colour, how much of it
    day: null,
    dusk: ['#4d4f94', '#ffb57e', '#7a3a5c', 0.26],
    night: ['#0c1440', '#35407c', '#0d1440', 0.5],
  };
  function look(km, light) {
    let i = LOOKS.findIndex(l => l[0] > km);
    if (i < 0) i = LOOKS.length - 1;
    const [a, b] = [LOOKS[Math.max(0, i - 1)], LOOKS[i]];
    const t = b[0] > a[0] ? Math.min(1, Math.max(0, (km - a[0]) / (b[0] - a[0]))) : 0;
    let c = a[1].map((v, j) => mix(v, b[1][j], t));
    const v = a[2].map((x, j) => x + (b[2][j] - x) * t);
    const l = LIGHT[light];
    if (l) c = [mix(c[0], l[0], 0.88), mix(c[1], l[1], 0.82), ...c.slice(2).map(x => mix(x, l[2], l[3] * 0.8))];
    return { c, snow: v[0], ridge: v[1], river: v[2] };
  }

  // ---------------- mountains: made once, 720 wide, joined end to end ----------------
  const T = 720;
  const twice = (inner) => `${inner}<g transform="translate(${T} 0)">${inner}</g>`;
  const FAR = (() => {
    const n = 8, step = T / n, p = [];
    for (let i = 0; i < n; i++) p.push([i * step + 18 + hash(i) * 30, 62 + hash(i + 40) * 34], [(i + 1) * step, 116 + hash(i + 90) * 16]);
    const valley = p[p.length - 1][1];
    let shade = '', caps = '';
    for (let i = 0; i < p.length; i += 2) {
      const [x, y] = p[i], [rx, ry] = p[i + 1], [lx, ly] = i ? p[i - 1] : [0, valley], at = (bx, by, t) => `${n1(x + (bx - x) * t)} ${n1(y + (by - y) * t)}`;
      shade += `M${n1(x)} ${n1(y)}L${n1(rx)} ${n1(ry)}L${n1(x - 8)} ${n1(ry + 10)}L${n1(x + 5)} ${n1(y + 24)}Z`;
      caps += `M${n1(x)} ${n1(y)}L${at(rx, ry, 0.4)}L${n1(x + 7)} ${n1(y + 15)}L${n1(x + 1)} ${n1(y + 24)}L${n1(x - 6)} ${n1(y + 14)}L${at(lx, ly, 0.36)}Z`;
    }
    return { body: `M0 ${n1(valley)}L${p.map(q => `${n1(q[0])} ${n1(q[1])}`).join('L')}V190H0Z`, shade, caps };
  })();
  const RIDGE = (() => {
    const n = 7, step = T / n, q = Array.from({ length: n }, (_, i) => [(i + 0.5) * step, 92 + hash(i + 7) * 30]);
    const low = (i) => 138 + hash(i % n + 60) * 12;
    let d = `M0 ${n1(low(0))}`, shade = '';
    q.forEach(([x, y], i) => {
      d += `L${n1(x - 16)} ${n1(y + 9)}L${n1(x)} ${n1(y)}L${n1(x + 14)} ${n1(y + 13)}L${n1((i + 1) * step)} ${n1(low(i + 1))}`;
      shade += `M${n1(x)} ${n1(y)}L${n1(x + 14)} ${n1(y + 13)}L${n1((i + 1) * step)} ${n1(low(i + 1))}L${n1(x + 10)} ${n1(y + 52)}L${n1(x - 2)} ${n1(y + 26)}Z`;
    });
    return { d: d + 'V190H0Z', shade };
  })();
  const HILLS = `M0 158Q60 132 130 152T262 148T400 156T540 144T650 154Q690 160 720 158V190H0Z`;
  const CLOUD = (x, y, s, o) => `<g transform="translate(${x} ${y}) scale(${s})" opacity="${o}" fill="#ffffff"><rect x="-34" y="-9" width="68" height="13" rx="6.5"/><circle cx="-12" cy="-10" r="10"/><circle cx="8" cy="-14" r="14"/><circle cx="22" cy="-7" r="8"/></g>`;

  // ---------------- things beside the road ----------------
  // Each stands on 0,0 and rises from there.
  const FLAGS = ['#3f7fd6', '#ffffff', '#e0483e', '#3f9d5a', '#f2c230'];
  function flags(x1, y1, x2, y2, n = 8, sag = 10) {
    const at = (t) => [x1 + (x2 - x1) * t, y1 + (y2 - y1) * t + Math.sin(Math.PI * t) * sag];
    let out = line(`M${x1} ${y1}Q${(x1 + x2) / 2} ${(y1 + y2) / 2 + sag * 2} ${x2} ${y2}`, '#7c6f64', 0.8);
    for (let i = 0; i < n; i++) { const [x, y] = at((i + 0.5) / n); out += `<rect class="rd-flag" x="${n1(x - 3)}" y="${n1(y)}" width="6" height="7.500" fill="${FLAGS[i % 5]}"/>`; }
    return out;
  }
  const A = {
    pine: (s = 1) => put(0, 0, rect(-2.5, -10, 5, 11, '#6b4a30') + path('M0 -70L13 -44H8L18 -24H11L22 -7H-22L-11 -24H-18L-8 -44H-13Z', '#2c6b48') + path('M0 -70L13 -44H8L18 -24H11L22 -7H4Z', '#235a3d'), s),
    poplar: (s = 1) => put(0, 0, rect(-2, -12, 4, 13, '#7a5a3c') + path('M0 -72Q13 -40 8 -14Q4 -7 0 -7Q-4 -7 -8 -14Q-13 -40 0 -72Z', '#6da14a') + path('M0 -72Q13 -40 8 -14Q4 -7 0 -7Z', '#5c8e40'), s),
    bush: (s = 1) => put(0, 0, dot(-8, -6, 7, '#5f9350') + dot(6, -7, 8.5, '#548847') + dot(-1, -11, 8, '#6ba05a') + rect(-15, -5, 30, 6, '#548847', 3), s),
    rock: (s = 1, c = ['#9b8f84', '#857a70']) => put(0, 0, path('M-17 1L-13 -11L-3 -17L9 -13L17 1Z', c[0]) + path('M-3 -17L9 -13L17 1H2Z', c[1]), s),
    snowrock: (s = 1) => put(0, 0, A.rock(1, ['#8f97a6', '#7a8292']) + path('M-13 -11L-3 -17L9 -13L11 -8L4 -10L-1 -7L-7 -10Z', '#ffffff'), s),
    tuft: (s = 1) => put(0, 0, line('M-5 0Q-6 -6 -9 -9M0 0V-11M5 0Q6 -6 9 -9M-2 0Q-3 -5 -4 -8M3 0Q3 -5 5 -7', '#a78f4e', 1.6), s),
    cairn: () => `<ellipse cx="0" cy="-3" rx="11" ry="4.500" fill="#8f8074"/><ellipse cx="1" cy="-10" rx="8" ry="4" fill="#a3948a"/><ellipse cx="-1" cy="-16" rx="5.500" ry="3" fill="#8f8074"/><ellipse cx="0" cy="-21" rx="3.500" ry="2.500" fill="#b3a59a"/>`,
    pole: () => rect(-1.5, -34, 3, 35, '#d94b3d') + rect(-1.5, -34, 3, 7, '#ffffff') + rect(-1.5, -20, 3, 7, '#ffffff'),
    mani: () => path('M-26 1L-22 -13H22L26 1Z', '#a89a8d') + path('M-20 -13L-14 -18H13L20 -13Z', '#bbaea2') + rect(-15, -10, 11, 6, '#d8cec4', 2) + rect(2, -9, 13, 6, '#d8cec4', 2) + line('M-12 -7H-7M5 -6H12', '#8a7b6f', 1),
    chorten: (s = 1) => put(0, 0, rect(-17, -7, 34, 8, '#f2ece1') + rect(-13, -14, 26, 8, '#ffffff') + rect(-13, -9, 26, 2, '#c8553d') + path('M-9 -14Q-12 -30 0 -31Q12 -30 9 -14Z', '#ffffff') + path('M0 -31Q12 -30 9 -14H2Z', '#e7dfd2') + path('M-3 -31L0 -50L3 -31Z', '#e0a93a') + dot(0, -51, 2.5, '#e0a93a'), s),
    house: (s = 1, roof = '#3f8f6a') => put(0, 0, rect(-21, -24, 42, 25, '#f1e6d4') + path('M-26 -23L-15 -39H15L26 -23Z', roof) + rect(-4, -14, 9, 15, '#7a4f33') + rect(-16, -18, 8, 8, '#6fa5c9') + rect(9, -18, 8, 8, '#6fa5c9'), s),
    ladakhi: (s = 1) => put(0, 0, rect(-23, -32, 46, 33, '#fbf4e8') + rect(-25, -36, 50, 5, '#8a4b32') + rect(-25, -38, 50, 3, '#c9a86a') + [-15, -2, 11].map(x => rect(x - 3, -26, 10, 10, '#7a3f2b') + rect(x - 1, -24, 6, 7, '#4b5a72')).join('') + rect(-5, -12, 10, 13, '#7a3f2b') + line('M-22 -38V-46M22 -38V-46', '#8a6a4a', 1.5), s),
    tent: (s = 1, c = ['#f39a3d', '#d97f25']) => put(0, 0, path('M-25 1L0 -30L25 1Z', c[0]) + path('M0 -30L25 1H6Z', c[1]) + path('M-7 1L0 -17L7 1Z', '#4a3527'), s),
    dome: (s = 1) => put(0, 0, path('M-30 1Q-30 -27 0 -29Q30 -27 30 1Z', '#f6f3ea') + path('M0 -29Q30 -27 30 1H13Q15 -18 0 -29Z', '#e2dccd') + line('M0 -29Q-14 -20 -14 1M0 -29V-13', '#cfc7b5', 1) + path('M-7 1V-13Q0 -18 7 -13V1Z', '#7c5a45') + rect(-1, -36, 2, 8, '#7c5a45') + path('M1 -36L11 -33L1 -30Z', '#e0483e'), s),
    milestone: (left) => path('M-11 1V-17Q-11 -27 0 -27Q11 -27 11 -17V1Z', '#ffffff') + path('M-11 -16Q-11 -27 0 -27Q11 -27 11 -16Z', '#f2c230')
      + `<text x="0" y="-18" text-anchor="middle" font-size="6.500" font-weight="800" fill="#5b430c">LEH</text><text x="0" y="-5" text-anchor="middle" font-size="9" font-weight="800" fill="#2b2f3a">${left}</text>`,
    passSign: (name, alt) => rect(-38, -2, 4, 4, '#6b5a4a') + rect(-35, -42, 4, 43, '#6b5a4a') + rect(31, -42, 4, 43, '#6b5a4a') + rect(-44, -62, 88, 32, '#f7c93c', 3) + rect(-42, -60, 84, 28, '#f7c93c', 2)
      + `<text x="0" y="-48" text-anchor="middle" font-size="10" font-weight="800" fill="#2b2f3a">${name}</text><text x="0" y="-37" text-anchor="middle" font-size="9" font-weight="700" fill="#2b2f3a">${alt.toLocaleString('en')} m</text>`,
    board: (name) => { const w = name.length * 5.6 + 16; return rect(-1.5, -38, 3, 39, '#6b5a4a') + rect(n1(-w / 2), -52, n1(w), 18, '#2f7d4d', 3) + `<text x="0" y="-39.500" text-anchor="middle" font-size="9.500" font-weight="700" fill="#ffffff">${name}</text>`; },
  };

  // One bigger drawing for each stop, about 150 wide.
  const PLACES = {
    manali: () => put(-62, 0, A.pine(1.1)) + put(70, -3, A.pine(1.25)) + put(-26, -2, A.house(1, '#b5533c')) + put(26, 0, A.house(1.15, '#3f7f9c')) + put(52, 1, A.bush(0.8)),
    tunnel: () => '',
    sissu: () => path('M-78 1L-66 -74L-34 -104L-4 -92L22 -108L52 -70L66 1Z', '#8b8f86') + path('M22 -108L52 -70L66 1H24L14 -50Z', '#777c76')
      + path('M-12 -95L2 -95L7 -52L12 1H-18L-14 -50Z', '#e9f6fd') + line('M-7 -90L-9 -46L-11 -2M-1 -90L1 -48L3 -2M3 -82L7 -40L8 -2', '#b8dff2', 2) + `<ellipse cx="-3" cy="0" rx="27" ry="5" fill="#e9f6fd"/>` + put(66, 1, A.house(0.85, '#3f8f6a')) + put(-66, 1, A.poplar(0.75)),
    keylong: () => put(-56, -14, A.house(0.75, '#3f8f6a')) + put(-18, -20, A.house(0.75, '#b5533c')) + put(22, -16, A.house(0.75, '#4b79a8')) + put(60, -12, A.house(0.7, '#3f8f6a'))
      + put(-38, 0, A.house(0.95, '#b5533c')) + put(8, 1, A.house(1.05, '#3f8f6a')) + put(52, 0, A.house(0.95, '#c98a2e')) + put(-74, 1, A.poplar(0.9)) + put(80, 1, A.poplar(1)),
    jispa: () => put(-52, 0, A.tent(1)) + put(0, -4, A.tent(0.85, ['#4f9fd0', '#3b86b5'])) + put(46, 0, A.tent(1.05, ['#e8604c', '#cc4a38'])) + put(78, 0, A.poplar(1)) + put(-84, 0, A.poplar(0.85))
      + line('M16 0L25 -5M25 0L16 -5', '#6b4a30', 2.5) + path('M15 -4Q16 -13 20.500 -17Q25 -12 26 -4Z', '#ffb02e') + path('M18 -4Q19 -9 20.500 -11Q23 -8 23 -4Z', '#ff6a2e'),
    zingzing: () => put(-34, 0, A.dome(1)) + put(30, 1, FIND.truck()) + put(-76, 1, A.rock(0.9)) + put(74, 1, A.rock(0.7)),
    baralacha: () => `<ellipse cx="42" cy="-13" rx="60" ry="9" fill="#3fa7c9"/><ellipse cx="34" cy="-15" rx="38" ry="4" fill="#7fcfe4"/>` + flags(-98, -44, -35, -60, 7) + flags(35, -60, 96, -40, 7) + rect(-100, -46, 3, 47, '#7c6f64') + rect(95, -42, 3, 43, '#7c6f64') + put(0, 1, A.passSign('BARALACHA LA', 4850)),
    sarchu: () => [-72, -36, 0, 36, 72].map((x, i) => put(x, i % 2 ? -8 : 0, A.tent(i % 2 ? 0.7 : 0.9, i % 2 ? ['#f6f0e2', '#dcd3c0'] : ['#f3b03d', '#d98f25']))).join(''),
    gata: () => path('M-82 1L-52 -78L-14 -112L34 -104L70 -60L88 1Z', '#a5694b') + path('M34 -104L70 -60L88 1H40L26 -50Z', '#8f573d')
      + line('M-66 -8L62 -16Q72 -20 60 -25L-48 -32Q-58 -36 -46 -41L48 -48Q56 -52 46 -56L-34 -63Q-42 -67 -32 -71L30 -78Q37 -82 28 -86L-14 -92Q-18 -96 -8 -99L14 -103', '#e8d9c4', 3.4),
    lachulung: () => path('M-92 1L-86 -56L-74 -70L-64 -50L-58 1Z', '#b08264') + path('M62 1L68 -64L80 -78L90 -54L98 1Z', '#b08264') + path('M80 -78L90 -54L98 1H84Z', '#96694d') + flags(-72, -62, -34, -58, 5, 7) + flags(34, -58, 78, -68, 5, 7) + put(0, 1, A.passSign('LACHULUNG LA', 5065)),
    pang: () => put(-58, 0, A.dome(0.9)) + put(2, 1, A.dome(1.15)) + put(62, 0, A.dome(0.95)) + put(34, 2, rect(-9, -8, 18, 3, '#8a6a4a') + rect(-7, -5, 2, 6, '#8a6a4a') + rect(5, -5, 2, 6, '#8a6a4a') + rect(-5, -15, 8, 7, '#c9cfd8', 2) + line('M-2 -18Q1 -21 -2 -24', '#ffffff', 1.5)),
    more: () => path('M-40 1Q-34 -22 0 -26Q34 -22 40 1Z', '#3b302b') + path('M0 -26Q34 -22 40 1H10Z', '#2c2420') + path('M-8 1L0 -16L8 1Z', '#b98b52') + line('M-40 1L-56 4M40 1L56 4M-24 -18L-38 -2M24 -18L38 -2', '#8a7b6f', 1) + put(62, 1, FIND.goat()) + put(-70, 1, FIND.goat()) + put(86, 0, put(0, 0, FIND.goat(), 0.8)),
    tanglang: () => flags(-96, -52, -35, -61, 7) + flags(35, -61, 72, -52, 4, 7) + rect(-98, -54, 3, 55, '#7c6f64') + put(78, 1, A.chorten(1.05)) + put(0, 1, A.passSign('TANGLANG LA', 5328)),
    rumtse: () => rect(-86, -5, 172, 6, '#7fb04a', 3) + line('M-80 -2H80', '#679a3a', 1.5) + put(-46, -4, A.ladakhi(0.9)) + put(10, -2, A.ladakhi(1.1)) + put(60, -4, A.ladakhi(0.8)) + put(-80, 0, A.poplar(0.9)) + put(86, 0, A.poplar(0.8)),
    upshi: () => `<rect x="-92" y="-10" width="184" height="12" rx="5" fill="#49a9b8"/>` + line('M-76 -5H-50M-20 -3H8M34 -6H66', '#a5dfe6', 1.5) + rect(-70, -19, 140, 5, '#7c6f64') + rect(-66, -54, 5, 56, '#8a4b32') + rect(61, -54, 5, 56, '#8a4b32') + line('M-63 -52Q0 -14 63 -52', '#8a7b6f', 1.5) + flags(-63, -50, 63, -50, 14, 17) + put(88, 1, A.poplar(0.9)) + put(-88, 1, A.poplar(0.8)),
    thiksey: () => path('M-90 1L-70 -34L-42 -58L-10 -70L26 -66L56 -40L86 1Z', '#b98f6a') + path('M26 -66L56 -40L86 1H50L30 -36Z', '#a57c58')
      + [[-62, -20, 22, 13], [-36, -18, 20, 14], [-8, -16, 24, 15], [22, -19, 22, 14], [48, -14, 20, 12], [-50, -38, 20, 14], [-24, -38, 24, 17], [6, -38, 22, 17], [32, -40, 18, 14], [-30, -60, 20, 18]].map(([x, y, w, h]) => rect(x, y - h + 4, w, h, '#ffffff') + rect(x, y - h + 4, w, 2.5, '#8a3b2e') + [0.2, 0.6].map(t => rect(n1(x + w * t), y - h + 10, 3.5, 4.5, '#5b4a44')).join('')).join('')
      + rect(-8, -88, 34, 32, '#c0392b') + rect(-10, -92, 38, 5, '#f2c230') + [-3, 8, 19].map(x => rect(x - 1, -80, 5, 8, '#f6e9d2')).join('') + rect(7, -99, 4, 8, '#f2c230') + put(-82, 1, A.poplar(0.7)) + put(80, 1, A.poplar(0.8)),
    leh: () => path('M-92 1L-74 -30L-40 -50L30 -54L62 -34L94 1Z', '#bb9068') + path('M30 -54L62 -34L94 1H58L38 -30Z', '#a67d57')
      + path('M-42 -44L-36 -108H28L34 -48Z', '#e3cba6') + path('M6 -108H28L34 -48H10Z', '#d0b58d') + rect(-38, -111, 68, 5, '#8a4b32') + rect(-18, -122, 30, 13, '#e3cba6') + rect(-20, -125, 34, 4, '#8a4b32')
      + [-100, -87, -74, -61].map((y, r) => [-30, -19, -8, 3, 14, 23].map(x => rect(x - r * 0.4, y, 5, 7, '#5f4632')).join('')).join('')
      + put(-66, 1, A.ladakhi(0.75)) + put(-24, 1, A.ladakhi(0.8)) + put(20, 1, A.ladakhi(0.75)) + put(70, 1, A.chorten(1)) + flags(-38, -112, -84, -48, 7, 8),
  };

  // The hidden finds. About 44 wide and tall.
  const FIND = {
    apples: () => [[-10, -19], [-1, -20], [8, -19], [-5, -25], [4, -25]].map(([x, y], i) => dot(x, y, 5.5, i % 2 ? '#e0483e' : '#c9342c') + dot(x - 1.500, y - 1.500, 1.3, '#ffb3a8')).join('') + line('M-5 -30L-3 -34M4 -30L5 -33', '#5b7a35', 1.5) + rect(-18, -17, 36, 18, '#b98047', 1) + line('M-18 -11H18M-18 -5H18', '#94622f', 1.2),
    chai: () => rect(-19, -40, 2.5, 41, '#7a5230') + rect(16.5, -40, 2.5, 41, '#7a5230') + path('M-24 -33L-18 -44H18L24 -33Z', '#e0483e') + [-16, -4, 8].map(x => path(`M${x} -33L${x * 0.75} -44H${x * 0.75 + 5}L${x + 8} -33Z`, '#ffffff')).join('') + rect(-18, -16, 36, 17, '#a9713f') + rect(-20, -19, 40, 4, '#c98f57') + path('M-9 -19V-27H2V-19Z', '#9aa4b2') + line('M2 -25Q7 -25 6 -20M-9 -24L-14 -27', '#9aa4b2', 2) + rect(9, -24, 5, 5, '#f6d7a8') + line('M11 -26Q13 -28 11 -30', '#ffffff', 1.3),
    truck: () => rect(-24, -32, 30, 26, '#f2c230', 2) + rect(-24, -32, 30, 5, '#e0483e') + dot(-9, -17, 6, '#e0483e') + dot(-9, -17, 3, '#ffffff') + [-19, 1].map(x => dot(x, -17, 2.2, '#3f7fd6')).join('') + path('M7 -29H18Q22 -29 23 -22L25 -14V-6H7Z', '#e8604c') + path('M11 -25H17Q19 -25 20 -17H11Z', '#bfe3f2') + rect(6, -33, 16, 4, '#3f9d5a', 1) + rect(-25, -7, 51, 3, '#4b3a30') + [-15, 15].map(x => dot(x, -3, 5.5, '#2b2f3a') + dot(x, -3, 2.2, '#aab2c0')).join(''),
    wheel: () => rect(-16, -5, 32, 6, '#a89a8d') + rect(-14, -40, 3, 36, '#8a3b2e') + rect(11, -40, 3, 36, '#8a3b2e') + path('M-20 -39L0 -48L20 -39Z', '#8a3b2e') + rect(-9, -35, 18, 27, '#e0a93a', 3) + rect(-9, -31, 18, 2.5, '#b5782a') + rect(-9, -14, 18, 2.5, '#b5782a') + line('M-5 -22H-1M2 -22H6M-4 -18H4', '#8a5a1c', 1.6) + rect(-1, -39, 2, 34, '#b5782a'),
    noodles: () => line('M-7 -27Q-4 -31 -7 -35M1 -27Q4 -32 1 -37M9 -27Q12 -31 9 -35', '#ffffff', 2) + path('M-19 -19H19Q18 -2 7 0H-7Q-18 -2 -19 -19Z', '#e0483e') + `<ellipse cx="0" cy="-19" rx="19" ry="5" fill="#f7d774"/>` + line('M-13 -19Q-9 -22 -5 -19T3 -19T11 -19M-9 -17Q-5 -20 -1 -17T7 -17', '#d9a93a', 1.4) + line('M5 -20L20 -36M9 -19L24 -33', '#7a5230', 1.8) + rect(-13, -12, 26, 2, '#ffffff', 1),
    snowman: () => dot(0, -10, 12, '#ffffff') + dot(0, -29, 8.5, '#ffffff') + path('M3 -21Q12 -16 12 -8Q10 2 0 2Q7 -6 3 -21Z', '#d8e4ef') + path('M-8.500 -32Q0 -39 8.500 -32L8.500 -29Q0 -35 -8.500 -29Z', '#4f8cff') + path('M8 -32L15 -35L13 -30Z', '#4f8cff') + dot(-3, -29, 1.3, '#2b2f3a') + dot(3, -29, 1.3, '#2b2f3a') + path('M0 -27L8 -25L0 -24Z', '#f28a2e') + [-14, -8].map(y => dot(0, y, 1.4, '#2b2f3a')).join('') + line('M-11 -14L-21 -22M11 -14L21 -20', '#6b4a30', 2),
    yak: () => path('M-24 -2Q-26 -26 -8 -30Q8 -34 17 -24L19 -8L15 -2Z', '#4a3a33') + path('M-24 -3L-20 2L-16 -3L-12 2L-8 -3L-4 2L0 -3L4 2L8 -3L12 2L16 -3Z', '#3a2d27') + path('M13 -27Q24 -28 25 -18Q25 -9 18 -9Q11 -10 12 -20Z', '#5b4840') + line('M15 -27Q13 -35 18 -37M23 -26Q28 -32 25 -37', '#e8dcc6', 2.4) + `<ellipse cx="21" cy="-12" rx="4" ry="3" fill="#c9a893"/>` + line('M15.500 -19H18.500M21.500 -19H24', '#1e1613', 1.4) + path('M-8 -30Q2 -36 12 -27Q4 -24 -8 -30Z', '#6b554b'),
    marmot: () => path('M-11 1Q-14 -20 -3 -26Q8 -28 11 -12L12 1Z', '#b5793f') + path('M-5 1Q-7 -14 1 -18Q7 -14 7 1Z', '#e3b87c') + dot(1, -30, 8.5, '#b5793f') + dot(-5, -37, 2.6, '#8f5a2b') + dot(7, -37, 2.6, '#8f5a2b') + dot(-1.500, -31, 1.4, '#1e1613') + dot(5, -31, 1.4, '#1e1613') + `<ellipse cx="2" cy="-27.500" rx="3" ry="2.200" fill="#e3b87c"/>` + dot(2, -28.5, 1.2, '#4a2f1c') + rect(1, -26, 2.2, 2.5, '#ffffff') + line('M-4 -14L2 -11M9 -14L4 -11', '#8f5a2b', 3) + path('M-11 1Q-22 0 -20 -7Q-14 -8 -9 -3Z', '#8f5a2b'),
    moto: () => [-15, 15].map(x => `<circle cx="${x}" cy="-8" r="8" fill="none" stroke="#2b2f3a" stroke-width="3.600"/>` + dot(x, -8, 2, '#aab2c0')).join('') + line('M-15 -8L-5 -18H8L15 -8M8 -18L5 -29M-5 -18L1 -7H8L9 -17', '#5b6475', 2.6) + path('M-6 -23Q4 -29 9 -20L-3 -17Z', '#8c2f2f') + rect(-18, -23, 14, 4.5, '#2b2f3a', 2) + rect(-24, -31, 12, 10, '#6b7d4a', 2) + line('M1 -31L8 -30', '#2b2f3a', 2.4) + dot(10, -24, 2.6, '#ffe39a') + [[-12, -4], [12, -3], [0, -8], [5, -22]].map(([x, y]) => dot(x, y, 1.7, '#9a7048')).join(''),
    star: () => line('M-22 -40L1 -24', '#ffe9a8', 5) + line('M-18 -44L4 -29M-20 -33L-3 -21', '#ffd45c', 1.8) + path('M8 -34L12.500 -25L22 -23.500L15 -17L16.500 -7L8 -12L-0.500 -7L1 -17L-6 -23.500L3.500 -25Z', '#ffd45c') + dot(5, -20, 1.3, '#7a5a12') + dot(11, -20, 1.3, '#7a5a12') + line('M6 -16.500Q8 -14.500 10 -16.500', '#7a5a12', 1.2),
    kiang: () => line('M-13 -12L-15 0M-7 -12L-6 0M7 -12L6 0M12 -13L14 0', '#f0e3cd', 3.4) + path('M-18 -20Q-14 -27 0 -25Q12 -26 16 -20Q16 -10 8 -10H-10Q-19 -10 -18 -20Z', '#b5713f') + path('M-12 -12Q0 -16 13 -12Q8 -9 -8 -9Z', '#f6ebd8') + path('M9 -22L17 -39L24 -36Q28 -30 27 -27L21 -28L17 -14Z', '#b5713f') + path('M22 -29Q28 -30 27 -26Q24 -25 21 -27Z', '#f6ebd8') + path('M17 -39L18 -45L21 -38Z', '#8f5228') + line('M9 -24L16 -39', '#4a2f1c', 2.4) + dot(21.5, -33, 1.2, '#1e1613') + line('M-18 -20Q-23 -15 -21 -8', '#4a2f1c', 2.2),
    goat: () => line('M-9 -8V0M-4 -8V0M5 -8V0M9 -8V0', '#6b5a4a', 2.6) + path('M-15 -10Q-18 -24 -6 -25Q6 -28 12 -20Q15 -8 10 -5L6 -8L2 -4L-3 -8L-8 -4L-12 -8Z', '#f6efe2') + path('M-12 -8Q0 -14 12 -9L10 -5L6 -8L2 -4L-3 -8L-8 -4Z', '#e2d7c3') + path('M8 -22L13 -31Q20 -32 20 -24L17 -17Q11 -16 8 -22Z', '#f6efe2') + line('M13 -31Q8 -37 10 -43M17 -31Q17 -38 22 -41', '#8a7b6f', 2.2) + dot(16, -26, 1.2, '#1e1613') + line('M17 -17V-12', '#d6c9b2', 2) + path('M12 -27L6 -25L11 -23Z', '#e2d7c3'),
    sign: () => rect(-14, -24, 3, 25, '#6b5a4a') + rect(11, -24, 3, 25, '#6b5a4a') + rect(-23, -44, 46, 25, '#f7c93c', 3) + `<rect x="-21" y="-42" width="42" height="21" rx="2" fill="none" stroke="#2b2f3a" stroke-width="1.200"/><text x="0" y="-33.500" text-anchor="middle" font-size="7" font-weight="800" fill="#2b2f3a">BE GENTLE</text><text x="0" y="-25.500" text-anchor="middle" font-size="7" font-weight="800" fill="#2b2f3a">ON MY BENDS</text>`.replace(/font-size="7"/g, 'font-size="5.800"'),
    chorten: () => A.chorten(0.88),
    apricot: () => [[-9, -16], [0, -18], [9, -16], [-4, -23], [5, -23]].map(([x, y], i) => dot(x, y, 5.5, i % 2 ? '#f7a440' : '#f28a2e') + line(`M${x - 1} ${y - 4}Q${x - 3} ${y} ${x - 1} ${y + 4}`, '#d9701c', 0.9)).join('') + path('M4 -28Q10 -35 15 -30Q10 -25 4 -28Z', '#6da14a') + path('M-19 -15H19L14 1H-14Z', '#b98047') + line('M-18 -10H18M-16 -5H16M-9 -15L-7 1M0 -15V1M9 -15L7 1', '#94622f', 1.1),
  };
  const find = (id) => `<svg viewBox="-27 -50 54 54" aria-hidden="true">${FIND[id]()}</svg>`;

  // What grows (or just sits) here.
  function scatter(km, i) {
    const r = hash(i * 3 + 1), s = 0.75 + hash(i * 3 + 2) * 0.45, pick = (...l) => l[Math.floor(r * l.length)];
    const k = km < 25 ? pick('pine', 'pine', 'pine', 'pine', 'bush', 'rock') : km < 62 ? pick('poplar', 'pine', 'bush', 'bush', 'rock', '') : km < 101 ? pick('poplar', 'bush', 'bush', 'rock', 'mani', '')
      : km < 133 ? pick('rock', 'rock', 'cairn', 'tuft', '') : km < 160 ? pick('snowrock', 'snowrock', 'pole', 'pole', 'cairn') : km < 221 ? pick('rock', 'red', 'cairn', 'mani', 'tuft', '')
      : km < 240 ? pick('snowrock', 'pole', 'cairn', '') : km < 258 ? pick('red', 'red', 'rock', '') : km < 307 ? pick('tuft', 'tuft', 'tuft', 'cairn', '', '')
      : km < 334 ? pick('snowrock', 'pole', 'cairn', 'snowrock') : km < 375 ? pick('red', 'ladakhi', 'poplar', 'tuft', 'mani') : pick('poplar', 'poplar', 'poplar', 'bush', 'ladakhi', 'mani');
    return !k ? '' : k === 'red' ? A.rock(s * 1.3, ['#b0714e', '#965a3c']) : k === 'ladakhi' ? A.ladakhi(s * 0.85) : k === 'rock' && km > 160 ? A.rock(s, ['#b59a80', '#9c8168']) : A[k](s);
  }

  // Everything standing beside the road around a kilometre, placed
  // relative to `anchor`. Places sit a little past their kilometre, so
  // Rep pulls up right in front.
  const AHEAD = 0.9;
  function roadside(anchor, { plain = false } = {}) {
    const from = anchor - (plain ? 1.2 : 2.2), to = anchor + (plain ? 3.2 : 4), x = (km) => (km - anchor) * PX, out = [];
    const inTunnel = (km) => km > TUNNEL[0] - 0.4 && km < TUNNEL[1] + 0.4;
    for (let i = Math.floor(from / 0.31); i * 0.31 < to; i++) {
      const km = i * 0.31 + hash(i) * 0.12;
      if (inTunnel(km) || km > Trip.KM + 1.6 || Trip.STOPS.some(s => Math.abs(km - s.km - AHEAD) < 1) || Trip.FINDS.some(f => Math.abs(km - f.km) < 0.3) || Math.abs(km - Math.round(km / 5) * 5) < 0.16) continue;
      out.push(put(x(km), GROUND + 1 - hash(i + 5) * 4, scatter(km, i)));
    }
    if (!plain) for (let km = Math.max(5, Math.ceil(from / 5) * 5); km < to && km < Trip.KM; km += 5) {
      if (!inTunnel(km) && !Trip.STOPS.some(s => km > s.km - 1 && km < s.km + AHEAD + 1) && !Trip.FINDS.some(f => Math.abs(f.km - km) < 0.4)) out.push(put(x(km), GROUND + 2, A.milestone(Trip.KM - km)));
    }
    for (const s of Trip.STOPS) {
      const km = s.km + AHEAD;
      if (km < from - 1 || km > to + 1) continue;
      out.push(put(x(km), GROUND + 1, PLACES[s.id]()));
      if (!s.pass && s.id !== 'tunnel' && !plain) out.push(put(x(s.km - 0.54), GROUND + 2, A.board(s.name)));
    }
    if (to > TUNNEL[0] - 1 && from < TUNNEL[1] + 1) out.push(put(x(TUNNEL[0]), 0, tunnel()));
    if (!plain) for (const f of Trip.FINDS) if (f.km > from && f.km < to) out.push(`<g class="rd-find" data-find="${f.id}" transform="translate(${n1(x(f.km))} ${GROUND + (f.id === 'star' ? -78 : 2)})"><g>${FIND[f.id]()}</g></g>`);
    return out.join('');
  }
  // The Atal Tunnel, cut open so you can see Rep inside.
  function tunnel() {
    const w = (TUNNEL[1] - TUNNEL[0]) * PX;
    let lamps = '';
    for (let x = 60; x < w - 30; x += 66) lamps += `<path d="M${x - 12} 92H${x + 12}L${x + 40} ${GROUND}H${x - 40}Z" fill="#ffe9a8" opacity=".13"/>` + rect(x - 12, 88, 24, 4, '#ffe9a8', 2);
    const face = (x, dir) => rect(x - 13, 66, 26, GROUND - 64, '#cfc9bd') + rect(x - 17, 60, 34, 9, '#b5ada0', 2) + rect(dir > 0 ? x + 5 : x - 13, 69, 8, GROUND - 67, '#b5ada0');
    return path(`M0 70L-46 70L-22 34L4 22L30 -10H${w - 30}L${w - 4} 22L${w + 22} 34L${w + 46} 70L${w} 70Z`, '#7f8c80') + path(`M30 -10H${w - 30}L${w - 60} 40L60 34Z`, '#8d998c')
      + path(`M-46 70L0 70V${GROUND}H-30Z`, '#7f8c80') + path(`M${w + 46} 70L${w} 70V${GROUND}H${w + 30}Z`, '#6f7c71')
      + rect(0, 68, w, GROUND - 66, '#39404f') + rect(0, 150, w, GROUND - 148, '#4a5263') + rect(0, 148, w, 2.5, '#f2c230') + lamps + face(0, 1) + face(w, -1)
      + rect(-38, 40, 76, 17, '#2f7d4d', 3) + `<text x="0" y="52" text-anchor="middle" font-size="9.500" font-weight="800" fill="#ffffff">ATAL TUNNEL</text>`;
  }

  // ---------------- Rep, riding or walking ----------------
  // The same parts as everywhere else, turned to face the road. Colours
  // are written here too, because an image file can't see the app's CSS.
  const STYLE = (accent) => `
    .rr .b-legs,.rr .b-shadow,.rr .b-dumbbell,.rr .b-sparks,.rr .b-zzz,.rr .b-eyes-closed,.rr .b-mouth-open{display:none}
    .rr .b-arm rect{fill:#ffd2b6} .rr .b-arm.l,.rr .b-arm.r{transform-origin:0 0} .rr .b-body,.rr .b-band,.rr .b-tails{fill:${accent}} .rr .b-belly{fill:#fff;opacity:.2}
    .rr .b-head{fill:#ffdcc4} .rr .b-hair{fill:#2b2f3a} .rr .b-eyes ellipse{fill:#1e2230} .rr .b-shine{fill:#fff} .rr .b-blush{fill:#ff8fa3;opacity:.6}
    .rr .b-eyes-happy{fill:none;stroke:#1e2230;stroke-width:2.6;stroke-linecap:round} .rr .b-mouth-smile{fill:none;stroke:#7a2a3a;stroke-width:2.2;stroke-linecap:round}
    .rr .b-all{animation:none} .rr.open .b-eyes-happy,.rr.glad .b-eyes{display:none} .rr.open .b-eyes,.rr.glad .b-eyes-happy{display:inline}
    .rr text{font-family:inherit}`;
  const S = 0.68; // Rep's size
  const HAT = path('M20 33Q21 3 50 3Q79 3 80 33Q50 20 20 33Z', '#d9534a') + path('M27 17Q50 7 73 17L76 23Q50 12 24 23Z', '#ffffff') + path('M18 36Q50 20 82 36L81 26Q50 11 19 26Z', '#fff4e0') + dot(50, 2, 6.5, '#fff4e0');
  const SCARF = path('M29 70Q50 80 71 70L72 78Q50 88 28 78Z', '#d9534a') + path('M62 76L74 92L66 94L57 79Z', '#c2423a');
  function figure(o, arm, cold) {
    const parts = o.rep.replace('<g class="b-arm l">', `<g class="b-arm l" transform="rotate(${arm} 31.5 75)">`);
    return `<g transform="scale(${S}) translate(-50 0)"><g class="rr ${o.mood || 'glad'}"><g transform="translate(100 0) scale(-1 1)">${parts}</g><g data-r="warm" opacity="${cold ? 1 : 0}">${SCARF}${HAT}</g></g></g>`;
  }
  const PIN = `<g transform="translate(0 -62)"><path d="M0 34Q-21 8 -21 -9A21 21 0 0 1 21 -9Q21 8 0 34Z" fill="#e0483e"/><circle cx="0" cy="-9" r="8.500" fill="#ffffff"/></g>`;

  // Leg positions for a spot on the road, so Rep pedals or steps exactly
  // as far as the road has moved.
  function motion(km) {
    const px = km * PX, crank = px / 44, hip = [-7, -38], out = { wheel: n1(px / 15 * 57.2958 % 360), step: Math.sin(px / 11), bob: Math.abs(Math.sin(px / 11)) * 1.6 };
    out.legs = [0, Math.PI].map(a => {
      const foot = [-1 + Math.cos(crank + a) * 7, -15 + Math.sin(crank + a) * 7], dx = foot[0] - hip[0], dy = foot[1] - hip[1], d = Math.hypot(dx, dy), L = 16.6;
      const h = Math.sqrt(Math.max(0, L * L - d * d / 4)), knee = [hip[0] + dx / 2 + dy / d * h, hip[1] + dy / 2 - dx / d * h];
      return `M${hip.map(n1).join(' ')}L${knee.map(n1).join(' ')}L${foot.map(n1).join(' ')}`;
    });
    const t = crank;
    out.crank = `M${n1(-1 + Math.cos(t) * 7)} ${n1(-15 + Math.sin(t) * 7)}L${n1(-1 - Math.cos(t) * 7)} ${n1(-15 - Math.sin(t) * 7)}`;
    out.walk = [1, -1].map(k => `M${k * 3.5 - 1} -13L${n1(k * 3.5 - 1 + k * out.step * 7)} ${n1(-3 - Math.max(0, k * Math.cos(px / 11)) * 3)}`);
    return out;
  }
  const spokes = (x) => `<circle cx="${x}" cy="-15" r="14" fill="none" stroke="#23262f" stroke-width="3.600"/><g data-r="w${x < 0 ? 1 : 2}">${line(`M${x} -27V-3M${x - 12} -15H${x + 12}`, '#c3cad6', 1)}</g>`;
  function traveller(km, o) {
    const m = motion(km), cold = Trip.altAt(km) > 4000, leg = (d, c, r, w = 6.5) => `<path data-r="${r}" d="${d}" fill="none" stroke="${c}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const ride = `
      <g data-r="beam" opacity="${o.light === 'night' ? 1 : 0}"><path d="M27 -37L150 -30V6H62Z" fill="url(#${o.id}b)"/></g>
      ${o.rep ? leg(m.legs[1], '#1f222c', 'l2') : ''}
      ${spokes(-22)}${spokes(22)}
      ${line('M-22 -15L-10 -32H13L22 -15M-10 -32L-1 -15L13 -32M-22 -15H-1M13 -32L11 -40M11 -41L17 -42', '#f25f3a', 3.4)}${line('M-10 -32L-11 -37', '#f25f3a', 3)}${rect(-18, -40, 14, 4, '#23262f', 2)}
      ${rect(-33, -36, 15, 12, '#e8a33d', 3)}${rect(-33, -32, 15, 2.5, '#b5782a')}${dot(25, -36, 2.6, '#ffe39a')}
      ${leg(m.crank, '#c3cad6', 'cr', 2.6)}${dot(-1, -15, 3, '#c3cad6')}
      ${o.rep ? leg(m.legs[0], '#2b2f3a', 'l1') + `<g transform="translate(-7 -107)">${figure(o, 34, cold)}</g>` : ''}`;
    const walk = !o.rep ? '' : `
      ${leg(m.walk[1], '#1f222c', 's2')}${leg(m.walk[0], '#2b2f3a', 's1')}
      <g data-r="bob" transform="translate(0 ${n1(-m.bob)})">
        ${rect(-29, -44, 18, 28, '#e8a33d', 6)}${rect(-29, -32, 18, 3, '#b5782a')}${rect(-31, -51, 21, 9, '#5b8f6a', 4.5)}
        <g transform="translate(0 -77)">${figure(o, 14, cold)}</g>
      </g>`;
    const bike = o.mode === 'bike';
    return `<ellipse cx="0" cy="1" rx="30" ry="3.500" fill="#000000" opacity=".22"/><g data-r="ride" ${bike ? '' : 'display="none"'}>${ride}</g><g data-r="walk" ${bike ? 'display="none"' : ''}>${walk}</g>${o.rep ? '' : PIN}`;
  }

  // ---------------- the picture ----------------
  // Attributes that change with the kilometre, by layer name. The first
  // drawing and every later frame use the same list.
  function frame(km, o) {
    const l = look(km, o.light), px = km * PX, slide = (f, extra = '') => `translate(${n1(-((px * f) % T))} 0)${extra}`;
    const inside = km > TUNNEL[0] + 0.1 && km < TUNNEL[1] - 0.1;
    return {
      sky0: { 'stop-color': l.c[0] }, sky1: { 'stop-color': l.c[1] },
      clouds: { transform: slide(0.012), opacity: o.light === 'night' ? 0.12 : n1(0.9) },
      far: { transform: slide(0.035) }, farFill: { fill: l.c[2] },
      caps: { opacity: n1(0.95 - (o.light === 'night' ? 0.55 : 0)) },
      ridge: { transform: `${slide(0.14)} translate(0 ${n1(170 * (1 - l.ridge))}) scale(1 ${n1(l.ridge * 100) / 100})` }, ridgeFill: { fill: l.c[3] },
      hills: { transform: slide(0.4), fill: l.c[4] },
      river: { opacity: n1(l.river) },
      land: { fill: l.c[5] }, front: { fill: mix(l.c[5], '#2b2f3a', 0.14) },
      dashes: { transform: `translate(${n1(-(px % 60))} 0)` },
      snow: { opacity: inside ? 0 : n1(l.snow) },
      side: { transform: `translate(${n1(REP - (km - Math.floor(km)) * PX)} 0)` },
    };
  }
  let ids = 0;
  // o: rep (Buddy.parts, or '' without Rep), accent, mode bike | treadmill,
  // light day | dusk | night, mood, plain (no signs or finds), camp.
  function svg(km, o = {}) {
    o = { rep: '', accent: '#4f8cff', mode: 'bike', light: 'day', ...o };
    const g = `rsky${++ids}`;
    o.id = g;
    if (o.camp) o.plain = true;
    const f = frame(km, o);
    const at = (k) => `data-k="${k}" ${Object.entries(f[k]).map(([a, v]) => `${a}="${v}"`).join(' ')}`;
    const stars = Array.from({ length: 34 }, (_, i) => `<circle cx="${n1(hash(i + 200) * W)}" cy="${n1(4 + hash(i + 300) * 52)}" r="${n1(0.6 + hash(i + 400) * 0.8)}" opacity="${n1(0.5 + hash(i + 500) * 0.5)}"/>`).join('');
    const flakes = Array.from({ length: 44 }, (_, i) => dot(n1(hash(i + 600) * W), n1(hash(i + 700) * H - H), n1(1 + hash(i + 800) * 1.5), '#ffffff')).join('');
    const tint = LIGHT[o.light];
    return `<svg xmlns="http://www.w3.org/2000/svg" class="road-svg" viewBox="0 0 ${W} ${H}" data-anchor="${Math.floor(km)}" preserveAspectRatio="xMidYMax slice" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" aria-hidden="true">
      <style>${STYLE(o.accent)}</style>
      <defs><linearGradient id="${g}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" ${at('sky0')}/><stop offset=".75" ${at('sky1')}/></linearGradient>
        <linearGradient id="${g}b"><stop offset="0" stop-color="#fff2b8" stop-opacity=".55"/><stop offset="1" stop-color="#fff2b8" stop-opacity="0"/></linearGradient></defs>
      <rect width="${W}" height="${H}" fill="url(#${g})"/>
      ${o.light === 'night' ? `<g fill="#ffffff">${stars}</g><circle cx="300" cy="32" r="13" fill="#f4f1dc"/><circle cx="305" cy="28" r="11" fill="#18204f"/>` : dot(o.light === 'dusk' ? 286 : 300, o.light === 'dusk' ? 70 : 34, 15, o.light === 'dusk' ? '#ffd08a' : '#fff0b8')}
      <g ${at('clouds')}>${twice(CLOUD(70, 40, 0.9, 0.85) + CLOUD(250, 62, 0.6, 0.7) + CLOUD(420, 34, 1.05, 0.85) + CLOUD(600, 56, 0.75, 0.75))}</g>
      <g ${at('far')}><g ${at('farFill')}>${twice(`<path d="${FAR.body}"/>`)}</g>${twice(path(FAR.shade, '#1b2340').replace('/>', ' opacity=".13"/>'))}<g ${at('caps')}>${twice(path(FAR.caps, '#ffffff'))}</g></g>
      <g ${at('ridge')}><g ${at('ridgeFill')}>${twice(`<path d="${RIDGE.d}"/>`)}</g>${twice(path(RIDGE.shade, '#1b2340').replace('/>', ' opacity=".11"/>'))}</g>
      <g ${at('hills')}>${twice(`<path d="${HILLS}"/>`)}</g>
      <rect y="166" width="${W}" height="54" ${at('land')}/>
      <g ${at('river')}><path d="M0 163Q90 158 180 163T360 162V170Q270 174 180 170T0 171Z" fill="#4fb0c6"/><path d="M20 166H58M112 167H150M214 166H246M300 167H338" stroke="#b5e6ee" stroke-width="1.200" stroke-linecap="round" fill="none"/></g>
      <g ${at('side')}><g data-r="props">${roadside(Math.floor(km), o)}</g></g>
      <rect y="${GROUND}" width="${W}" height="28" fill="#6d7484"/><rect y="${GROUND}" width="${W}" height="2" fill="#f4f1e6"/><rect y="${GROUND + 26}" width="${W}" height="2" fill="#f4f1e6"/>
      <g ${at('dashes')} fill="#ffffff" opacity=".8">${Array.from({ length: 8 }, (_, i) => `<rect x="${i * 60}" y="${GROUND + 13}" width="30" height="2.400"/>`).join('')}</g>
      <rect y="${GROUND + 28}" width="${W}" height="20" ${at('front')}/>
      ${tint ? `<rect width="${W}" height="${H}" fill="${tint[2]}" opacity="${tint[3] * 0.7}" data-r="tint"/>` : ''}
      ${o.camp ? camp(o) : `<g transform="translate(${REP} ${WHEELS})">${traveller(km, o)}</g>`}
      ${o.plain && f.snow.opacity < 0.1 ? '' : `<g ${at('snow')}><g class="rd-snow">${o.plain ? '' : flakes}<g transform="translate(0 ${H})">${flakes}</g></g></g>`}
    </svg>`;
  }

  // The same picture, a little further along.
  function drive(el, km, o) {
    const f = frame(km, o);
    el._k = el._k || Object.fromEntries([...el.querySelectorAll('[data-k]')].map(n => [n.dataset.k, n]));
    el._r = el._r || Object.fromEntries([...el.querySelectorAll('[data-r]')].map(n => [n.dataset.r, n]));
    for (const k in f) for (const a in f[k]) el._k[k].setAttribute(a, f[k][a]);
    const anchor = Math.floor(km), r = el._r;
    if (+el.dataset.anchor !== anchor) { el.dataset.anchor = anchor; r.props.innerHTML = roadside(anchor, o); }
    if (!r.ride) return;
    const m = motion(km), set = (k, a, v) => r[k] && r[k].setAttribute(a, v);
    set('w1', 'transform', `rotate(${m.wheel} -22 -15)`); set('w2', 'transform', `rotate(${m.wheel} 22 -15)`);
    set('l1', 'd', m.legs[0]); set('l2', 'd', m.legs[1]); set('cr', 'd', m.crank);
    set('s1', 'd', m.walk[0]); set('s2', 'd', m.walk[1]); set('bob', 'transform', `translate(0 ${n1(-m.bob)})`);
    const cold = Trip.altAt(km) > 4000 ? 1 : 0;
    if (el._cold !== cold) { el._cold = cold; el.querySelectorAll('[data-r="warm"]').forEach(n => n.setAttribute('opacity', cold)); }
  }

  // Rep by the fire, for a session without a distance.
  function camp(o) {
    return `<g transform="translate(214 ${GROUND + 8})">${A.tent(1.7, ['#f39a3d', '#d97f25'])}</g>
      <g transform="translate(142 ${WHEELS + 1})"><ellipse cx="0" cy="1" rx="60" ry="9" fill="#ffb02e" opacity=".22"/>${line('M-12 0L12 -6M12 0L-12 -6', '#6b4a30', 4)}
        <g class="rd-fire">${path('M-11 -5Q-12 -20 -2 -33Q0 -24 6 -24Q12 -16 11 -5Z', '#ff8a2e')}${path('M-6 -5Q-6 -14 0 -21Q6 -13 6 -5Z', '#ffd95a')}</g></g>
      <g transform="translate(86 ${WHEELS})">${o.rep ? `<ellipse cx="0" cy="1" rx="22" ry="3.500" fill="#000000" opacity=".25"/>${line('M-5 -10L-6 -3M5 -10L7 -3', '#2b2f3a', 6.5)}<g transform="translate(0 -77)">${figure(o, 50, true)}</g>` : PIN}</g>`;
  }

  // ---------------- postcards, stamp, height profile ----------------
  const PC = { w: 400, h: 300 };
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  function postcard(stop, o = {}) {
    const scene = svg(stop.km, { ...o, light: 'day', plain: true, mood: 'glad', mode: hash(stop.km + 3) < 0.5 ? 'bike' : 'treadmill' })
      .replace('<svg ', '<svg x="12" y="12" width="376" height="230" ');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${PC.w} ${PC.h}" ${o.share ? `width="${PC.w * 3}" height="${PC.h * 3}"` : ''} class="postcard" font-family="-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" role="img" aria-label="Postcard from ${stop.name}">
      <rect width="${PC.w}" height="${PC.h}" rx="10" fill="#fffaf0"/>${scene}
      <text x="18" y="271" font-size="25" font-weight="800" fill="#2b2f3a">${esc(stop.name)}</text>
      <text x="18" y="289" font-size="12.500" font-weight="600" fill="#6b6456">${stop.alt.toLocaleString('en')} m · ${stop.km ? `${stop.km} km from Manali` : 'where it all begins'}</text>
      ${o.date ? `<g transform="rotate(-8 346 268)" opacity=".82"><circle cx="346" cy="268" r="24" fill="none" stroke="#b5413a" stroke-width="2"/><circle cx="346" cy="268" r="19.500" fill="none" stroke="#b5413a" stroke-width="1"/><text x="346" y="266" text-anchor="middle" font-size="10" font-weight="800" fill="#b5413a">${esc(o.date[0])}</text><text x="346" y="277" text-anchor="middle" font-size="9" font-weight="700" fill="#b5413a">${esc(o.date[1])}</text></g>${line('M300 258Q308 254 316 258T324 258M296 268Q306 264 316 268M300 278Q308 274 316 278T324 278', '#b5413a', 1.2).replace('/>', ' opacity=".6"/>')}` : ''}
    </svg>`;
  }
  // A postcard as a PNG, to share.
  function image(stop, o) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = PC.w * 3; c.height = PC.h * 3;
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(b => (b ? resolve(b) : reject(new Error('empty image'))), 'image/png');
      };
      img.onerror = () => reject(new Error('could not draw the postcard'));
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(postcard(stop, { ...o, share: true }));
    });
  }

  const stamp = (date) => `<svg class="trip-stamp" viewBox="0 0 160 160" role="img" aria-label="Arrived in Leh, ${esc(date)}"><g transform="rotate(-10 80 80)" fill="none" stroke="currentColor">
      <circle cx="80" cy="80" r="72" stroke-width="5"/><circle cx="80" cy="80" r="63" stroke-width="1.500"/>
      <path d="M36 76L58 48L70 62L86 40L104 60L112 52L126 76" stroke-width="3.500" stroke-linejoin="round" stroke-linecap="round"/>
      <g fill="currentColor" stroke="none" text-anchor="middle" font-weight="800"><text x="80" y="104" font-size="28" letter-spacing="3">LEH</text><text x="80" y="122" font-size="12">${esc(date)}</text><text x="80" y="34" font-size="9.500" letter-spacing="1">ARRIVED</text></g></g></svg>`;

  // The road's height from start to finish, filled in as far as `km`.
  const PW = 340, PH = 58, px = (km) => 8 + km / Trip.KM * (PW - 16), py = (alt) => 48 - (alt - 1800) / 3600 * 38;
  function profile(st, km = st.km) {
    const d = Trip.SHAPE.map(([k, a]) => `${n1(px(k))} ${n1(py(a))}`).join('L'), id = `rp${++ids}`;
    return `<svg class="road-profile" viewBox="0 0 ${PW} ${PH}" aria-hidden="true">
      <defs><clipPath id="${id}"><rect class="rp-clip" width="${n1(px(km))}" height="${PH}"/></clipPath></defs>
      <path class="rp-all" d="M${n1(px(0))} 54L${d}L${n1(px(Trip.KM))} 54Z"/><path class="rp-done" clip-path="url(#${id})" d="M${n1(px(0))} 54L${d}L${n1(px(Trip.KM))} 54Z"/>
      ${Trip.STOPS.map(s => `<circle class="rp-stop ${s.km <= st.km && st.total ? 'got' : ''}" cx="${n1(px(s.km))}" cy="${n1(py(s.alt))}" r="3.200"/>`).join('')}
      <circle class="rp-me" cx="${n1(px(km))}" cy="${n1(py(Trip.altAt(km)))}" r="6.500"/></svg>`;
  }
  function moveProfile(el, km) {
    el.querySelector('.rp-clip').setAttribute('width', n1(px(km)));
    const me = el.querySelector('.rp-me');
    me.setAttribute('cx', n1(px(km))); me.setAttribute('cy', n1(py(Trip.altAt(km))));
  }
  // Where a finger on the profile (0 to 1 across) is, in kilometres.
  const kmAt = (t) => (t * PW - 8) / (PW - 16) * Trip.KM;

  return { svg, drive, postcard, image, find, stamp, profile, moveProfile, kmAt, PLACES, FIND };
})();
