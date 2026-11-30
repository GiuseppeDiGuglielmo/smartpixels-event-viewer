import test from 'node:test';
import assert from 'node:assert/strict';
import { SENSOR, traceParticle } from '../src/geometry.js';
import {
  BARREL, BARREL_SENSOR, localToBarrel, localDirToBarrel, barrelTrack, barrelPlacement, barrelPointAtProgress,
} from '../src/barrel.js';

const deg = (slope) => (Math.atan(slope) * 180) / Math.PI;
const close = (a, b, tol = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} vs ${b}`);
const X = { alongBeam: 'x', z: 200000 };
const Y = { alongBeam: 'y', z: 200000 };
const cross = (a, b) => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });

/** A track that crosses the top surface at local (0, 0) with the given slopes, starting z0 = 600 µm up. */
const through = (tanX, tanY) => ({ x0: -600 * tanX, y0: -600 * tanY, z0: 600, thetaX: deg(tanX), thetaY: deg(tanY) });

test('the drawing: a track with cot α = −10 starts 300 mm upstream of the sensor, on the beam axis', () => {
  const t = barrelTrack(through(10, 0), X);
  close(t.vertex.x, 200000 - 300000, 1e-4, 'vertex z');
  close(t.vertex.y, 0, 1e-6, 'vertex radial');
  close(t.vertex.z, 0, 1e-6, 'vertex tangential');
  close(t.impactParameter, 0, 1e-6);
  assert.equal(t.vertexBehind, true);
  close(t.top.x, 200000, 1e-9);
  close(t.top.y, BARREL.radius, 1e-9);
  // the track moves outward in radius and toward +z, as in the picture
  assert.ok(t.exit.y > t.top.y && t.top.y > t.vertex.y);
  assert.ok(t.exit.x > t.top.x);
});

test('luminous region: only the vertex z decides inLuminousRegion; the impact parameter is just reported', () => {
  const inside = barrelTrack(through(5, 0), BARREL_SENSOR); // vertex at 198800 − 150000 = 48800
  close(inside.vertex.x, BARREL_SENSOR.z - 5 * BARREL.radius, 1e-4);
  assert.equal(inside.inLuminousRegion, true);
  const outside = barrelTrack(through(10, 0), { alongBeam: 'x', z: 150000 }); // −150 mm
  assert.equal(outside.inLuminousRegion, false);
  // a 45° tangential slope misses the axis by R/√2 ≈ 21 mm; z = sensor z is inside the ±200 mm barrel but beyond ±100 mm
  const tilted = barrelTrack(through(0, 1), { alongBeam: 'x', z: 50000 });
  close(tilted.impactParameter, BARREL.radius / Math.SQRT2, 1e-6);
  assert.equal(tilted.inLuminousRegion, true, 'z = 50 mm, whatever the transverse miss');
});

test('tangential slope: closest approach to the beam axis for a 45° track', () => {
  const t = barrelTrack(through(0, 1), X);
  close(t.vertex.x, 200000, 1e-9);
  close(t.vertex.y, BARREL.radius / 2, 1e-6);
  close(t.vertex.z, -BARREL.radius / 2, 1e-6);
});

test('alongBeam y swaps the roles of the two slopes', () => {
  const a = barrelTrack(through(10, 0), X);
  const b = barrelTrack(through(0, 10), Y);
  close(a.vertex.x, b.vertex.x, 1e-6);
  close(a.vertex.y, b.vertex.y, 1e-6);
  close(a.vertex.z, b.vertex.z, 1e-6);
});

test('the sensor → barrel map is a proper rotation; the top face looks at the beam axis', () => {
  const same = (u, v, msg) => { for (const k of ['x', 'y', 'z']) close(u[k], v[k], 1e-12, `${msg} ${k}`); };
  for (const placement of [X, Y]) {
    const ex = localDirToBarrel({ x: 1, y: 0, z: 0 }, placement);
    const ey = localDirToBarrel({ x: 0, y: 1, z: 0 }, placement);
    const ez = localDirToBarrel({ x: 0, y: 0, z: 1 }, placement);
    same(cross(ex, ey), ez, `${placement.alongBeam}: ex × ey = ez (no mirroring)`);
    same(ez, { x: 0, y: -1, z: 0 }, 'local +z points toward the axis');
    same(localToBarrel({ x: 0, y: 0, z: 0 }, placement), { x: placement.z, y: BARREL.radius, z: 0 }, 'origin');
  }
  same(localDirToBarrel({ x: 1, y: 0, z: 0 }, X), { x: 1, y: 0, z: 0 }, 'x along beam');
  same(localDirToBarrel({ x: 1, y: 0, z: 0 }, Y), { x: 0, y: 0, z: -1 }, 'x tangential when y is along the beam');
  same(localDirToBarrel({ x: 0, y: 1, z: 0 }, Y), { x: 1, y: 0, z: 0 }, 'y along beam');
});

test('silicon lies radially outside the top surface; the sensor footprint stays 2400 × 2400 µm', () => {
  const corners = [-1, 1].flatMap((sx) => [-1, 1].map((sy) => localToBarrel({ x: sx * SENSOR.halfX, y: sy * SENSOR.halfY, z: 0 }, X)));
  const xs = corners.map((c) => c.x); const zs = corners.map((c) => c.z);
  close(Math.max(...xs) - Math.min(...xs), 2400, 1e-9);
  close(Math.max(...zs) - Math.min(...zs), 2400, 1e-9);
  close(localToBarrel({ x: 0, y: 0, z: SENSOR.zBottom }, X).y, BARREL.radius + 100, 1e-9);
});

test('barrel positions lie on one straight line and match the local crossings', () => {
  const params = { x0: -620, y0: 125, z0: 600, thetaX: 28, thetaY: -8 };
  const t = barrelTrack(params, BARREL_SENSOR);
  const trace = traceParticle(params);
  assert.deepEqual(t.top, localToBarrel(trace.top));
  assert.deepEqual(t.exit, localToBarrel(trace.bottom));
  const a = { x: t.top.x - t.vertex.x, y: t.top.y - t.vertex.y, z: t.top.z - t.vertex.z };
  const b = { x: t.exit.x - t.vertex.x, y: t.exit.y - t.vertex.y, z: t.exit.z - t.vertex.z };
  const c = cross(a, b);
  assert.ok(Math.hypot(c.x, c.y, c.z) < 1e-6 * Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z), 'collinear');
});

test('animation: vertex at 0, top at the geometry.js entry progress, exit at 1', () => {
  const t = barrelTrack(through(5, 0.5), BARREL_SENSOR);
  assert.deepEqual(barrelPointAtProgress(t, 0), t.vertex);
  const atEnter = barrelPointAtProgress(t, t.enter);
  for (const k of ['x', 'y', 'z']) close(atEnter[k], t.top[k], 1e-6);
  assert.deepEqual(barrelPointAtProgress(t, 1), t.exit);
  const half = barrelPointAtProgress(t, t.enter / 2);
  for (const k of ['x', 'y', 'z']) close(half[k], (t.vertex[k] + t.top[k]) / 2, 1e-6);
  assert.deepEqual(barrelPointAtProgress(t, -3), t.vertex);
  assert.deepEqual(barrelPointAtProgress(t, 7), t.exit);
  let prev = -Infinity;
  for (let p = 0; p <= 1.0001; p += 0.05) {
    const x = barrelPointAtProgress(t, p).x;
    assert.ok(x >= prev - 1e-9, 'moves monotonically along the beam for a +x track');
    prev = x;
  }
});

test('barrelTrack rejects a start below the sensor like traceParticle', () => {
  assert.throws(() => barrelTrack({ x0: 0, y0: 0, z0: -5, thetaX: 0, thetaY: 0 }), RangeError);
});

test('the sensor sits at the end the track is heading toward, so tracks move away from the interaction region', () => {
  const forward = barrelTrack(through(8, 0.02)); // +z travel (cot α < 0)
  const backward = barrelTrack(through(-8, 0.02)); // −z travel (cot α > 0)
  assert.equal(forward.placement.z, BARREL_SENSOR.z);
  assert.equal(backward.placement.z, -BARREL_SENSOR.z);
  // closest approach to the axis along a track with tangential slope 0.02: shift = tanX·R/(1 + tanY²)
  const shift = (8 * BARREL.radius) / (1 + 0.02 ** 2);
  close(forward.vertex.x, BARREL_SENSOR.z - shift, 1e-3);
  close(backward.vertex.x, -BARREL_SENSOR.z + shift, 1e-3);
  for (const t of [forward, backward]) {
    assert.ok(Math.abs(t.vertex.x) < Math.abs(t.top.x), 'the vertex is nearer the middle than the sensor');
    assert.equal(t.inLuminousRegion, true);
  }
  // alongBeam y: the beam component comes from the y slope instead
  assert.equal(barrelPlacement({ thetaX: 40, thetaY: -30 }, { alongBeam: 'y', z: 1000 }).z, -1000);
  assert.equal(barrelPlacement({ thetaX: -40, thetaY: 30 }, { alongBeam: 'y', z: 1000 }).z, 1000);
  assert.equal(barrelPlacement({ thetaX: 0, thetaY: 20 }).z, BARREL_SENSOR.z); // no beam component: +z end
});

test('alongBeam y: a slope along local x is tangential, with the sign fixed by the rotation', () => {
  // local x → −z_barrel, so direction per unit descent is (0, 1, −1): closest approach at s = −R/2
  const t = barrelTrack(through(1, 0), Y);
  close(t.vertex.x, 200000, 1e-9);
  close(t.vertex.y, BARREL.radius / 2, 1e-6);
  close(t.vertex.z, BARREL.radius / 2, 1e-6);
  const x = barrelTrack(through(1, 0), X); // same slope, x along the beam instead: moves along the beam
  assert.ok(x.vertex.x < 200000 && Math.abs(x.vertex.z) < 1e-9);
});

test('vertexBehind is false when the closest approach lies downstream of the sensor', () => {
  // enters at local y = +1000 µm with tan θY = −40: closest approach is past the top crossing
  const steep = barrelTrack({ x0: 0, y0: 1000 + 600 * 40, z0: 600, thetaX: 0, thetaY: deg(-40) }, X);
  assert.equal(steep.vertexBehind, false);
  assert.equal(barrelTrack(through(5, 0), X).vertexBehind, true);
});
