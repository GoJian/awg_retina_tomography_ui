// ============================================================================
//  Tests for app/ui/rail-layout.js — arranging the left rail: sections move by
//  dragging their header (or the arrow keys on its grip), the Anatomy and
//  Layers lists resize by the grip on their bottom edge, the layout is kept in
//  storage and restored, and reset puts the page's own layout back.
// ============================================================================

import { test, describe, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { installFakeDom, FakeElement } from './helpers/fake-dom.js';
import { createRailLayout } from '../app/ui/rail-layout.js';

let dom;
beforeEach(() => { dom = installFakeDom(); });
afterEach(() => dom.restore());

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

// A rail like index.html's: series, anatomy (with #anatomy-tree), layers (with #layer-tree), and a header-less cache section.
// Each section gets a fixed rect (top, height) so a drag can be aimed at it.
function makeRail() {
  const rail = new FakeElement('aside');
  const rects = new Map();
  const sec = (id, top, height, listId) => {
    const s = new FakeElement('section');
    s.classList.add('rail-sec');
    if (id) s.dataset.sec = id;
    if (id) { const h = new FakeElement('div'); h.classList.add('sec-head'); s.appendChild(h); }
    if (listId) { const l = new FakeElement('div'); l.id = listId; s.appendChild(l); }
    rects.set(s, { top, height });
    s.getBoundingClientRect = () => { const r = rects.get(s); return { top: r.top, height: r.height, bottom: r.top + r.height, left: 0, right: 240, width: 240 }; };
    rail.appendChild(s);
    return s;
  };
  const series = sec('series', 0, 100);
  const anatomy = sec('anatomy', 100, 400, 'anatomy-tree');
  const layers = sec('layers', 500, 200, 'layer-tree');
  const cache = sec(null, 700, 40);
  return { rail, series, anatomy, layers, cache };
}

const order = (rail) => rail.children.map((c) => c.dataset.sec || 'cache');
const head = (s) => s.querySelector('.sec-head');
const grip = (s) => s.querySelector('.sec-resize');

// The window the header drag listens on, standing in for doc.defaultView.
function fakeWindow() {
  const w = new FakeElement('window');
  w.removeEventListener = (type, fn) => { const l = w.listeners.get(type) || []; const i = l.indexOf(fn); if (i !== -1) l.splice(i, 1); };
  dom.doc.defaultView = w;
  return w;
}

describe('rail layout', () => {
  test('dragging the Layers header above Anatomy reorders and saves; the header-less section stays last', () => {
    const win = fakeWindow();
    const { rail, layers } = makeRail();
    const storage = memStorage();
    createRailLayout(rail, { storage });
    head(layers).dispatch('pointerdown', { button: 0, pointerId: 1, clientY: 510, target: head(layers) });
    win.dispatch('pointermove', { pointerId: 1, clientY: 505 });       // past the threshold, still below anatomy's middle
    assert.deepEqual(order(rail), ['series', 'anatomy', 'layers', 'cache']);
    win.dispatch('pointermove', { pointerId: 1, clientY: 150 });       // above anatomy's middle (300)
    assert.deepEqual(order(rail), ['series', 'layers', 'anatomy', 'cache']);
    win.dispatch('pointerup', { pointerId: 1 });
    assert.deepEqual(JSON.parse(storage.m.get('oculayer.rail-left.v1')).order, ['series', 'layers', 'anatomy']);
    assert.equal(win.listeners.get('pointermove').length, 0, 'window listeners are removed after the drag');
  });

  test('a press without movement is not a drag and saves nothing', () => {
    const win = fakeWindow();
    const { rail, layers } = makeRail();
    const storage = memStorage();
    createRailLayout(rail, { storage });
    head(layers).dispatch('pointerdown', { button: 0, pointerId: 1, clientY: 510, target: head(layers) });
    win.dispatch('pointermove', { pointerId: 1, clientY: 512 });
    win.dispatch('pointerup', { pointerId: 1 });
    assert.deepEqual(order(rail), ['series', 'anatomy', 'layers', 'cache']);
    assert.equal(storage.m.size, 0);
  });

  test('a press on a control inside the header does not start a drag', () => {
    const win = fakeWindow();
    const { rail, anatomy } = makeRail();
    createRailLayout(rail, { storage: memStorage() });
    const btn = new FakeElement('button');
    btn.closest = (sel) => (sel.includes('button') ? btn : null);
    head(anatomy).dispatch('pointerdown', { button: 0, pointerId: 1, clientY: 110, target: btn });
    assert.equal((win.listeners.get('pointermove') || []).length, 0);
  });

  test('arrow keys on the section grip move it one place, and not past either end', () => {
    const { rail, series, layers } = makeRail();
    createRailLayout(rail, { storage: memStorage() });
    const g = head(series).children.find((c) => c.classList.contains('sec-grip'));
    g.dispatch('keydown', { key: 'ArrowUp' });
    assert.deepEqual(order(rail), ['series', 'anatomy', 'layers', 'cache']);
    g.dispatch('keydown', { key: 'ArrowDown' });
    assert.deepEqual(order(rail), ['anatomy', 'series', 'layers', 'cache']);
    g.dispatch('keydown', { key: 'ArrowDown' });
    assert.deepEqual(order(rail), ['anatomy', 'layers', 'series', 'cache']);
    g.dispatch('keydown', { key: 'ArrowDown' });
    assert.deepEqual(order(rail), ['anatomy', 'layers', 'series', 'cache']);
    const lg = head(layers).children.find((c) => c.classList.contains('sec-grip'));
    lg.dispatch('keydown', { key: 'ArrowUp' });
    assert.deepEqual(order(rail), ['layers', 'anatomy', 'series', 'cache']);
  });

  test('the resize grip sets the list height within limits, double-click resets it', () => {
    const { rail, layers } = makeRail();
    const storage = memStorage();
    createRailLayout(rail, { storage });
    const list = layers.querySelector('#layer-tree');
    const g = grip(layers);
    assert.ok(g, 'Layers has a resize grip');
    g.dispatch('pointerdown', { button: 0, pointerId: 2, clientY: 700 });   // list measures 30 px in the fake DOM
    g.dispatch('pointermove', { pointerId: 2, clientY: 900 });
    assert.equal(list.style.height, '230px');
    assert.ok(layers.classList.contains('is-sized'));
    g.dispatch('pointermove', { pointerId: 2, clientY: 0 });
    assert.equal(list.style.height, '80px', 'never below the minimum');
    g.dispatch('pointerup', { pointerId: 2 });
    assert.equal(JSON.parse(storage.m.get('oculayer.rail-left.v1')).heights.layers, 80);
    g.dispatch('keydown', { key: 'ArrowDown' });
    assert.equal(list.style.height, '104px');
    g.dispatch('dblclick');
    assert.equal(list.style.height, '');
    assert.ok(!layers.classList.contains('is-sized'));
    assert.deepEqual(JSON.parse(storage.m.get('oculayer.rail-left.v1')).heights, {});
  });

  test('a saved layout is restored; unknown ids and bad values are ignored; reset restores the page', () => {
    const { rail, anatomy } = makeRail();
    const storage = memStorage({ 'oculayer.rail-left.v1': JSON.stringify({ order: ['layers', 'ghost', 'series'], heights: { anatomy: 150, layers: 'big', ghost: 90 } }) });
    const layout = createRailLayout(rail, { storage });
    assert.deepEqual(order(rail), ['layers', 'series', 'anatomy', 'cache']);
    assert.equal(anatomy.querySelector('#anatomy-tree').style.height, '150px');
    assert.deepEqual(layout.heights(), { anatomy: 150 });
    layout.reset();
    assert.deepEqual(order(rail), ['series', 'anatomy', 'layers', 'cache']);
    assert.equal(anatomy.querySelector('#anatomy-tree').style.height, '');
    assert.equal(storage.m.size, 0);
  });

  test('broken or unavailable storage leaves the page layout alone', () => {
    const { rail } = makeRail();
    createRailLayout(rail, { storage: memStorage({ 'oculayer.rail-left.v1': '{not json' }) });
    assert.deepEqual(order(rail), ['series', 'anatomy', 'layers', 'cache']);
    const throwing = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() { throw new Error('denied'); } };
    const { rail: r2, series } = makeRail();
    const layout = createRailLayout(r2, { storage: throwing });
    head(series).children.find((c) => c.classList.contains('sec-grip')).dispatch('keydown', { key: 'ArrowDown' });
    assert.deepEqual(order(r2), ['anatomy', 'series', 'layers', 'cache']);
    layout.reset();
    assert.deepEqual(order(r2), ['series', 'anatomy', 'layers', 'cache']);
  });
});
