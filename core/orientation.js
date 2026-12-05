// ============================================================================
//  orientation.js — mirroring one pane's orbit orientation onto another.
//  applyOrientation() aims a pane's camera at its controls target from a given
//  azimuth / polar angle at its current distance; mirror() copies one pane's
//  angles onto a second pane behind a re-entrancy guard; CameraSync locks two
//  panes' orbits together at the offset they had when linked, so turning one
//  turns the other by the same amount without snapping either. Three-only. The
//  sync flag has one owner — `CameraSync.enabled` — and the app only ever asks
//  it to link() / unlink().
// ============================================================================

import * as THREE from 'three';

/**
 * Place `pane`'s camera on the orbit sphere at azimuth `az` / polar angle
 * `polar` (OrbitControls' theta / phi), keeping its current distance and
 * target, then run the controls so their spherical state matches.
 * @param {{camera: THREE.Camera, controls: {getDistance(): number,
 *   target: THREE.Vector3, update(): void}}} pane
 * @param {number} az azimuth in RADIANS (OrbitControls' theta).
 * @param {number} polar polar angle in RADIANS from +y; 0 is straight up, but
 *   OrbitControls clamps an exact 0 on update() — use a small epsilon to test
 *   the pole (see test/core/orientation.test.js).
 * @returns {void}
 */
export function applyOrientation(pane, az, polar) {
  const dist = pane.controls.getDistance();
  const t = pane.controls.target;
  const sp = Math.sin(polar);
  pane.camera.position.copy(t).add(new THREE.Vector3(sp * Math.sin(az), Math.cos(polar), sp * Math.cos(az)).multiplyScalar(dist));
  pane.camera.lookAt(t);
  pane.controls.update();
}

/**
 * Copy `from`'s orbit angles onto `to`; `to` keeps its own distance and target.
 * `guard.isSyncing` breaks the loop: applyOrientation calls controls.update(),
 * which fires 'change' on `to`, whose listener would otherwise mirror straight
 * back. A throwaway guard is used when none is passed.
 * @param {object} from source pane; needs controls.getAzimuthalAngle() /
 *   getPolarAngle().
 * @param {object} to target pane, as accepted by applyOrientation.
 * @param {{isSyncing: boolean}} [guard] shared guard: pass the same object for
 *   both directions, or the loop-break does nothing.
 * @returns {void}
 */
export function mirror(from, to, guard = { isSyncing: false }) {
  if (guard.isSyncing) return;
  guard.isSyncing = true;
  applyOrientation(to, from.controls.getAzimuthalAngle(), from.controls.getPolarAngle());
  guard.isSyncing = false;
}

// Keep a polar angle off the poles: OrbitControls degenerates at exactly 0 / π.
const POLE_EPS = 1e-4;
const clampPolar = (p) => Math.min(Math.PI - POLE_EPS, Math.max(POLE_EPS, p));
// Wrap an angle into (-π, π].
const wrap = (x) => Math.atan2(Math.sin(x), Math.cos(x));

/**
 * Locks two panes' orbit orientation together *as they are*. link() records
 * the angular offset between the panes (b minus a, azimuth and polar) and
 * moves neither; from then on a move on either pane turns the other by the
 * same amount, so the offset is held. Each pane keeps its own distance and
 * target. The two listener closures are created once so the add/remove pairs
 * match. `enabled` is read-only from outside — link()/unlink() are the only
 * writers.
 */
export class CameraSync {
  #enabled = false;

  /**
   * @param {object} a first pane (as accepted by applyOrientation).
   * @param {object} b second pane.
   */
  constructor(a, b) {
    this.a = a;
    this.b = b;
    this.isSyncing = false;
    /** b's orientation relative to a, in radians, captured by link(). */
    this.offset = { az: 0, polar: 0 };
    this.aToB = () => this.#follow(a, b, 1);
    this.bToA = () => this.#follow(b, a, -1);
  }

  /** @returns {boolean} whether the panes are currently linked. */
  get enabled() { return this.#enabled; }

  // Place `to` at `from`'s angles plus (sign = 1) or minus (sign = -1) the
  // offset. The guard breaks the loop: applyOrientation's controls.update()
  // fires 'change' on `to`, whose own listener would otherwise answer back.
  #follow(from, to, sign) {
    if (this.isSyncing) return;
    this.isSyncing = true;
    applyOrientation(to,
      from.controls.getAzimuthalAngle() + sign * this.offset.az,
      clampPolar(from.controls.getPolarAngle() + sign * this.offset.polar));
    this.isSyncing = false;
  }

  /**
   * Record the current offset between the panes and start following. Neither
   * pane moves. Calling link() again re-captures the offset and adds no
   * duplicate listeners (three.js's EventDispatcher ignores a listener it
   * already holds).
   * @returns {void}
   */
  link() {
    this.offset = {
      az: wrap(this.b.controls.getAzimuthalAngle() - this.a.controls.getAzimuthalAngle()),
      polar: this.b.controls.getPolarAngle() - this.a.controls.getPolarAngle(),
    };
    this.#enabled = true;
    this.a.controls.addEventListener('change', this.aToB);
    this.b.controls.addEventListener('change', this.bToA);
  }

  /**
   * Removes both listeners; safe to call when not linked.
   * @returns {void}
   */
  unlink() {
    this.#enabled = false;
    this.a.controls.removeEventListener('change', this.aToB);
    this.b.controls.removeEventListener('change', this.bToA);
  }
}
