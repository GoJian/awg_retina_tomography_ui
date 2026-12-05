// ============================================================================
//  orientation.js — mirroring one pane's orbit orientation onto another.
//  applyOrientation() aims a pane's camera at its controls target from a given
//  azimuth / polar angle at its current distance; mirror() copies one pane's
//  angles onto a second pane behind a re-entrancy guard; CameraSync locks two
//  panes' orientations together (as a quaternion offset) at the relation they
//  had when linked, so turning one turns the other the same way, in any
//  direction, without snapping either. applyPose() places a camera by quaternion. Three-only. The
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
  pane.camera.up.set(0, 1, 0);   // an upright view: undo any tumble's roll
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

const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();

/**
 * Put `pane`'s camera at orientation `q` (a camera quaternion) around its own
 * target and at its own distance, with its up vector turned to match, then
 * run the controls so they are in step.
 * @param {object} pane as accepted by applyOrientation.
 * @param {THREE.Quaternion} q
 * @returns {void}
 */
export function applyPose(pane, q) {
  const t = pane.controls.target;
  const dist = pane.camera.position.distanceTo(t);
  pane.camera.position.copy(t).add(_v.set(0, 0, 1).applyQuaternion(q).multiplyScalar(dist));
  pane.camera.up.set(0, 1, 0).applyQuaternion(q);
  pane.camera.quaternion.copy(q);
  pane.controls.update();
}

/**
 * Locks two panes' orientation together *as they are*. link() records b's
 * orientation relative to a as a quaternion (`offset`, so that b = offset · a)
 * and moves neither pane; from then on a turn of either pane turns the other
 * by the same amount about its own screen axes, so the two keep moving
 * together in any direction — there are no angles to clamp, and nothing drifts.
 * Each pane keeps its own distance and target. The two listener closures are
 * created once so the add/remove pairs match. `enabled` is read-only from
 * outside — link()/unlink() are the only writers.
 */
export class CameraSync {
  #enabled = false;

  /**
   * @param {object} a first pane (as accepted by applyPose).
   * @param {object} b second pane.
   */
  constructor(a, b) {
    this.a = a;
    this.b = b;
    this.isSyncing = false;
    /** b's camera orientation relative to a's (b = offset · a), captured by link(). */
    this.offset = new THREE.Quaternion();
    this.aToB = () => this.#follow(a, b, false);
    this.bToA = () => this.#follow(b, a, true);
  }

  /** @returns {boolean} whether the panes are currently linked. */
  get enabled() { return this.#enabled; }

  // Place `to` at offset · from (or offset⁻¹ · from going back). The guard
  // breaks the loop: applyPose's controls.update() fires 'change' on `to`,
  // whose own listener would otherwise answer back.
  #follow(from, to, inverse) {
    if (this.isSyncing) return;
    this.isSyncing = true;
    _q.copy(this.offset);
    if (inverse) _q.invert();
    applyPose(to, _q.multiply(from.camera.quaternion));
    this.isSyncing = false;
  }

  /**
   * Record the current orientation offset between the panes and start
   * following. Neither pane moves. Calling link() again re-captures the
   * offset and adds no duplicate listeners (three.js's EventDispatcher
   * ignores a listener it already holds).
   * @returns {void}
   */
  link() {
    this.offset.copy(this.b.camera.quaternion).multiply(_q.copy(this.a.camera.quaternion).invert());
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
