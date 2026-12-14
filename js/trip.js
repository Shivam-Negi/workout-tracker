/* ==================================================================
   trip.js — Rep's road trip: the route and the maths.

   Every cardio kilometre moves Rep along a real road, Manali to Leh.
   Nothing about the trip is stored. It is worked out from the cardio
   sessions each time, so editing or deleting one just puts Rep in the
   right place, and a backup of the sessions is a backup of the trip.

   No DOM, no Store. js/road.js draws it, app.js puts it on the page.

   Distances follow the highway's usual table through the Atal Tunnel
   (430 km in all). Heights are in metres. Both are approximate.
================================================================== */
const Trip = (() => {
  const KM = 430, NAME = 'Road to Leh', FROM = 'Manali', TO = 'Leh';

  // `pass: true` is a mountain pass. `fact` is the back of the postcard.
  const STOPS = [
    { id: 'manali', km: 0, alt: 1950, name: 'Manali', fact: 'Pine forests, the Beas river, and the last easy breath for a while. The road starts here.' },
    { id: 'tunnel', km: 25, alt: 3060, name: 'Atal Tunnel', fact: 'Nine kilometres straight through the mountain. It opened in 2020 and skips the Rohtang Pass.' },
    { id: 'sissu', km: 41, alt: 3130, name: 'Sissu', fact: 'A village by the Chandra river, with a tall waterfall on the other bank.' },
    { id: 'keylong', km: 71, alt: 3080, name: 'Keylong', fact: 'The main town of Lahaul, and a good place to stock up.' },
    { id: 'jispa', km: 93, alt: 3200, name: 'Jispa', fact: 'Camps beside the Bhaga river. Most people driving to Leh spend their first night here.' },
    { id: 'zingzing', km: 124, alt: 4270, name: 'Zingzing Bar', fact: 'A few tea tents, then the first really big climb. Great name, though.' },
    { id: 'baralacha', km: 146, alt: 4850, name: 'Baralacha La', pass: true, fact: 'The first high pass. A bright blue lake called Suraj Tal sits just below the top.' },
    { id: 'sarchu', km: 179, alt: 4250, name: 'Sarchu', fact: 'Rows of tents on a windy plain, where Himachal Pradesh ends and Ladakh begins.' },
    { id: 'gata', km: 203, alt: 4190, name: 'Gata Loops', fact: 'Twenty-one hairpin bends, one above the other, climbing about 500 metres.' },
    { id: 'lachulung', km: 231, alt: 5065, name: 'Lachulung La', pass: true, fact: 'The first time the road goes above 5,000 metres. Rep is wearing every sock in the bag.' },
    { id: 'pang', km: 255, alt: 4650, name: 'Pang', fact: 'Round white tents, hot noodles, and a warm bed at 4,650 metres.' },
    { id: 'more', km: 282, alt: 4700, name: 'More Plains', fact: 'Flat for about 40 kilometres, as high as the passes. After all that climbing, Rep can’t believe it.' },
    { id: 'tanglang', km: 321, alt: 5328, name: 'Tanglang La', pass: true, fact: 'The top of the whole trip, at 5,328 metres. It’s downhill from here. Mostly.' },
    { id: 'rumtse', km: 351, alt: 4200, name: 'Rumtse', fact: 'The first village after the pass, with green barley fields between red hills.' },
    { id: 'upshi', km: 382, alt: 3400, name: 'Upshi', fact: 'The road meets the Indus river and follows it all the way to Leh.' },
    { id: 'thiksey', km: 411, alt: 3600, name: 'Thiksey', fact: 'A monastery twelve storeys tall, stacked up a hill like a little white town.' },
    { id: 'leh', km: 430, alt: 3500, name: 'Leh', fact: 'You made it! The old royal palace has watched over travellers arriving here for about 400 years.' },
  ];

  // Small things hidden between the stops.
  const FINDS = [
    { id: 'apples', km: 11, name: 'Crate of apples', note: 'Manali’s best. Rep took two.' },
    { id: 'chai', km: 19, name: 'Chai stall', note: 'One cup for the road, one for the hill.' },
    { id: 'truck', km: 56, name: 'Painted truck', note: 'The happiest truck in Lahaul.' },
    { id: 'wheel', km: 82, name: 'Prayer wheel', note: 'Turn it clockwise for luck.' },
    { id: 'noodles', km: 108, name: 'Roadside noodles', note: 'Nothing tastes better at this height.' },
    { id: 'snowman', km: 136, name: 'Lonely snowman', note: 'He has Rep’s headband now.' },
    { id: 'yak', km: 163, name: 'Sleepy yak', note: 'He was here first, and he knows it.' },
    { id: 'marmot', km: 191, name: 'Curious marmot', note: 'It whistled, then hid, then came back to look.' },
    { id: 'moto', km: 217, name: 'Muddy motorbike', note: 'Parked halfway up. Its rider was taking photos.' },
    { id: 'star', km: 244, name: 'Shooting star', note: 'Rep made a wish about leg day.' },
    { id: 'kiang', km: 269, name: 'Wild kiang', note: 'A Tibetan wild ass. It raced Rep and won.' },
    { id: 'goat', km: 301, name: 'Pashmina goat', note: 'Softer than it looks. Grumpier, too.' },
    { id: 'sign', km: 337, name: 'Funny road sign', note: 'The road builders here love a good rhyme.' },
    { id: 'chorten', km: 366, name: 'White chorten', note: 'Walk around it clockwise, like the locals do.' },
    { id: 'apricot', km: 396, name: 'Basket of apricots', note: 'Ladakh’s sweetest. Rep took three.' },
  ];

  // What the treadmill climb adds up to: distance × incline.
  const PEAKS = [
    { m: 73, icon: '🗼', name: 'the Qutub Minar' }, { m: 182, icon: '🗿', name: 'the Statue of Unity' }, { m: 330, icon: '🗼', name: 'the Eiffel Tower' },
    { m: 828, icon: '🏙️', name: 'the Burj Khalifa' }, { m: 1345, icon: '⛰️', name: 'Ben Nevis' }, { m: 2695, icon: '⛰️', name: 'Anamudi' },
    { m: 3776, icon: '🗻', name: 'Mount Fuji' }, { m: 5895, icon: '🏔️', name: 'Kilimanjaro' }, { m: 8849, icon: '🏔️', name: 'Mount Everest' },
    { m: 21900, icon: '🌋', name: 'Olympus Mons on Mars' }, { m: 100000, icon: '🚀', name: 'the edge of space' },
  ];

  // Extra points for the height of the road between stops.
  const SHAPE = [...STOPS.map(s => [s.km, s.alt]), [63, 2570], [99, 3360], [159, 4400], [222, 4739], [226, 4600], [302, 4720]].sort((a, b) => a[0] - b[0]);
  function altAt(km) {
    const i = SHAPE.findIndex(p => p[0] >= km);
    if (i <= 0) return i ? SHAPE[SHAPE.length - 1][1] : SHAPE[0][1];
    const [a, b] = [SHAPE[i - 1], SHAPE[i]];
    return Math.round(a[1] + (b[1] - a[1]) * (km - a[0]) / (b[0] - a[0]));
  }

  const r2 = (n) => Math.round(n * 100) / 100;
  // Metres climbed. Only the treadmill has an incline.
  const climb = (c) => c.machine === 'treadmill' && c.distance > 0 && c.level > 0 ? c.distance * 10 * c.level : 0;

  // Where the sessions have taken Rep. `without` leaves one session out,
  // to see what it added.
  function status(sessions, { without } = {}) {
    const list = sessions.filter(c => c.distance > 0 && c.id !== without)
      .sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : a.createdAt - b.createdAt);
    const stops = STOPS.map(s => ({ ...s, date: null })), finds = FINDS.map(f => ({ ...f, date: null }));
    const trip = { sessions: 0, up: 0, longest: 0, minutes: 0 };
    let total = 0, up = 0;
    for (const c of list) {
      up += climb(c);
      if (total < KM) { trip.sessions++; trip.up += climb(c); trip.minutes += c.minutes; trip.longest = Math.max(trip.longest, c.distance); }
      total = r2(total + c.distance);
      for (const x of [...stops, ...finds]) if (!x.date && total >= x.km) x.date = c.date;
    }
    const km = Math.min(total, KM), done = total >= KM;
    const peaksPassed = PEAKS.filter(p => Math.round(up) >= p.m).length;
    const peak = PEAKS[peaksPassed] || null, from = peaksPassed ? PEAKS[peaksPassed - 1].m : 0;
    const next = stops.find(s => !s.date) || null, find = finds.find(f => !f.date) || null;
    return {
      km, total, done, extra: r2(total - km), alt: altAt(km), stops, finds,
      got: stops.filter(s => s.date).length, found: finds.filter(f => f.date).length,
      last: stops.filter(s => s.date).pop() || null,
      next, left: next ? r2(next.km - km) : 0,
      // A hint when something hidden is close.
      near: find && find.km - km <= 6 ? r2(find.km - km) : null,
      started: list.length ? list[0].date : null, finished: done ? stops[stops.length - 1].date : null,
      trip: { ...trip, up: Math.round(trip.up) },
      up: Math.round(up), peaksPassed, peak, lastPeak: PEAKS[peaksPassed - 1] || null,
      peakPct: peak ? (up - from) / (peak.m - from) : 1,
    };
  }

  // What one session brought: the stretch of road, and everything on it.
  function gained(sessions, id) {
    const a = status(sessions, { without: id }), b = status(sessions);
    return {
      before: a, after: b, from: a.km, to: b.km,
      stops: b.stops.filter((s, i) => s.date && !a.stops[i].date && s.km > 0),
      finds: b.finds.filter((f, i) => f.date && !a.finds[i].date),
      peaks: PEAKS.slice(a.peaksPassed, b.peaksPassed), up: b.up - a.up,
      finished: b.done && !a.done,
    };
  }

  return { KM, NAME, FROM, TO, STOPS, FINDS, PEAKS, SHAPE, altAt, climb, status, gained };
})();
