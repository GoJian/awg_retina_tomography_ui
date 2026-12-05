// ============================================================================
//  rail-layout.js — lets the user arrange the left rail. Each section with a
//  header (`data-sec` + `.sec-head`) can be dragged by its header to a new
//  place among the others; the Anatomy and Layers lists get a grip on their
//  bottom edge that drags their height. Both are remembered in localStorage,
//  and both work from the keyboard (arrow keys on the focused grip). Sections
//  without a header (the cache button) stay where they are.
//
//  Why: with the reference eye loaded, the Anatomy list could take the whole
//  rail and squeeze the Layers list to nothing on a laptop-height window.
// ============================================================================

const DEFAULT_KEY = 'oculayer.rail-left.v1';
const DRAG_THRESHOLD = 4;     // px of pointer travel before a press becomes a drag
const KEY_STEP = 24;          // px per arrow key on a resize grip
const MIN_H = 80;             // smallest list height a grip allows
const MAX_H = 2000;

const INTERACTIVE = 'button, a, input, select, textarea, [role="menu"]';

function safeStore(storage) {
  return {
    read(key) {
      try { const v = storage?.getItem(key); return v ? JSON.parse(v) : null; } catch { return null; }
    },
    write(key, value) {
      try { storage?.setItem(key, JSON.stringify(value)); } catch { /* private mode / quota: layout just isn't kept */ }
    },
    clear(key) { try { storage?.removeItem(key); } catch { /* ignore */ } },
  };
}

/**
 * @param {HTMLElement} rail the rail element whose direct children are sections.
 * @param {object} [opts]
 * @param {Storage|null} [opts.storage] where the layout is kept (default localStorage).
 * @param {string} [opts.key] storage key.
 * @param {Document} [opts.doc] document, for creating the grips.
 * @param {Object<string,string>} [opts.resizable] section id → selector of the list whose height a grip controls.
 */
export function createRailLayout(rail, {
  storage = globalThis.localStorage ?? null,
  key = DEFAULT_KEY,
  doc = globalThis.document,
  resizable = { anatomy: '#anatomy-tree', layers: '#layer-tree' },
} = {}) {
  const store = safeStore(storage);
  const kids = () => [...rail.children];
  const movable = () => kids().filter((el) => el.dataset?.sec && el.querySelector('.sec-head'));
  const byId = (id) => kids().find((el) => el.dataset?.sec === id) || null;
  const defaultOrder = movable().map((el) => el.dataset.sec);
  const heights = {};

  // Put `el` immediately before `ref` among the rail's children; ref null → after the last movable section.
  function place(el, ref) {
    if (ref === el) return;
    if (!ref) {
      const list = movable().filter((s) => s !== el);
      const last = list[list.length - 1];
      const all = kids();
      ref = last ? all[all.indexOf(last) + 1] || null : null;
      if (ref === el) ref = all[all.indexOf(el) + 1] || null;
    }
    rail.insertBefore(el, ref);
  }

  function order() { return movable().map((el) => el.dataset.sec); }

  function save() { store.write(key, { order: order(), heights: { ...heights } }); }

  /** Reorder to `ids` (unknown ids ignored, missing ones keep their relative order after). */
  function applyOrder(ids) {
    const want = ids.filter((id, i) => byId(id) && ids.indexOf(id) === i);
    const rest = order().filter((id) => !want.includes(id));
    const seq = [...want, ...rest];
    for (let i = seq.length - 1; i >= 0; i--) {
      const next = i + 1 < seq.length ? byId(seq[i + 1]) : null;
      place(byId(seq[i]), next);
    }
  }

  // ---------------------------------------------------------------------------
  //  Heights
  // ---------------------------------------------------------------------------
  function listOf(id) { const sec = byId(id); return sec && resizable[id] ? sec.querySelector(resizable[id]) : null; }

  function setHeight(id, h) {
    const sec = byId(id), list = listOf(id);
    if (!sec || !list) return;
    if (h === null || h === undefined) {
      delete heights[id];
      list.style.height = ''; list.style.maxHeight = '';
      sec.classList.remove('is-sized');
      return;
    }
    const px = Math.round(Math.min(MAX_H, Math.max(MIN_H, h)));
    heights[id] = px;
    list.style.height = `${px}px`; list.style.maxHeight = 'none';
    sec.classList.add('is-sized');
  }

  function currentHeight(id) {
    const list = listOf(id);
    return heights[id] ?? Math.round(list?.getBoundingClientRect().height || MIN_H);
  }

  // ---------------------------------------------------------------------------
  //  Dragging a section by its header
  // ---------------------------------------------------------------------------
  function wireSectionDrag(sec) {
    const head = sec.querySelector('.sec-head');
    const grip = doc.createElement('button');
    grip.className = 'sec-grip';
    grip.type = 'button';
    grip.setAttribute('aria-label', `Move the ${sec.dataset.sec} section (drag, or use the up and down arrow keys)`);
    grip.title = 'Drag to move this section';
    grip.textContent = 'drag_indicator';
    grip.classList.add('ms');
    head.insertBefore?.(grip, head.children[0] || null) ?? head.appendChild(grip);
    head.classList.add('is-draggable');

    let press = null;   // { id, y } while the pointer is down
    let dragging = false;

    // Moves and the release are followed on the window, not the header: the
    // header is a thin strip, and the pointer leaves it before a drag starts.
    const win = doc.defaultView || globalThis;
    const start = (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      if (e.target !== grip && e.target?.closest?.(INTERACTIVE)) return;
      press = { id: e.pointerId, y: e.clientY };
      dragging = false;
      win.addEventListener?.('pointermove', move);
      win.addEventListener?.('pointerup', end);
      win.addEventListener?.('pointercancel', end);
    };
    const move = (e) => {
      if (!press || e.pointerId !== press.id) return;
      if (!dragging) {
        if (Math.abs(e.clientY - press.y) < DRAG_THRESHOLD) return;
        dragging = true;
        sec.classList.add('sec-dragging');
        doc.body?.classList.add('rail-dragging');
      }
      // Drop before the first other section whose middle is below the pointer.
      const others = movable().filter((s) => s !== sec);
      const ref = others.find((s) => { const r = s.getBoundingClientRect(); return e.clientY < r.top + r.height / 2; }) || null;
      const all = kids();
      const nextMovable = all.slice(all.indexOf(sec) + 1).find((s) => movable().includes(s)) || null;
      if (ref !== nextMovable) place(sec, ref);
    };
    const end = (e) => {
      if (!press || (e && e.pointerId !== press.id)) return;
      const was = dragging;
      press = null; dragging = false;
      win.removeEventListener?.('pointermove', move);
      win.removeEventListener?.('pointerup', end);
      win.removeEventListener?.('pointercancel', end);
      sec.classList.remove('sec-dragging');
      doc.body?.classList.remove('rail-dragging');
      if (was) save();
    };
    head.addEventListener('pointerdown', start);

    grip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault?.();
      const list = movable(), i = list.indexOf(sec);
      if (e.key === 'ArrowUp' && i > 0) place(sec, list[i - 1]);
      else if (e.key === 'ArrowDown' && i < list.length - 1) place(sec, list[i + 2] || null);
      else return;
      save();
      grip.focus?.();
    });
  }

  // ---------------------------------------------------------------------------
  //  Resizing a list by the grip on its section's bottom edge
  // ---------------------------------------------------------------------------
  function wireResize(id) {
    const sec = byId(id), list = listOf(id);
    if (!sec || !list) return;
    const grip = doc.createElement('div');
    grip.className = 'sec-resize';
    grip.setAttribute('role', 'separator');
    grip.setAttribute('aria-orientation', 'horizontal');
    grip.setAttribute('aria-label', `Resize the ${id} list (drag, or use the up and down arrow keys; double-click to reset)`);
    grip.setAttribute('tabindex', '0');
    grip.title = 'Drag to resize · double-click to reset';
    sec.appendChild(grip);

    let drag = null;   // { id, y, h }
    grip.addEventListener('pointerdown', (e) => {
      if (e.button !== undefined && e.button !== 0) return;
      drag = { id: e.pointerId, y: e.clientY, h: currentHeight(id) };
      try { grip.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
      doc.body?.classList.add('rail-resizing');
      e.preventDefault?.();
    });
    grip.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      setHeight(id, drag.h + (e.clientY - drag.y));
    });
    const stop = (e) => {
      if (!drag || (e && e.pointerId !== drag.id)) return;
      drag = null;
      try { grip.releasePointerCapture?.(e?.pointerId); } catch { /* ignore */ }
      doc.body?.classList.remove('rail-resizing');
      save();
    };
    grip.addEventListener('pointerup', stop);
    grip.addEventListener('pointercancel', stop);
    grip.addEventListener('dblclick', () => { setHeight(id, null); save(); });
    grip.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault?.();
      setHeight(id, currentHeight(id) + (e.key === 'ArrowDown' ? KEY_STEP : -KEY_STEP));
      save();
    });
  }

  // ---------------------------------------------------------------------------
  //  Setup
  // ---------------------------------------------------------------------------
  for (const sec of movable()) wireSectionDrag(sec);
  for (const id of Object.keys(resizable)) wireResize(id);

  const saved = store.read(key);
  if (saved && Array.isArray(saved.order)) applyOrder(saved.order);
  if (saved && saved.heights && typeof saved.heights === 'object') {
    for (const [id, h] of Object.entries(saved.heights)) if (Number.isFinite(h)) setHeight(id, h);
  }

  /** Back to the page's own order and heights, and forget the saved layout. */
  function reset() {
    applyOrder(defaultOrder);
    for (const id of Object.keys(resizable)) setHeight(id, null);
    store.clear(key);
  }

  return { order, applyOrder, setHeight, reset, heights: () => ({ ...heights }) };
}
