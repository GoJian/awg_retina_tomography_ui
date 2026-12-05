// ============================================================================
//  twin.js — the molecular layer of the retina digital twin (EXPERIMENTAL,
//  `digital-twin` branch). It joins gene-level measurements (RNA-seq log2 fold
//  change, DNA-methylation Δβ) to the segmented compartments by their
//  manifest label (`seg_mesh_label`), maps a value to a colour, scores
//  pathways per compartment and turns those scores into plain-language
//  functional predictions. Pure data: no three, no DOM, no I/O — the app
//  reads the CSV text and paints the meshes.
//
//  The molecular table is a second manifest, joined on `seg_mesh_label`:
//    seg_mesh_label, gene, cell_type, log2fc, padj, meth_delta_beta, source
// ============================================================================

// Compartment keys and the segment labels that resolve to each one. A layer
// label is matched case-insensitively against these words, so "Retina",
// "retina_inner" and "Neural retina" all join to the retina compartment.
export const COMPARTMENTS = {
  retina:   { label: 'Retina',   match: /\bretina|retinal\b|\bneural/i },
  rpe:      { label: 'RPE',      match: /\brpe\b|pigment epith/i },
  choroid:  { label: 'Choroid',  match: /choroid/i },
  sclera:   { label: 'Sclera',   match: /sclera/i },
  vitreous: { label: 'Vitreous', match: /vitreous/i },
};

/** The compartment key a segment label belongs to, or null. RPE is tested first: "retinal pigment epithelium" must not fall to retina. */
export function compartmentOf(label = '') {
  const s = String(label);
  if (COMPARTMENTS.rpe.match.test(s)) return 'rpe';
  for (const [key, c] of Object.entries(COMPARTMENTS)) if (key !== 'rpe' && c.match.test(s)) return key;
  return null;
}

// Pathways: member genes with the sign they contribute (+1: up means the
// pathway is more active; -1: up means it is less active), and the reading of
// a strongly positive or negative score. Scores are signed means of log2FC.
export const PATHWAYS = [
  { id: 'phototransduction', label: 'Phototransduction', genes: { Rho: 1, Gnat1: 1, Pde6b: 1, Rcvrn: 1, Opn1mw: 1 },
    low: 'Reduced photoreceptor signalling capacity', high: 'Elevated photoreceptor signalling' },
  { id: 'visual_cycle', label: 'Visual cycle', genes: { Rpe65: 1, Lrat: 1, Rlbp1: 1, Best1: 1, Mertk: 1 },
    low: 'Slower chromophore regeneration — expect delayed dark adaptation', high: 'Accelerated visual cycle' },
  { id: 'oxidative_stress', label: 'Oxidative-stress response', genes: { Hmox1: 1, Sod2: 1, Nqo1: 1 },
    high: 'Active oxidative-stress response', low: 'Suppressed antioxidant defence' },
  { id: 'glial_reactivity', label: 'Glial reactivity', genes: { Gfap: 1, Glul: 1 },
    high: 'Müller glial activation (gliosis marker)', low: 'Quiescent glia' },
  { id: 'vascular', label: 'Vascular remodelling / permeability', genes: { Vegfa: 1, Kdr: 1, Plvap: 1, Pecam1: 1, Cdh5: 1, Pdgfrb: 1 },
    high: 'Vascular remodelling and increased permeability — candidate for fluid shift / choroidal thickening', low: 'Vascular regression' },
  { id: 'ecm', label: 'Scleral ECM turnover', genes: { Mmp2: 1, Timp1: 1, Col1a1: -1, Col1a2: -1, Dcn: -1, Bgn: -1 },
    high: 'Net ECM degradation — possible scleral softening, a candidate mechanism for posterior globe flattening', low: 'ECM deposition / stiffening' },
];

/** Parse a CSV line with double-quoted fields. */
function splitCsv(line) {
  const out = []; let cur = ''; let q = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (q) { if (ch === '"') { if (line[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { out.push(cur); cur = ''; }
    else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const num = (v) => (v === undefined || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));

/**
 * Parse the molecular table. Rows whose label joins to no compartment are kept
 * under their own lower-cased label so a custom segmentation still works.
 * @param {string} text CSV text
 * @returns {{ rows: object[], genes: string[], byCompartment: Map<string, Map<string, object>>, illustrative: boolean }}
 */
export function parseMolecular(text) {
  const lines = String(text).replace(/\r/g, '').split('\n').filter((l) => l.trim());
  if (lines.length < 2) throw new Error('Molecular table is empty.');
  const head = splitCsv(lines[0]).map((h) => h.toLowerCase());
  const at = (n) => head.indexOf(n);
  const iL = at('seg_mesh_label'), iG = at('gene');
  if (iL < 0 || iG < 0) throw new Error('Molecular table needs seg_mesh_label and gene columns.');
  const iC = at('cell_type'), iF = at('log2fc'), iP = at('padj'), iM = at('meth_delta_beta'), iS = at('source');

  const rows = [];
  const byCompartment = new Map();
  for (const line of lines.slice(1)) {
    const v = splitCsv(line);
    if (!v[iL] || !v[iG]) continue;
    const compartment = compartmentOf(v[iL]) || v[iL].toLowerCase();
    const row = {
      label: v[iL], compartment, gene: v[iG],
      cellType: iC >= 0 ? v[iC] : '',
      log2fc: iF >= 0 ? num(v[iF]) : null,
      padj: iP >= 0 ? num(v[iP]) : null,
      methDeltaBeta: iM >= 0 ? num(v[iM]) : null,
      source: iS >= 0 ? v[iS] : '',
    };
    rows.push(row);
    if (!byCompartment.has(compartment)) byCompartment.set(compartment, new Map());
    byCompartment.get(compartment).set(row.gene, row);
  }
  const genes = [...new Set(rows.map((r) => r.gene))].sort((a, b) => a.localeCompare(b));
  const illustrative = rows.some((r) => /illustrative|synthetic|demo/i.test(r.source));
  return { rows, genes, byCompartment, illustrative };
}

/** The value of one gene in one compartment for a measure ('rna' | 'meth'), or null. */
export function geneValue(table, compartment, gene, measure = 'rna') {
  const row = table.byCompartment.get(compartment)?.get(gene);
  if (!row) return null;
  return measure === 'meth' ? row.methDeltaBeta : row.log2fc;
}

/**
 * Signed mean log2FC of a pathway's measured members in one compartment.
 * @returns {{ score: number|null, n: number }}
 */
export function pathwayScore(table, compartment, pathway) {
  const genes = table.byCompartment.get(compartment);
  if (!genes) return { score: null, n: 0 };
  let sum = 0, n = 0;
  for (const [g, sign] of Object.entries(pathway.genes)) {
    const r = genes.get(g);
    if (r && r.log2fc !== null) { sum += sign * r.log2fc; n++; }
  }
  return { score: n ? sum / n : null, n };
}

/**
 * Functional predictions: every compartment × pathway whose score passes the
 * threshold, strongest first. DNA–RNA concordance (promoter hypermethylation
 * with down-regulation, or the reverse) is reported per prediction as support.
 */
export function predict(table, { threshold = 0.25, compartments = null } = {}) {
  const out = [];
  for (const compartment of table.byCompartment.keys()) {
    if (compartments && !compartments.includes(compartment)) continue;
    for (const p of PATHWAYS) {
      const { score, n } = pathwayScore(table, compartment, p);
      if (score === null || Math.abs(score) < threshold) continue;
      let concordant = 0, measured = 0;
      for (const g of Object.keys(p.genes)) {
        const r = table.byCompartment.get(compartment).get(g);
        if (!r || r.log2fc === null || r.methDeltaBeta === null || r.methDeltaBeta === 0) continue;
        measured++;
        if (Math.sign(r.methDeltaBeta) === -Math.sign(r.log2fc)) concordant++;
      }
      out.push({
        compartment, compartmentLabel: COMPARTMENTS[compartment]?.label || compartment,
        pathway: p.id, pathwayLabel: p.label, score, n,
        text: score > 0 ? p.high : p.low,
        dnaSupport: measured ? concordant / measured : null,
      });
    }
  }
  return out.sort((a, b) => Math.abs(b.score) - Math.abs(a.score));
}

// Diverging colour ramp: blue (down) — neutral grey — red (up).
const LOW = [0x3b, 0x82, 0xf6], MID = [0xd9, 0xdd, 0xe3], HIGH = [0xef, 0x44, 0x44];
// No-data is a mid slate, not near-black: a dark, featureless surface loses its
// shading, the eye stops reading it as convex, and an orbiting camera then
// looks as if it turns the wrong way (hollow-mask illusion).
export const NO_DATA_COLOR = 0x8a929c;

/** 0xRRGGBB for a value on a symmetric scale [-range, +range]; null → NO_DATA_COLOR. */
export function divergingColor(value, range = 1.2) {
  if (value === null || value === undefined || !Number.isFinite(value)) return NO_DATA_COLOR;
  const t = Math.max(-1, Math.min(1, value / range));
  const [a, b] = t < 0 ? [MID, LOW] : [MID, HIGH];
  const k = Math.abs(t);
  const c = a.map((x, i) => Math.round(x + (b[i] - x) * k));
  return (c[0] << 16) | (c[1] << 8) | c[2];
}
