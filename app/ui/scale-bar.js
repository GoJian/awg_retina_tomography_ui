// ============================================================================
//  scale-bar.js — the millimetre scale bar of the segmented-layers pane. In the
//  physical scale (the default) every calibrated sample is drawn at
//  UNITS_PER_MM world units per mm, so a length on screen at the orbit
//  target's depth is a length in the eye; the bar picks a round length
//  (10 µm … 5 mm) about 90 px long. In the fit scale, or with no calibrated
//  sample loaded, it says the view is not to scale instead.
// ============================================================================

import { UNITS_PER_MM } from '../../core/index.js';

const STEPS_MM = [0.01, 0.02, 0.05, 0.1, 0.2, 0.25, 0.5, 1, 2, 5, 10];
const fmt = (mm) => (mm < 1 ? `${Math.round(mm * 1000)} µm` : `${mm} mm`);

/** A round length (mm) whose bar is about `targetPx` long at `mmPerPx`. */
export function niceScale(mmPerPx, targetPx = 90) {
  const want = mmPerPx * targetPx;
  let best = STEPS_MM[0];
  for (const s of STEPS_MM) if (s <= want * 1.4) best = s;
  return best;
}

export function createScaleBar(wb, paneEl) {
  const el = document.createElement('div');
  el.className = 'scale-bar';
  const line = document.createElement('div'); line.className = 'scale-line';
  const text = document.createElement('div'); text.className = 'scale-text mono';
  el.append(line, text);
  paneEl.appendChild(el);

  let last = '';
  function update() {
    const pane = wb.panes.stl;
    const physical = wb.state().scale === 'physical' && wb.layers.anyPhysicalShown();
    const h = paneEl.clientHeight;
    if (!physical || !h) {
      const msg = wb.state().scale === 'fit' ? 'FIT TO VIEW · NOT TO SCALE' : (wb.layers.groupCount() ? 'NO CALIBRATION · NOT TO SCALE' : '');
      if (msg !== last) { el.classList.add('fit'); text.textContent = msg; line.style.width = '0px'; last = msg; }
      return;
    }
    const cam = pane.camera;
    const d = cam.position.distanceTo(pane.controls.target);
    const mmPerPx = (2 * d * Math.tan((cam.fov * Math.PI) / 360)) / h / UNITS_PER_MM;
    const mm = niceScale(mmPerPx);
    const key = `${mm}|${Math.round(mm / mmPerPx)}`;
    if (key === last) return;
    last = key;
    el.classList.remove('fit');
    line.style.width = `${Math.round(mm / mmPerPx)}px`;
    text.textContent = fmt(mm);
  }
  setInterval(update, 150);
  update();
  return { update };
}
