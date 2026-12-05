// ============================================================================
//  free-orbit-controls.js — unconstrained orbit controls. The camera turns
//  around `target` about its OWN axes (horizontal drag about the camera's up,
//  vertical drag about its right), and the camera's up vector turns with it, so
//  the view can tumble over the top and keep going in any direction: there is
//  no pole and no polar-angle clamp, unlike OrbitControls. Damping, auto-
//  rotate, wheel / pinch dolly and right-drag / two-finger pan keep
//  OrbitControls' feel, and the public surface is the subset of OrbitControls
//  the workbench uses (target, enabled, enableDamping, dampingFactor,
//  autoRotate, autoRotateSpeed, update(), getDistance(), getAzimuthalAngle(),
//  getPolarAngle(), dispose(), 'change' / 'start' / 'end' events), so it drops
//  in through the pane adapters. Three-only: it talks to the element it is
//  given through listener registration and its clientWidth / clientHeight.
// ============================================================================

import * as THREE from 'three';

const EPS = 1e-6;
const _right = new THREE.Vector3();
const _upv = new THREE.Vector3();
const _eye = new THREE.Vector3();
const _pan = new THREE.Vector3();
const _qa = new THREE.Quaternion();
const _qb = new THREE.Quaternion();

export class FreeOrbitControls extends THREE.EventDispatcher {
  /**
   * @param {THREE.PerspectiveCamera} camera
   * @param {object|null} [domElement] element to listen on; null for none.
   */
  constructor(camera, domElement = null) {
    super();
    this.object = camera;
    this.domElement = domElement;
    this.target = new THREE.Vector3();
    this.enabled = true;
    this.enableDamping = false;
    this.dampingFactor = 0.05;
    this.rotateSpeed = 1;
    this.zoomSpeed = 1;
    this.panSpeed = 1;
    this.autoRotate = false;
    this.autoRotateSpeed = 2;          // as OrbitControls: 2 → one turn per 30 s at 60 fps
    this.minDistance = 0;
    this.maxDistance = Infinity;

    this._rot = { x: 0, y: 0 };        // pending screen-space rotation, radians
    this._panDelta = new THREE.Vector3();
    this._scale = 1;
    this._lastPos = new THREE.Vector3(Infinity, 0, 0);
    this._lastQuat = new THREE.Quaternion();
    this._pointers = new Map();        // pointerId -> { x, y }
    this._mode = null;                 // 'rotate' | 'pan' | 'touch'
    this._pinch = null;

    this._onDown = (e) => this.#down(e);
    this._onMove = (e) => this.#move(e);
    this._onUp = (e) => this.#up(e);
    this._onWheel = (e) => this.#wheel(e);
    this._onMenu = (e) => { if (this.enabled) e.preventDefault(); };
    if (domElement) {
      domElement.addEventListener('pointerdown', this._onDown);
      domElement.addEventListener('pointermove', this._onMove);
      domElement.addEventListener('pointerup', this._onUp);
      domElement.addEventListener('pointercancel', this._onUp);
      domElement.addEventListener('wheel', this._onWheel, { passive: false });
      domElement.addEventListener('contextmenu', this._onMenu);
      if (domElement.style) domElement.style.touchAction = 'none';
    }
    this.update();
  }

  // -------------------------------------------------------------------------
  //  Read-outs (world +y up, as OrbitControls reports them)
  // -------------------------------------------------------------------------
  getDistance() { return this.object.position.distanceTo(this.target); }
  getAzimuthalAngle() { _eye.subVectors(this.object.position, this.target); return Math.atan2(_eye.x, _eye.z); }
  getPolarAngle() {
    _eye.subVectors(this.object.position, this.target);
    const len = _eye.length() || 1;
    return Math.acos(Math.min(1, Math.max(-1, _eye.y / len)));
  }

  // -------------------------------------------------------------------------
  //  Programmatic moves (also used by the pointer handlers)
  // -------------------------------------------------------------------------
  /** Queue a turn: `dx` about the camera's up, `dy` about its right (radians). */
  rotate(dx, dy) { this._rot.x += dx; this._rot.y += dy; }
  /** Queue a dolly: < 1 moves in, > 1 moves out. */
  dolly(factor) { this._scale *= factor; }
  /** Queue a pan in screen pixels of the element. */
  pan(dxPx, dyPx) {
    const h = this.domElement?.clientHeight || 1;
    const fov = THREE.MathUtils.degToRad(this.object.fov ?? 50);
    const k = (2 * this.getDistance() * Math.tan(fov / 2)) / h * this.panSpeed;
    _right.set(1, 0, 0).applyQuaternion(this.object.quaternion);
    _upv.set(0, 1, 0).applyQuaternion(this.object.quaternion);
    this._panDelta.addScaledVector(_right, -dxPx * k).addScaledVector(_upv, dyPx * k);
  }

  /**
   * Apply what is pending (and one auto-rotate step), aim the camera at the
   * target and fire 'change' when the camera actually moved.
   * @returns {boolean} whether the camera moved.
   */
  update() {
    const cam = this.object;
    if (this.autoRotate && !this._mode) this._rot.x += ((2 * Math.PI) / 60 / 60) * this.autoRotateSpeed;

    const k = this.enableDamping ? this.dampingFactor : 1;
    const ax = this._rot.x * k, ay = this._rot.y * k;
    _eye.subVectors(cam.position, this.target);
    if (Math.abs(ax) > EPS || Math.abs(ay) > EPS) {
      _right.set(1, 0, 0).applyQuaternion(cam.quaternion);
      _upv.copy(cam.up).normalize();
      // Horizontal drag turns about the camera's up, vertical about its right:
      // both are the camera's own axes, so nothing ever pins at a pole.
      _qa.setFromAxisAngle(_upv, -ax);
      _qb.setFromAxisAngle(_right, -ay);
      _qa.multiply(_qb);
      _eye.applyQuaternion(_qa);
      cam.up.applyQuaternion(_qa);
    }
    if (this.enableDamping) { this._rot.x *= 1 - k; this._rot.y *= 1 - k; } else { this._rot.x = 0; this._rot.y = 0; }
    if (Math.abs(this._rot.x) < EPS) this._rot.x = 0;
    if (Math.abs(this._rot.y) < EPS) this._rot.y = 0;

    if (this._scale !== 1) {
      const d = Math.min(this.maxDistance, Math.max(this.minDistance, _eye.length() * this._scale));
      _eye.setLength(d);
      this._scale = 1;
    }
    if (this._panDelta.lengthSq() > 0) {
      _pan.copy(this._panDelta).multiplyScalar(k);
      this.target.add(_pan);
      if (this.enableDamping) this._panDelta.multiplyScalar(1 - k); else this._panDelta.set(0, 0, 0);
      if (this._panDelta.lengthSq() < EPS * EPS) this._panDelta.set(0, 0, 0);
    }

    cam.position.copy(this.target).add(_eye);
    cam.lookAt(this.target);

    const moved = this._lastPos.distanceToSquared(cam.position) > EPS || 8 * (1 - this._lastQuat.dot(cam.quaternion)) > EPS;
    if (moved) {
      this.dispatchEvent({ type: 'change' });
      this._lastPos.copy(cam.position);
      this._lastQuat.copy(cam.quaternion);
    }
    return moved;
  }

  dispose() {
    const el = this.domElement;
    if (!el) return;
    el.removeEventListener('pointerdown', this._onDown);
    el.removeEventListener('pointermove', this._onMove);
    el.removeEventListener('pointerup', this._onUp);
    el.removeEventListener('pointercancel', this._onUp);
    el.removeEventListener('wheel', this._onWheel);
    el.removeEventListener('contextmenu', this._onMenu);
    if (el.style) el.style.touchAction = 'auto';
  }

  // -------------------------------------------------------------------------
  //  Pointer input
  // -------------------------------------------------------------------------
  #down(e) {
    if (!this.enabled) return;
    this.domElement.setPointerCapture?.(e.pointerId);
    this._pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (e.pointerType === 'touch') {
      this._mode = 'touch';
      this._pinch = this._pointers.size === 2 ? this.#pinchState() : null;
    } else {
      this._mode = e.button === 2 || e.button === 1 || e.shiftKey || e.ctrlKey || e.metaKey ? 'pan' : 'rotate';
    }
    this.dispatchEvent({ type: 'start' });
  }

  #move(e) {
    const p = this._pointers.get(e.pointerId);
    if (!this.enabled || !p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX; p.y = e.clientY;
    const h = this.domElement.clientHeight || 1;
    const turn = (px) => ((2 * Math.PI * px) / h) * this.rotateSpeed;
    if (this._mode === 'touch' && this._pointers.size >= 2) {
      const now = this.#pinchState();
      if (this._pinch) {
        if (now.dist > 0 && this._pinch.dist > 0) this.dolly(this._pinch.dist / now.dist);
        this.pan(now.x - this._pinch.x, now.y - this._pinch.y);
      }
      this._pinch = now;
    } else if (this._mode === 'pan') {
      this.pan(dx, dy);
    } else {
      this.rotate(turn(dx), turn(dy));
    }
  }

  #up(e) {
    this.domElement.releasePointerCapture?.(e.pointerId);
    this._pointers.delete(e.pointerId);
    if (this._pointers.size < 2) this._pinch = null;
    if (this._pointers.size === 0) { this._mode = null; this.dispatchEvent({ type: 'end' }); }
  }

  #wheel(e) {
    if (!this.enabled) return;
    e.preventDefault();
    const step = Math.min(Math.abs(e.deltaY), 120) / 120;   // one notch ≈ 1
    this.dolly(Math.pow(0.95, -Math.sign(e.deltaY) * step * this.zoomSpeed * 2));
  }

  #pinchState() {
    const [a, b] = [...this._pointers.values()];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dist: Math.hypot(a.x - b.x, a.y - b.y) };
  }
}
