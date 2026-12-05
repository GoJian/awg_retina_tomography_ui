// ============================================================================
//  free-orbit-controls.test.js — the unconstrained orbit controls: turns about
//  the camera's own axes with no polar clamp, damping, auto-rotate, dolly,
//  pan, change events and the OrbitControls-style read-outs.
// ============================================================================

import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { FreeOrbitControls } from '../../core/free-orbit-controls.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} !~ ${b}`);
function rig({ damping = false } = {}) {
  const cam = new THREE.PerspectiveCamera(50, 1, 0.1, 1000);
  cam.position.set(0, 0, 10);
  const c = new FreeOrbitControls(cam);
  c.enableDamping = damping;
  return { cam, c };
}

describe('FreeOrbitControls', () => {
  test('starts on +z looking at the target, with OrbitControls-style read-outs', () => {
    const { c } = rig();
    near(c.getDistance(), 10);
    near(c.getAzimuthalAngle(), 0);
    near(c.getPolarAngle(), Math.PI / 2);
  });

  test('a vertical turn goes over the top and keeps going: no pole clamp', () => {
    const { cam, c } = rig();
    c.rotate(0, Math.PI * 0.75); c.update();      // 135° up: past the pole
    assert.ok(cam.up.y < 0, 'camera is upside down, i.e. over the top');
    near(c.getDistance(), 10);
    c.rotate(0, Math.PI * 1.25); c.update();      // complete 360°
    near(cam.position.x, 0); near(cam.position.y, 0); near(cam.position.z, 10);
    near(cam.up.y, 1);
  });

  test('a horizontal drag turns about the camera\'s up (model turns with the drag)', () => {
    const { cam, c } = rig();
    c.rotate(Math.PI / 2, 0); c.update();
    near(cam.position.x, -10);
    near(cam.position.z, 0);
  });

  test('fires change only when the camera moves', () => {
    const { c } = rig();
    let n = 0; c.addEventListener('change', () => { n++; });
    c.update(); assert.equal(n, 0);
    c.rotate(0.1, 0); c.update(); assert.equal(n, 1);
  });

  test('damping spreads a turn over frames and settles', () => {
    const { c } = rig({ damping: true });
    c.dampingFactor = 0.1;
    c.rotate(1, 0);
    c.update();
    near(c.getAzimuthalAngle(), -0.1);
    for (let i = 0; i < 400; i++) c.update();
    near(c.getAzimuthalAngle(), -1, 1e-4);
  });

  test('auto-rotate turns a little each update', () => {
    const { c } = rig();
    c.autoRotate = true; c.autoRotateSpeed = 2;
    c.update();
    near(c.getAzimuthalAngle(), -(2 * Math.PI) / 60 / 60 * 2);
  });

  test('dolly scales the distance within its limits; pan moves target and camera together', () => {
    const { cam, c } = rig();
    c.maxDistance = 15;
    c.dolly(2); c.update(); near(c.getDistance(), 15);
    c.dolly(0.5); c.update(); near(c.getDistance(), 7.5);
    const before = cam.position.clone();
    c.pan(10, 0); c.update();
    assert.ok(c.target.x < 0, 'dragging right moves the scene right: the target moves left');
    near(cam.position.x - before.x, c.target.x);
    near(c.getDistance(), 7.5);
  });
});
