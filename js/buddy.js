/* ==================================================================
   buddy.js — "Rep", a little chibi workout buddy.

   An original character drawn as inline SVG from separate parts (head,
   hair, headband, eyes, mouth, arms, legs) so each part can animate:
   blinking, talking, walking, cheering, dancing, sleeping.

   The buddy knows nothing about workouts. app.js decides what to say:
     Buddy.init({ greet, tapLine, chatter, quiet })
       greet()    → line when the app opens / you come back
       tapLine()  → line when you tap the buddy
       chatter()  → occasional idle line (or null to stay quiet)
     Buddy.say(text)                 speech bubble
     Buddy.react('cheer'|'pr'|'dance', line?)
     Buddy.configure({ enabled, quiet, tips })
     Buddy.viewChanged()             app switched screens: hop home, maybe a tip
   Feature tips: opts.tips() returns [{ id, el, text }] for the screen on
   show; Rep leaps onto the first element that fits, points at it, explains
   it, then hops back down. opts.tipShown(id) is called after each one.
     Buddy.figure({ anim })          static SVG markup for other screens
================================================================== */
const Buddy = (() => {
  // ---------------- the drawing ----------------
  // viewBox 0 0 100 120. Colours come from CSS (accent follows the theme).
  const SVG_PARTS = `
    <ellipse class="b-shadow" cx="50" cy="114" rx="19" ry="3.5"/>
    <g class="b-all">
    <g class="b-legs">
      <rect class="b-leg l" x="40" y="97" width="8.5" height="14" rx="4.2"/>
      <rect class="b-leg r" x="51.5" y="97" width="8.5" height="14" rx="4.2"/>
    </g>
    <g class="b-arm l"><rect x="27" y="73" width="9" height="22" rx="4.5"/></g>
    <g class="b-arm r">
      <rect x="64" y="73" width="9" height="22" rx="4.5"/>
      <g class="b-dumbbell">
        <rect x="61" y="93.5" width="15" height="3" rx="1.5"/>
        <rect x="59" y="90" width="4" height="10" rx="1.6"/>
        <rect x="74" y="90" width="4" height="10" rx="1.6"/>
      </g>
    </g>
    <rect class="b-body" x="33" y="70" width="34" height="33" rx="15"/>
    <ellipse class="b-belly" cx="50" cy="89" rx="9" ry="7"/>
    <circle class="b-head" cx="50" cy="44" r="29"/>
    <path class="b-hair" d="M21 43 Q19 13 50 12 Q81 13 79 43 Q72 31 50 29 Q28 31 21 43 Z"/>
    <g class="b-tails">
      <path d="M77 31 L91 27 L88 34 Z"/>
      <path d="M77 34 L89 39 L83 41 Z"/>
    </g>
    <path class="b-band" d="M21.5 31 Q50 16 78.5 31 L78.8 37.5 Q50 23 21.2 37.5 Z"/>
    <path class="b-hair" d="M22 37 L28 47 L32 36 L38 45 L43 34.5 L48.5 44 L53 34.5 L59 45 L64 35.5 L69 46 L77 37 Q50 24 22 37 Z"/>
    <g class="b-eyes">
      <ellipse cx="40" cy="54" rx="4" ry="5.2"/><ellipse cx="60" cy="54" rx="4" ry="5.2"/>
      <circle class="b-shine" cx="41.6" cy="52" r="1.6"/><circle class="b-shine" cx="61.6" cy="52" r="1.6"/>
    </g>
    <g class="b-eyes-happy"><path d="M35.5 55 Q40 48.5 44.5 55"/><path d="M55.5 55 Q60 48.5 64.5 55"/></g>
    <g class="b-eyes-closed"><path d="M35.5 53.5 Q40 57 44.5 53.5"/><path d="M55.5 53.5 Q60 57 64.5 53.5"/></g>
    <ellipse class="b-blush" cx="32.5" cy="61" rx="4.2" ry="2.5"/>
    <ellipse class="b-blush" cx="67.5" cy="61" rx="4.2" ry="2.5"/>
    <path class="b-mouth-smile" d="M45.5 62 Q50 66.5 54.5 62"/>
    <ellipse class="b-mouth-open" cx="50" cy="63.5" rx="3.6" ry="3.2"/>
    <g class="b-zzz"><text x="74" y="22">z</text><text x="81" y="13">z</text><text x="87" y="5">Z</text></g>
    <g class="b-sparks">
      <path d="M14 30 l2 5 l5 2 l-5 2 l-2 5 l-2 -5 l-5 -2 l5 -2 Z"/>
      <path d="M86 52 l1.5 4 l4 1.5 l-4 1.5 l-1.5 4 l-1.5 -4 l-4 -1.5 l4 -1.5 Z"/>
      <path d="M20 78 l1.2 3 l3 1.2 l-3 1.2 l-1.2 3 l-1.2 -3 l-3 -1.2 l3 -1.2 Z"/>
    </g>
    </g>`;

  const svgMarkup = (cls = '') =>
    `<svg class="buddy-svg ${cls}" viewBox="0 0 100 120" aria-hidden="true">${SVG_PARTS}</svg>`;

  // Static figure for other screens (e.g. the finish recap), animated by CSS.
  function figure({ anim = 'dance', mood = 'happy' } = {}) {
    return `<div class="buddy-figure anim-${anim}" data-mood="${mood}">${svgMarkup()}</div>`;
  }

  // ---------------- state ----------------
  const W = 64;                       // rendered width of the buddy, px
  let el, bubble, bodyEl;
  let opts = { greet: () => null, tapLine: () => null, chatter: () => null, quiet: false, enabled: true,
               tips: () => [], tipShown: () => {}, tipsOn: true };
  let x = 0, y = 0, facing = -1;      // y: px above the home row (≤ 0); facing: -1 = left, 1 = right
  let perch = null;                   // { target } while standing on a feature
  let lastTipAt = 0;
  let started = false, hiddenForSession = false;
  let talking = false, sleeping = false, walking = false, dragging = false;
  let timers = {};
  let lastPoke = Date.now(), awayAt = null;

  const rand = (a, b) => a + Math.random() * (b - a);
  const reduced = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const maxX = () => Math.max(8, window.innerWidth - W - 8);

  function clearTimer(name) { clearTimeout(timers[name]); timers[name] = null; }
  function later(name, ms, fn) { clearTimer(name); timers[name] = setTimeout(fn, ms); }

  function setMood(mood) { el.dataset.mood = mood; }
  function setX(nx, seconds = 0) {
    x = Math.max(8, Math.min(maxX(), nx));
    el.style.transition = seconds ? `transform ${seconds}s linear` : 'none';
    el.style.transform = `translate(${x}px, ${y}px)`;
  }
  function face(dir) { facing = dir; bodyEl.classList.toggle('flip', dir > 0); }

  // One-shot animation class on the body (hop, cheer, dance, pr).
  function play(cls, ms) {
    bodyEl.classList.remove('hop', 'cheer', 'dance', 'pr');
    void bodyEl.offsetWidth;
    bodyEl.classList.add(cls);
    later('anim', ms, () => { bodyEl.classList.remove(cls); if (!sleeping) setMood('idle'); });
  }

  // ---------------- speech bubble ----------------
  function say(text, { force = false } = {}) {
    if (!text || !started || hiddenForSession) return;
    if (opts.quiet && !force) return;
    if (sleeping) wake(false);
    talking = true;
    bubble.textContent = text;
    bubble.hidden = false;
    // Keep the bubble on screen: centre it over the buddy, then clamp.
    const bw = bubble.offsetWidth;
    let left = W / 2 - bw / 2;
    left = Math.max(8 - x, Math.min(window.innerWidth - 8 - x - bw, left));
    bubble.style.left = `${left}px`;
    bubble.style.setProperty('--tail', `${W / 2 - left}px`);
    bubble.classList.remove('show'); void bubble.offsetWidth; bubble.classList.add('show');
    el.classList.add('talking');
    const talkMs = Math.min(2600, 400 + text.length * 45);
    later('talk', talkMs, () => el.classList.remove('talking'));
    later('bubble', Math.max(2600, Math.min(6500, 1600 + text.length * 65)), () => {
      bubble.classList.remove('show');
      later('bubbleHide', 200, () => { bubble.hidden = true; talking = false; });
    });
  }

  // ---------------- behaviour loops ----------------
  function blinkLoop() {
    later('blink', rand(2500, 6000), () => {
      if (!sleeping) { el.classList.add('blink'); setTimeout(() => el.classList.remove('blink'), 150); }
      blinkLoop();
    });
  }

  function walkTo(nx) {
    nx = Math.max(8, Math.min(maxX(), nx));
    const dist = Math.abs(nx - x);
    if (dist < 12) return;
    const secs = Math.max(0.6, dist / 42);
    face(nx > x ? 1 : -1);
    walking = true;
    el.classList.add('walking');
    setX(nx, secs);
    later('walk', secs * 1000, () => { walking = false; el.classList.remove('walking'); });
  }

  function wanderLoop() {
    later('wander', rand(8000, 16000), () => {
      if (!talking && !sleeping && !dragging && !perch && !leaping) walkTo(rand(8, maxX()));
      wanderLoop();
    });
  }

  function chatterLoop() {
    later('chatter', rand(70000, 130000), () => {
      if (!talking && !sleeping && !dragging && !perch && !leaping) say(opts.chatter());
      chatterLoop();
    });
  }

  function sleepCheck() {
    later('sleep', 5000, () => {
      if (!sleeping && !talking && !dragging && !perch && !leaping && Date.now() - lastPoke > 45000) {
        sleeping = true;
        setMood('sleep');
        el.classList.add('sleeping');
      }
      sleepCheck();
    });
  }
  function wake(withLine = true) {
    if (!sleeping) return;
    sleeping = false;
    el.classList.remove('sleeping');
    setMood('surprised');
    play('hop', 500);
    if (withLine) setTimeout(() => say(pick(WAKE_LINES)), 350);
  }
  const WAKE_LINES = ['Huh? I’m up! I’m up! 😳', 'Zzz… oh! Hi!', 'Wasn’t sleeping. Just resting my eyes.'];
  const pick = (list) => list[Math.floor(Math.random() * list.length)];

  // Any interaction with the app counts as "you're here".
  function poke(e) {
    lastPoke = Date.now();
    if (sleeping) wake();
    // Perched on a feature and you scroll or tap elsewhere: hop back down.
    if (!perch) return;
    if (e && e.type === 'scroll') { if (Math.abs(window.scrollY - perch.scrollY) > 40) goHome(); return; }
    if (!(e && e.target && e.target.closest && e.target.closest('.buddy'))) goHome();
  }

  // ---------------- touch: tap, drag, drag-down to hide ----------------
  function bindPointer() {
    let start = null;
    el.addEventListener('pointerdown', (e) => {
      if (e.target.closest('.buddy-bubble')) return;
      start = { px: e.clientX, py: e.clientY, x0: x, moved: false };
      el.setPointerCapture(e.pointerId);
    });
    el.addEventListener('pointermove', (e) => {
      if (!start) return;
      const dx = e.clientX - start.px, dy = e.clientY - start.py;
      if (!start.moved && Math.hypot(dx, dy) < 8) return;
      start.moved = true;
      if (perch || y) { endPerch(); y = 0; }
      dragging = true;
      el.classList.add('dragging');
      clearTimer('walk'); walking = false; el.classList.remove('walking');
      setX(start.x0 + dx);
      el.style.setProperty('--drop', `${Math.max(0, dy)}px`);
    });
    const end = (e) => {
      if (!start) return;
      const dy = e.clientY - start.py;
      const wasTap = !start.moved;
      start = null;
      dragging = false;
      el.classList.remove('dragging');
      el.style.setProperty('--drop', '0px');
      if (wasTap) {
        poke();
        setMood('happy');
        play('hop', 550);
        say(opts.tapLine(), { force: true });
      } else if (dy > 70) {
        hideForSession();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  function hideForSession() {
    hiddenForSession = true;
    el.classList.add('gone');
    if (typeof UI !== 'undefined') {
      UI.toast('Rep is taking a break', {
        action: 'Undo',
        onAction: () => { hiddenForSession = false; el.classList.remove('gone'); say('I’m back! 👋', { force: true }); },
      });
    }
  }

  // ---------------- lifecycle ----------------
  // enter: walk in from the right edge (first open); greet: say hello.
  function start({ enter = true, greet = true } = {}) {
    if (started || reduced() || !opts.enabled) return;
    started = true;
    y = 0;
    el.hidden = false;
    lastPoke = Date.now();
    if (enter) {
      setX(window.innerWidth + 10);
      face(-1);
      requestAnimationFrame(() => requestAnimationFrame(() => walkTo(window.innerWidth - W - 28)));
    }
    if (greet) later('greet', enter ? 1500 : 500, () => say(opts.greet()));
    blinkLoop(); wanderLoop(); chatterLoop(); sleepCheck(); tipLoop(enter ? 9000 : null);
  }
  function stop() {
    started = false;
    endPerch(); leaping = false;
    if (el) { el.getAnimations().forEach(a => a.cancel()); y = 0; el.style.transform = `translate(${x}px, 0px)`; }
    Object.keys(timers).forEach(clearTimer);
    if (el) { el.hidden = true; bubble.hidden = true; el.classList.remove('talking', 'walking', 'sleeping'); }
    talking = sleeping = walking = false;
  }

  function init(o) {
    Object.assign(opts, o);
    el = document.createElement('div');
    el.className = 'buddy';
    el.hidden = true;
    el.dataset.mood = 'idle';
    el.innerHTML = `<div class="buddy-bubble" hidden></div><div class="buddy-body">${svgMarkup()}</div>`;
    document.body.appendChild(el);
    bubble = el.querySelector('.buddy-bubble');
    bodyEl = el.querySelector('.buddy-body');
    bindPointer();

    ['pointerdown', 'keydown', 'scroll'].forEach(t => window.addEventListener(t, poke, { passive: true, capture: true }));
    // Get out of the way while typing (the keyboard pushes fixed elements up).
    document.addEventListener('focusin', (e) => { if (e.target.matches('input, textarea, select')) el.classList.add('typing'); });
    document.addEventListener('focusout', () => el.classList.remove('typing'));
    // Phones fire resize when the address bar slides; only a width change
    // (rotation) moves Rep.
    let lastW = window.innerWidth;
    window.addEventListener('resize', () => {
      if (!started || window.innerWidth === lastW) return;
      lastW = window.innerWidth;
      if (perch) goHome(); else setX(x);
    });
    // Pause everything in the background; say hi again after a long break.
    document.addEventListener('visibilitychange', () => {
      if (!opts.enabled) return;
      if (document.hidden) { awayAt = Date.now(); stop(); }
      else if (!hiddenForSession) {
        // Quick app switch: carry on quietly. Away 10+ minutes: say hi again.
        start({ enter: false, greet: !!awayAt && Date.now() - awayAt > 10 * 60000 });
      }
    });
    start();
  }

  function configure(o) {
    const wasEnabled = opts.enabled;
    Object.assign(opts, o);
    if (wasEnabled && !opts.enabled) stop();
    if (!wasEnabled && opts.enabled) { hiddenForSession = false; el.classList.remove('gone'); start(); }
  }

  function react(type, line) {
    if (!started || hiddenForSession) return;
    poke();
    if (type === 'cheer') { setMood('happy'); play('cheer', 750); }
    if (type === 'dance') { setMood('happy'); play('dance', 2400); }
    if (type === 'pr') { setMood('happy'); play('pr', 1600); }
    if (line) say(line);
  }

  // ---------------- feature tips ----------------
  let leaping = false;
  const FEET = 72;                    // px from the buddy's top to its feet
  const homeTop = () => window.innerHeight - parseFloat(getComputedStyle(el).bottom) - bodyEl.offsetHeight;

  // Arc from where Rep is to (nx, ny) — a real jump, not a slide.
  function leapTo(nx, ny, done) {
    const x0 = x, y0 = y;
    nx = Math.max(8, Math.min(maxX(), nx));
    clearTimer('walk'); walking = false; el.classList.remove('walking');
    if (Math.abs(nx - x0) > 4) face(nx > x0 ? 1 : -1);
    const dist = Math.hypot(nx - x0, ny - y0);
    const lift = Math.min(90, 30 + dist * 0.25);
    const peakY = Math.min(y0, ny) - lift;
    const ms = Math.max(450, Math.min(850, 350 + dist * 1.1));
    leaping = true;
    el.classList.add('leaping');
    el.style.transition = 'none';
    const anim = el.animate([
      { transform: `translate(${x0}px, ${y0}px)`, easing: 'cubic-bezier(.2,.6,.4,1)' },
      { transform: `translate(${(x0 + nx) / 2}px, ${peakY}px)`, easing: 'cubic-bezier(.6,0,.8,.4)' },
      { transform: `translate(${nx}px, ${ny}px)` },
    ], { duration: ms });
    x = nx; y = ny;
    el.style.transform = `translate(${x}px, ${y}px)`;
    anim.onfinish = () => {
      leaping = false;
      el.classList.remove('leaping');
      play('hop', 300); // little landing squash
      done && done();
    };
  }

  // Is there room to stand on this element, with the bubble above Rep?
  function perchSpot(target) {
    if (!target || !target.isConnected) return null;
    const r = target.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    const header = document.querySelector('.app-header');
    const topLimit = (header ? header.getBoundingClientRect().bottom : 0) + 8;
    const standTop = r.top - FEET;
    if (standTop - 74 < topLimit) return null;           // no room for Rep + bubble
    if (r.top > window.innerHeight - 20) return null;    // below the screen
    const nx = r.left + r.width / 2 - W / 2 + (r.width > 160 ? r.width * 0.22 : 0);
    return { nx, ny: standTop - homeTop() };
  }

  function tryTip() {
    if (!started || hiddenForSession || opts.quiet || !opts.tipsOn) return false;
    if (talking || sleeping || dragging || perch || leaping) return false;
    if (document.body.classList.contains('sheet-open') || el.classList.contains('typing')) return false;
    let list = [];
    try { list = opts.tips() || []; } catch { list = []; }
    for (const t of list) {
      const spot = perchSpot(t.el);
      if (!spot) continue;
      lastTipAt = Date.now();
      perch = { target: t.el, scrollY: window.scrollY };
      leapTo(spot.nx, spot.ny, () => {
        if (!perch) return;
        t.el.classList.add('buddy-spot');
        el.classList.add('pointing');
        setMood('happy');
        say(t.text, { force: true });
        later('perch', Math.max(4200, Math.min(7500, 2200 + t.text.length * 70)), goHome);
      });
      opts.tipShown(t.id);
      return true;
    }
    return false;
  }

  function endPerch() {
    clearTimer('perch');
    if (perch && perch.target) perch.target.classList.remove('buddy-spot');
    perch = null;
    if (el) el.classList.remove('pointing');
  }
  function goHome() {
    if (!perch) return;
    endPerch();
    if (bubble && !bubble.hidden) { bubble.classList.remove('show'); later('bubbleHide', 200, () => { bubble.hidden = true; talking = false; }); }
    clearTimer('bubble'); clearTimer('talk'); el.classList.remove('talking');
    setMood('idle');
    leapTo(x + rand(-40, 40), 0);
  }

  // Every minute or two, if you're around but not busy, show a feature.
  function tipLoop(first) {
    later('tip', first ?? rand(60000, 120000), () => {
      const idleFor = Date.now() - lastPoke;
      if (idleFor > 3000 && idleFor < 40000) tryTip();
      tipLoop();
    });
  }

  function viewChanged() {
    if (!started) return;
    if (perch) { endPerch(); leapTo(x, 0); }
    // A fresh screen is a good moment for a tip, but not too often.
    if (Date.now() - lastTipAt > 30000) later('viewTip', 2600, () => { if (Date.now() - lastPoke > 1500) tryTip(); });
  }

  return { init, configure, say, react, figure, viewChanged, tip: tryTip, parts: SVG_PARTS };
})();
