// ============================================================================
//  twin.test.js — the molecular join of the digital twin (core/twin.js):
//  label → compartment, table parsing, pathway scores, predictions, colours.
// ============================================================================

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  compartmentOf, parseMolecular, geneValue, pathwayScore, predict, divergingColor, PATHWAYS, NO_DATA_COLOR,
} from '../../core/twin.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const demo = () => parseMolecular(readFileSync(join(ROOT, 'twin/F10_molecular_demo.csv'), 'utf8'));

describe('compartmentOf', () => {
  test('joins manifest labels to compartments', () => {
    assert.equal(compartmentOf('Retina'), 'retina');
    assert.equal(compartmentOf('retina_inner'), 'retina');
    assert.equal(compartmentOf('RPE'), 'rpe');
    assert.equal(compartmentOf('Retinal pigment epithelium'), 'rpe');
    assert.equal(compartmentOf('Choroid'), 'choroid');
    assert.equal(compartmentOf('outer Sclera'), 'sclera');
    assert.equal(compartmentOf('Vitreous'), 'vitreous');
    assert.equal(compartmentOf('Primary Structure'), null);
  });
});

describe('parseMolecular', () => {
  test('reads the demo table and flags it illustrative', () => {
    const t = demo();
    assert.ok(t.illustrative);
    assert.ok(t.genes.includes('Rho') && t.genes.includes('Col1a1'));
    assert.equal(geneValue(t, 'retina', 'Rho'), -0.35);
    assert.equal(geneValue(t, 'rpe', 'Rpe65', 'meth'), 0.08);
    assert.equal(geneValue(t, 'sclera', 'Rho'), null);
  });
  test('requires the join columns', () => {
    assert.throws(() => parseMolecular('gene,log2fc\nRho,1'), /seg_mesh_label/);
    assert.throws(() => parseMolecular('seg_mesh_label,gene'), /empty/);
  });
  test('keeps an unknown label as its own compartment', () => {
    const t = parseMolecular('seg_mesh_label,gene,log2fc\nLens,Cryaa,0.5');
    assert.equal(geneValue(t, 'lens', 'Cryaa'), 0.5);
  });
});

describe('pathways and predictions', () => {
  test('signed mean: ECM turnover counts collagen loss as degradation', () => {
    const t = parseMolecular('seg_mesh_label,gene,log2fc\nSclera,Mmp2,1\nSclera,Col1a1,-1');
    const ecm = PATHWAYS.find((p) => p.id === 'ecm');
    assert.deepEqual(pathwayScore(t, 'sclera', ecm), { score: 1, n: 2 });
    assert.deepEqual(pathwayScore(t, 'retina', ecm), { score: null, n: 0 });
  });
  test('predict ranks by magnitude and reports DNA–RNA concordance', () => {
    const preds = predict(demo());
    assert.ok(preds.length > 0);
    for (let i = 1; i < preds.length; i++) assert.ok(Math.abs(preds[i - 1].score) >= Math.abs(preds[i].score));
    const vc = preds.find((p) => p.compartment === 'rpe' && p.pathway === 'visual_cycle');
    assert.ok(vc && vc.score < 0 && /dark adaptation/.test(vc.text));
    assert.equal(vc.dnaSupport, 1);
  });
});

describe('divergingColor', () => {
  test('neutral at zero, saturated at the ends, grey without data', () => {
    assert.equal(divergingColor(0), 0xd9dde3);
    assert.equal(divergingColor(5), 0xef4444);
    assert.equal(divergingColor(-5), 0x3b82f6);
    assert.equal(divergingColor(null), NO_DATA_COLOR);
  });

  test('no-data stays light enough to shade (a near-black mesh reads as hollow and seems to turn backwards)', () => {
    const lum = (c) => (0.2126 * ((c >> 16) & 255) + 0.7152 * ((c >> 8) & 255) + 0.0722 * (c & 255)) / 255;
    assert.ok(lum(NO_DATA_COLOR) > 0.45, `luminance ${lum(NO_DATA_COLOR).toFixed(2)}`);
    assert.ok(lum(NO_DATA_COLOR) < lum(divergingColor(0)) - 0.15, 'still distinct from a measured zero');
  });
});
