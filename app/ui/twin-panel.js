// ============================================================================
//  twin-panel.js — the MOLECULAR rail section of the retina digital twin
//  (EXPERIMENTAL, `digital-twin` branch). It loads a molecular table joined to
//  the segmentation by `seg_mesh_label` (core/twin.js), recolours every loaded
//  layer by the chosen gene (RNA-seq log2FC or DNA-methylation Δβ) or pathway
//  score, draws a legend and a per-compartment readout, and lists the
//  functional predictions the table supports. Switching it off restores each
//  layer's own colour. Pure view over the workbench: it never owns a mesh.
// ============================================================================

import {
  applyColor, COMPARTMENTS, PATHWAYS, compartmentOf, parseMolecular, geneValue, pathwayScore, predict, divergingColor,
} from '../../core/index.js';
import { toast } from './chrome.js';

const $ = (s) => document.querySelector(s);
const DEFAULT_TABLE = 'twin/F10_molecular_demo.csv';
const RANGE = { rna: 1.2, meth: 0.1, pathway: 1.0 };
const UNIT = { rna: 'log2FC', meth: 'Δβ', pathway: 'score' };
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;
const fmt = (v, mode) => (v === null ? '—' : `${v > 0 ? '+' : ''}${v.toFixed(mode === 'meth' ? 2 : 2)}`);

function el(tag, className, text) {
  const e = document.createElement(tag);
  if (className) e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

export function createTwinPanel(wb) {
  const state = { on: false, mode: 'rna', pick: 'Hmox1', table: null };

  // -------------------------------------------------------------------------
  //  Painting
  // -------------------------------------------------------------------------
  function valueFor(compartment) {
    if (!state.table || !compartment) return null;
    if (state.mode === 'pathway') {
      const p = PATHWAYS.find((x) => x.id === state.pick);
      return p ? pathwayScore(state.table, compartment, p).score : null;
    }
    return geneValue(state.table, compartment, state.pick, state.mode);
  }

  function paint() {
    const L = wb.layers;
    for (const [id, obj] of L.featureObjects) {
      const st = L.findStructure(id);
      if (!st) continue;
      applyColor(obj, state.on ? divergingColor(valueFor(compartmentOf(st.label)), RANGE[state.mode]) : st.color);
    }
    L.syncVisibility();   // rebuilds the slice caps from the new colours
    renderReadout();
  }

  // -------------------------------------------------------------------------
  //  Rail rendering
  // -------------------------------------------------------------------------
  function fillPicker() {
    const sel = $('#twin-pick');
    sel.replaceChildren();
    const items = state.mode === 'pathway'
      ? PATHWAYS.map((p) => [p.id, p.label])
      : (state.table?.genes || []).map((g) => [g, g]);
    for (const [v, t] of items) { const o = el('option', '', t); o.value = v; sel.append(o); }
    if (!items.some(([v]) => v === state.pick)) state.pick = items[0]?.[0] ?? '';
    sel.value = state.pick;
  }

  function renderLegend() {
    const r = RANGE[state.mode];
    $('#twin-leg-min').textContent = `−${r}`;
    $('#twin-leg-max').textContent = `+${r}`;
    $('#twin-leg-unit').textContent = UNIT[state.mode];
  }

  function renderReadout() {
    const box = $('#twin-readout');
    box.replaceChildren();
    if (!state.table) return;
    for (const key of Object.keys(COMPARTMENTS)) {
      const v = valueFor(key);
      const row = el('div', 'twin-row');
      const sw = el('span', 'twin-sw'); sw.style.background = hex(divergingColor(v, RANGE[state.mode]));
      row.append(sw, el('span', 'twin-k', COMPARTMENTS[key].label), el('span', 'twin-v mono', fmt(v, state.mode)));
      if (state.mode !== 'pathway') {
        const r = state.table.byCompartment.get(key)?.get(state.pick);
        if (r?.cellType) row.title = `${r.gene} · ${r.cellType}${r.padj !== null ? ` · padj ${r.padj}` : ''}`;
      }
      box.append(row);
    }
    renderPredictions();
  }

  function renderPredictions() {
    const box = $('#twin-predict');
    box.replaceChildren();
    const preds = predict(state.table).slice(0, 5);
    if (!preds.length) { box.append(el('div', 'twin-note', 'No pathway passes the threshold.')); return; }
    for (const p of preds) {
      const card = el('div', `twin-pred ${p.score > 0 ? 'up' : 'down'}`);
      const head = el('div', 'twin-pred-h');
      head.append(el('span', 'twin-pred-c mono', p.compartmentLabel.toUpperCase()), el('span', 'twin-pred-s mono', `${p.pathwayLabel} ${fmt(p.score)}`));
      card.append(head, el('div', 'twin-pred-t', p.text));
      if (p.dnaSupport !== null) card.append(el('div', 'twin-pred-d mono', `DNA–RNA concordance ${Math.round(p.dnaSupport * 100)}%`));
      box.append(card);
    }
  }

  // -------------------------------------------------------------------------
  //  Data
  // -------------------------------------------------------------------------
  async function load(url) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      state.table = parseMolecular(await res.text());
      $('#twin-status').textContent = state.table.illustrative
        ? 'Illustrative values — not measured. Swap in GeneLab/OSDR tables via ?twin=<csv>.'
        : `${state.table.rows.length} measurements · ${state.table.genes.length} genes`;
      $('#twin-sec').classList.toggle('illustrative', state.table.illustrative);
      fillPicker(); renderLegend(); renderReadout();
      if (state.on) paint();
    } catch (err) {
      console.error(err);
      toast(`Molecular table failed to load: ${err.message}`, 'error');
    }
  }

  // -------------------------------------------------------------------------
  //  Wiring
  // -------------------------------------------------------------------------
  function wire(url) {
    $('#twin-on').addEventListener('change', (e) => {
      state.on = e.target.checked;
      $('#twin-sec').classList.toggle('on', state.on);
      paint();
    });
    $('#twin-mode').addEventListener('click', (e) => {
      const b = e.target.closest('.seg-btn');
      if (!b) return;
      state.mode = b.dataset.mode;
      $('#twin-mode').querySelectorAll('.seg-btn').forEach((x) => x.classList.toggle('active', x === b));
      if (state.mode === 'pathway' && !PATHWAYS.some((p) => p.id === state.pick)) state.pick = 'oxidative_stress';
      if (state.mode !== 'pathway' && PATHWAYS.some((p) => p.id === state.pick)) state.pick = 'Hmox1';
      fillPicker(); renderLegend();
      if (state.on) paint(); else renderReadout();
    });
    $('#twin-pick').addEventListener('change', (e) => { state.pick = e.target.value; if (state.on) paint(); else renderReadout(); });
    // A layer that finishes loading arrives in its own colour: repaint it.
    wb.on('layer:state', ({ state: s }) => { if (s === 'loaded' && state.on) paint(); });
    load(url || DEFAULT_TABLE);
  }

  return { wire, paint, load, state };
}
