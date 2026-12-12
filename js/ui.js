/* ==================================================================
   ui.js — reusable mobile UI pieces (no framework):

   UI.sheet()   slide-up bottom sheet (drag the handle down to close)
   UI.confirm() a yes/no question in a sheet → Promise<boolean>
   UI.alert()   a message with one OK button → Promise
   UI.toast()   a short message above the tab bar, optionally with an
                action button (used for "Deleted · Undo")

   Callers pass HTML strings, so they must escape user text themselves.
================================================================== */
const UI = (() => {
  // ---------------- Bottom sheet ----------------
  function sheet({ title = '', html = '', className = '', onMount, onClose } = {}) {
    const root = document.createElement('div');
    root.className = 'sheet-root';
    root.innerHTML = `
      <div class="sheet-backdrop"></div>
      <div class="sheet ${className}" role="dialog" aria-modal="true">
        <div class="sheet-grab">
          <div class="sheet-handle"></div>
          ${title ? `<h2 class="sheet-title">${title}</h2>` : ''}
        </div>
        <div class="sheet-body">${html}</div>
      </div>`;
    document.body.appendChild(root);
    document.body.classList.add('sheet-open');
    const panel = root.querySelector('.sheet');
    // Next frame so the CSS transition runs from the off-screen position.
    requestAnimationFrame(() => requestAnimationFrame(() => root.classList.add('open')));

    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      panel.style.transform = '';
      root.classList.remove('open');
      document.removeEventListener('keydown', onKey);
      // A timer instead of transitionend: transitions are off under reduced motion.
      setTimeout(() => {
        root.remove();
        if (!document.querySelector('.sheet-root')) document.body.classList.remove('sheet-open');
        if (onClose) onClose();
      }, 300);
    }
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    root.querySelector('.sheet-backdrop').addEventListener('click', close);

    // Drag the grab area down to dismiss; a short drag snaps back.
    const grab = root.querySelector('.sheet-grab');
    let startY = null, dy = 0;
    grab.addEventListener('pointerdown', (e) => {
      startY = e.clientY; dy = 0;
      grab.setPointerCapture(e.pointerId);
      panel.style.transition = 'none';
    });
    grab.addEventListener('pointermove', (e) => {
      if (startY == null) return;
      dy = Math.max(0, e.clientY - startY);
      panel.style.transform = `translateY(${dy}px)`;
    });
    const end = () => {
      if (startY == null) return;
      startY = null;
      panel.style.transition = '';
      if (dy > 90) close(); else panel.style.transform = '';
    };
    grab.addEventListener('pointerup', end);
    grab.addEventListener('pointercancel', end);

    const api = { el: panel, close };
    if (onMount) onMount(panel, api);
    return api;
  }

  // ---------------- Confirm / alert ----------------
  function confirm({ title = 'Are you sure?', message = '', confirmLabel = 'Confirm', cancelLabel = 'Cancel', danger = false } = {}) {
    return new Promise(resolve => {
      let result = false;
      sheet({
        title,
        html: `${message ? `<p class="sheet-msg">${message}</p>` : ''}
          <div class="sheet-actions">
            <button class="btn ghost" data-r="0">${cancelLabel}</button>
            <button class="btn ${danger ? 'danger-solid' : 'primary'}" data-r="1">${confirmLabel}</button>
          </div>`,
        onMount(el, api) {
          el.addEventListener('click', (e) => {
            const b = e.target.closest('[data-r]');
            if (!b) return;
            result = b.dataset.r === '1';
            api.close();
          });
        },
        onClose() { resolve(result); },
      });
    });
  }

  function alert({ title = '', message = '', okLabel = 'OK' } = {}) {
    return new Promise(resolve => {
      sheet({
        title,
        html: `<p class="sheet-msg">${message}</p>
          <button class="btn primary block" data-ok>${okLabel}</button>`,
        onMount(el, api) { el.querySelector('[data-ok]').addEventListener('click', api.close); },
        onClose: resolve,
      });
    });
  }

  // ---------------- Toast ----------------
  let current = null;
  function toast(message, { action, onAction, duration = 4500 } = {}) {
    if (current) current.dismiss();
    const el = document.createElement('div');
    el.className = 'toast';
    el.setAttribute('role', 'status');
    el.innerHTML = `<span class="toast-msg">${message}</span>${action ? `<button class="toast-btn">${action}</button>` : ''}`;
    document.body.appendChild(el);
    requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('show')));

    let gone = false;
    const handle = {
      dismiss() {
        if (gone) return;
        gone = true;
        clearTimeout(timer);
        el.classList.remove('show');
        setTimeout(() => el.remove(), 250);
        if (current === handle) current = null;
      },
    };
    const timer = setTimeout(handle.dismiss, duration);
    if (action) {
      el.querySelector('.toast-btn').addEventListener('click', () => {
        handle.dismiss();
        if (onAction) onAction();
      });
    }
    current = handle;
    return handle;
  }

  return { sheet, confirm, alert, toast };
})();
