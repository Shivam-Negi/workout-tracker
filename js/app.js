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

  function fmtDate(iso) {
    const d = new Date(iso + 'T00:00:00');
    return d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  }
  // Total volume = sum of reps*weight across all sets. A simple effort proxy.
  function workoutVolume(w) {
    return w.exercises.reduce((tot, ex) =>
      tot + ex.sets.reduce((s, set) => s + (set.reps || 0) * (set.weight || 0), 0), 0);
  }
  function workoutSummary(w) {
    const exCount = w.exercises.length;
    const setCount = w.exercises.reduce((n, ex) => n + ex.sets.length, 0);
    return `${exCount} exercise${exCount !== 1 ? 's' : ''} · ${setCount} set${setCount !== 1 ? 's' : ''} · ${workoutVolume(w).toLocaleString()} vol`;
  }

  // ==================================================================
  //  VIEW: TODAY  (log workouts)
  // ==================================================================
  function todayView() {
    const active = Store.getActiveWorkout();
    if (!active) {
      return `
        <div class="card center">
          <p class="muted">No workout in progress.</p>
          <button class="btn primary block" data-action="start-workout">Start a workout</button>
        </div>`;
    }

    const exercisesHtml = active.exercises.length
      ? active.exercises.map((ex, exIndex) => `
        <div class="exercise-block">
          <div class="row spread">
            <strong>${esc(ex.name)}</strong>
            <button class="icon" data-action="remove-exercise" data-ex="${exIndex}" aria-label="Remove exercise">✕</button>
          </div>
          <div class="stack" style="margin-top:10px">
            ${ex.sets.map((set, si) => `
              <div class="set-row">
                <span class="setno">${si + 1}</span>
                <input type="number" inputmode="numeric" placeholder="reps"
                       value="${set.reps ?? ''}" data-action="set-input" data-ex="${exIndex}" data-si="${si}" data-field="reps" />
                <input type="number" inputmode="decimal" placeholder="weight"
                       value="${set.weight ?? ''}" data-action="set-input" data-ex="${exIndex}" data-si="${si}" data-field="weight" />
                <button class="icon" data-action="remove-set" data-ex="${exIndex}" data-si="${si}" aria-label="Remove set">✕</button>
              </div>`).join('')}
          </div>
          <button class="btn ghost block" style="margin-top:10px" data-action="add-set" data-ex="${exIndex}">+ Add set</button>
        </div>`).join('')
      : `<p class="muted">Add an exercise below to begin.</p>`;

    const chips = Store.getExercises().map(name =>
      `<button class="chip" data-action="add-exercise" data-name="${esc(name)}">${esc(name)}</button>`).join('');

    return `
      <div class="card">
        <div class="row spread">
          <div>
            <div style="font-weight:700">${fmtDate(active.date)}</div>
            <div class="muted" style="font-size:13px">${workoutSummary(active)}</div>
          </div>
          <button class="btn primary" data-action="finish-workout">Finish</button>
        </div>
        ${exercisesHtml}
      </div>

      <div class="card">
        <h2>Add exercise</h2>
        <div class="chips">${chips}</div>
        <hr class="sep" />
        <div class="row">
          <input id="new-ex-name" placeholder="Or type a new exercise…" />
          <button class="btn" data-action="add-new-exercise">Add</button>
        </div>
      </div>

      <button class="btn danger ghost block" data-action="discard-workout">Discard workout</button>`;
  }

  // ==================================================================
  //  VIEW: HISTORY
  // ==================================================================
  function historyView(expandedId) {
    const done = Store.getWorkouts().filter(w => w.done).sort((a, b) => b.createdAt - a.createdAt);
    if (!done.length) {
      return `<div class="empty"><div class="big">📅</div><p>No finished workouts yet.<br/>Log one in the Today tab.</p></div>`;
    }
    return done.map(w => {
      const open = w.id === expandedId;
      const detail = open ? `
        <div style="margin-top:12px">
          ${w.exercises.map(ex => `
            <div class="exercise-block">
              <strong>${esc(ex.name)}</strong>
              <div class="muted" style="font-size:13px; margin-top:4px">
                ${ex.sets.map((s, i) => `${i + 1}: ${s.reps || 0}×${s.weight || 0}`).join(' &nbsp; ') || 'no sets'}
              </div>
            </div>`).join('')}
          <button class="btn danger ghost block" style="margin-top:12px" data-action="delete-workout" data-id="${w.id}">Delete this workout</button>
        </div>` : '';
      return `
        <div class="card history-item" data-action="toggle-history" data-id="${w.id}">
          <div class="date">${fmtDate(w.date)}</div>
          <div class="summary">${workoutSummary(w)}</div>
          ${detail}
        </div>`;
    }).join('');
  }

  // ==================================================================
  //  VIEW: PROGRESS  (best weight + total volume per exercise)
  // ==================================================================
  function progressView() {
    const done = Store.getWorkouts().filter(w => w.done);
    if (!done.length) {
      return `<div class="empty"><div class="big">📈</div><p>Finish some workouts to see progress.</p></div>`;
    }

    // Aggregate stats per exercise name across all finished workouts.
    const stats = {}; // name -> { best, totalVolume, sessions:Set }
    for (const w of done) {
      for (const ex of w.exercises) {
        const s = stats[ex.name] || (stats[ex.name] = { best: 0, volume: 0, sessions: new Set() });
        s.sessions.add(w.id);
        for (const set of ex.sets) {
          s.best = Math.max(s.best, set.weight || 0);
          s.volume += (set.reps || 0) * (set.weight || 0);
        }
      }
    }
    const rows = Object.entries(stats).sort((a, b) => b[1].volume - a[1].volume);
    const maxVol = Math.max(...rows.map(([, s]) => s.volume), 1);

    return `<div class="card"><h2>By exercise</h2>${rows.map(([name, s]) => `
      <div style="margin-bottom:16px">
        <div class="row spread"><strong>${esc(name)}</strong><span class="muted">best ${s.best}</span></div>
        <div class="muted" style="font-size:12px; margin:4px 0 6px">
          ${s.sessions.size} session${s.sessions.size !== 1 ? 's' : ''} · ${s.volume.toLocaleString()} total volume
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${(s.volume / maxVol) * 100}%"></div></div>
      </div>`).join('')}</div>`;
  }

  // ==================================================================
  //  VIEW: SETTINGS  (templates + export/import + reset)
  // ==================================================================
  function settingsView() {
    const chips = Store.getExercises().map(name => `
      <button class="chip" data-action="delete-template" data-name="${esc(name)}">${esc(name)} ✕</button>`).join('');
    return `
      <div class="card">
        <h2>Exercise templates</h2>
        <p class="muted" style="font-size:13px; margin-top:0">Tap a chip to remove it. These show as quick-add buttons in Today.</p>
        <div class="chips">${chips}</div>
        <hr class="sep" />
        <div class="row">
          <input id="new-template" placeholder="New exercise name…" />
          <button class="btn" data-action="add-template">Add</button>
        </div>
      </div>

      <div class="card">
        <h2>Backup</h2>
        <p class="muted" style="font-size:13px; margin-top:0">Your data lives only on this device. Export regularly!</p>
        <div class="stack">
          <button class="btn block" data-action="export">⬇︎ Export data (.json)</button>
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
  const TITLES = { today: 'Today', history: 'History', progress: 'Progress', settings: 'Settings' };
  let historyExpanded = null;

  function render() {
    let html;
    switch (currentView) {
      case 'history': html = historyView(historyExpanded); break;
      case 'progress': html = progressView(); break;
      case 'settings': html = settingsView(); break;
      default: html = todayView();
    }
    app.innerHTML = html;
    title.textContent = TITLES[currentView];
    tabs.forEach(t => t.classList.toggle('active', t.dataset.view === currentView));
    window.scrollTo(0, 0);
  }

  function go(view) { currentView = view; render(); }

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
    const active = Store.getActiveWorkout();

    switch (action) {
      // ---- Today ----
      case 'start-workout': Store.startWorkout(); render(); break;

      case 'add-exercise': {
        active.exercises.push({ name: el.dataset.name, sets: [{ reps: '', weight: '' }] });
        Store.upsertWorkout(active); render(); break;
      }
      case 'add-new-exercise': {
        const input = document.getElementById('new-ex-name');
        const name = input.value.trim();
        if (!name) return;
        Store.addExercise(name); // remember it as a template too
        active.exercises.push({ name, sets: [{ reps: '', weight: '' }] });
        Store.upsertWorkout(active); render(); break;
      }
      case 'remove-exercise':
        active.exercises.splice(+el.dataset.ex, 1);
        Store.upsertWorkout(active); render(); break;

      case 'add-set': {
        const ex = active.exercises[+el.dataset.ex];
        const last = ex.sets[ex.sets.length - 1];
        // Pre-fill the new set with the previous set's values (common in lifting).
        ex.sets.push(last ? { reps: last.reps, weight: last.weight } : { reps: '', weight: '' });
        Store.upsertWorkout(active); render(); break;
      }
      case 'remove-set': {
        active.exercises[+el.dataset.ex].sets.splice(+el.dataset.si, 1);
        Store.upsertWorkout(active); render(); break;
      }
      case 'finish-workout': {
        // Drop empty sets, then mark done.
        active.exercises.forEach(ex => ex.sets = ex.sets.filter(s => s.reps || s.weight));
        active.exercises = active.exercises.filter(ex => ex.sets.length);
        if (!active.exercises.length) { alert('Log at least one set before finishing.'); return; }
        active.done = true;
        Store.upsertWorkout(active);
        go('history'); break;
      }
      case 'discard-workout':
        if (confirm('Discard this workout?')) { Store.deleteWorkout(active.id); render(); }
        break;

      // ---- History ----
      case 'toggle-history': {
        const id = el.dataset.id;
        historyExpanded = historyExpanded === id ? null : id;
        render(); break;
      }
      case 'delete-workout':
        e.stopPropagation();
        if (confirm('Delete this workout permanently?')) { Store.deleteWorkout(el.dataset.id); historyExpanded = null; render(); }
        break;

      // ---- Settings ----
      case 'add-template': {
        const input = document.getElementById('new-template');
        Store.addExercise(input.value); render(); break;
      }
      case 'delete-template':
        Store.removeExercise(el.dataset.name); render(); break;
      case 'export': exportData(); break;
      case 'import': importData(); break;
      case 'reset':
        if (confirm('Erase ALL workouts and templates? This cannot be undone.')) {
          localStorage.clear(); render();
        }
        break;
    }
  });

  // Save set inputs as the user types (event delegation for inputs).
  app.addEventListener('input', (e) => {
    const el = e.target.closest('[data-action="set-input"]');
    if (!el) return;
    const active = Store.getActiveWorkout();
    if (!active) return;
    const set = active.exercises[+el.dataset.ex].sets[+el.dataset.si];
    const val = el.value === '' ? '' : Number(el.value);
    set[el.dataset.field] = val;
    Store.upsertWorkout(active); // note: we do NOT re-render, so the field keeps focus
  });

  // ---------- Export / Import wiring ----------
  function exportData() {
    const blob = new Blob([Store.exportAll()], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `workouts-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }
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
          alert('Import successful!');
          go('history');
        } catch (err) {
          alert('Import failed: ' + err.message);
        }
      };
      reader.readAsText(file);
    };
    input.click();
  }

  // ---------- Offline badge (uses the browser's online/offline events) ----------
  const offlineBadge = document.getElementById('offline-badge');
  function updateOnline() { offlineBadge.hidden = navigator.onLine; }
  window.addEventListener('online', updateOnline);
  window.addEventListener('offline', updateOnline);
  updateOnline();

  // ---------- boot ----------
  render();
})();
