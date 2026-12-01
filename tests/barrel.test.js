import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { SENSOR, traceParticle } from '../src/geometry.js';
import { decodeIndex, truthToParticle } from '../src/pixelav.js';
import {
  BARREL, BARREL_SENSOR, localToBarrel, localDirToBarrel, barrelTrack, barrelPlacement, barrelPointAtProgress,
  pointOnHelix, bendingRadius,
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
  assert.equal(BARREL.luminousHalf, 500, '1 × 1 × 1 mm cube at the centre');
  const inside = barrelTrack(through(5, 0), { alongBeam: 'x', z: 150400 }); // vertex at 150400 − 150000 = 400 µm
  close(inside.vertex.x, 400, 1e-4);
  assert.equal(inside.inLuminousRegion, true, 'within the cube');
  const outside = barrelTrack(through(5, 0), { alongBeam: 'x', z: 150600 }); // +0.6 mm
  assert.equal(outside.inLuminousRegion, false);
  // a 45° tangential slope misses the axis by R/√2 ≈ 21 mm: vertex z is 0 but it is outside the cube across the beam
  const tilted = barrelTrack(through(0, 1), { alongBeam: 'x', z: 0 });
  close(tilted.impactParameter, BARREL.radius / Math.SQRT2, 1e-6);
  assert.equal(tilted.inLuminousRegion, false, 'the cube is judged in all three dimensions');
  // a small transverse miss inside the cube: tangential slope giving a 0.3 mm miss
  const slight = barrelTrack({ ...through(0, 0), y0: 300, thetaY: 0 }, { alongBeam: 'x', z: 0, offset: 0 });
  close(slight.impactParameter, 300, 1e-6);
  assert.equal(slight.inLuminousRegion, true);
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
  const placement = { alongBeam: 'x', z: 198800, offset: 700 };
  const t = barrelTrack(params, placement);
  const trace = traceParticle(params);
  assert.deepEqual(t.top, localToBarrel(trace.top, placement));
  assert.deepEqual(t.exit, localToBarrel(trace.bottom, placement));
  const a = { x: t.top.x - t.vertex.x, y: t.top.y - t.vertex.y, z: t.top.z - t.vertex.z };
  const b = { x: t.exit.x - t.vertex.x, y: t.exit.y - t.vertex.y, z: t.exit.z - t.vertex.z };
  const c = cross(a, b);
  assert.ok(Math.hypot(c.x, c.y, c.z) < 1e-6 * Math.hypot(a.x, a.y, a.z) * Math.hypot(b.x, b.y, b.z), 'collinear');
});

test('animation: vertex at 0, top at the geometry.js entry progress, exit at 1', () => {
  const t = barrelTrack(through(5, 0.5), { alongBeam: 'x', z: 198800 });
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

test('along the beam: the sensor is placed so the vertex is at z = 0, on the side the track travels to', () => {
  // closest approach along a track with tangential slope 0.01 (0.3 mm miss, inside the cube): Δz = tanX·R/(1 + tanY²)
  const dz = (3 * BARREL.radius) / (1 + 0.01 ** 2);
  const forward = barrelTrack(through(3, 0.01)); // +z travel (cot α < 0)
  const backward = barrelTrack(through(-3, 0.01)); // −z travel (cot α > 0)
  close(forward.placement.z, dz, 1e-6);
  close(backward.placement.z, -dz, 1e-6);
  for (const t of [forward, backward]) {
    close(t.vertex.x, 0, 1e-6, 'vertex at the centre');
    assert.equal(t.inLuminousRegion, true);
  }
  close(barrelTrack(through(0, 0)).placement.z, 0, 1e-9); // radial track: sensor at the middle of the barrel
});

test('along the beam: the 518 mm barrel holds every crossing up to |cot θ| = 259/30 with the vertex at 0; beyond, the sensor is clamped', () => {
  const { maxZ } = BARREL_SENSOR;
  assert.equal(BARREL.halfLength, 259000, 'L = 518 mm');
  assert.equal(maxZ, BARREL.halfLength + SENSOR.halfX, 'the sensor may overhang the end by half its width');
  const edge = barrelTrack(through(8.63, 0)); // the dataset's largest cot θ is 8.632
  close(edge.vertex.x, 0, 1e-6);
  assert.ok(Math.abs(edge.top.x) <= BARREL.halfLength && edge.inLuminousRegion);
  const beyond = barrelTrack(through(9, 0)); // not in the dataset: would cross at 270 mm
  assert.equal(beyond.placement.z, maxZ);
  close(beyond.vertex.x, maxZ - 9 * BARREL.radius, 1e-4); // −9.8 mm
  assert.equal(beyond.inLuminousRegion, false);
  assert.equal(barrelTrack(through(-9, 0)).placement.z, -maxZ);
  // alongBeam y: the beam component comes from the y slope instead (local y → barrel x)
  close(barrelPlacement(through(0, 2), { alongBeam: 'y', maxZ }).z, 2 * BARREL.radius, 1e-6);
  close(barrelPlacement(through(0, -2), { alongBeam: 'y', maxZ }).z, -2 * BARREL.radius, 1e-6);
});

test('around the module: y-local (mm) offsets the sensor in r-φ; a track from the beam axis then has zero impact parameter', () => {
  const u = 6200; // µm
  const withEvent = (params, yLocalMm) => ({ ...params, event: { truth: { 'y-local': yLocalMm } } });
  const radial = through(1.5, u / BARREL.radius); // from the axis to the module point at offset u: tangential slope u/R
  const t = barrelTrack(withEvent(radial, u / 1000));
  assert.equal(t.placement.offset, u);
  close(t.top.z, u, 1e-9, 'enters at the offset (local y = 0)');
  close(t.top.y, BARREL.radius, 1e-9, 'module plane tangent at R');
  close(t.impactParameter, 0, 1e-6);
  close(t.vertex.x, 0, 1e-6);
  // the opposite sign misses the axis by about 2u
  const wrong = barrelTrack(withEvent(radial, -u / 1000));
  close(wrong.impactParameter, (2 * u) / Math.hypot(1, u / BARREL.radius), 1e-6);
  // y-local marks where the track crosses, not the sensor centre: an entry 800 µm off centre moves the sensor the other way
  const offCentre = { ...radial, y0: radial.y0 + 800 };
  const o = barrelTrack(withEvent(offCentre, u / 1000));
  close(o.placement.offset, u - 800, 1e-9);
  close(o.top.z, u, 1e-9);
  close(o.impactParameter, 0, 1e-6);
  // alongBeam y: the tangential axis is the image of local −x; the crossing still lands at y-local
  const yTrack = barrelTrack(withEvent({ ...through(0, 1.5), x0: -300 }, u / 1000), barrelPlacement(withEvent({ ...through(0, 1.5), x0: -300 }, u / 1000), { alongBeam: 'y', maxZ: BARREL_SENSOR.maxZ }));
  close(yTrack.top.z, u, 1e-9);
  // no event (or no y-local): the sensor sits at the tangent point
  assert.equal(barrelPlacement(through(1, 0)).offset, 0);
  assert.equal(barrelPlacement({ ...through(1, 0), event: { truth: {} } }).offset, 0);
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

test('real PixelAV events: the helix from pT passes the beam axis; a straight line misses it by the sagitta r²·0.3B/(2|pT|)', () => {
  const fix = fileURLToPath(new URL('./fixtures/pixelav/', import.meta.url));
  const manifest = JSON.parse(readFileSync(`${fix}manifest.json`, 'utf8'));
  const buf = readFileSync(`${fix}test/part.0.index.bin`);
  const index = decodeIndex(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), manifest.truthColumns);
  assert.ok(index.nEvents >= 6);
  for (let i = 0; i < index.nEvents; i++) {
    const truth = index.truthOf(i);
    const t = barrelTrack({ ...truthToParticle(truth), event: { truth } });
    assert.ok(t.helix, `event ${i}: pT gives a helix`);
    close(t.top.z, truth['y-local'] * 1000, 1e-6, `event ${i}: crosses the module at y-local`);
    assert.ok(t.impactParameter < 1, `event ${i}: helix passes the axis within 1 µm (${t.impactParameter})`);
    close(t.vertex.x, 0, 1e-6, `event ${i}: vertex at z = 0`);
    assert.ok(Math.abs(t.top.x) <= BARREL.halfLength, `event ${i}: crosses within the 518 mm barrel`);
    // the same event with no pT: straight line, missing the axis by the helix sagitta
    const straight = barrelTrack({ ...truthToParticle(truth), event: { truth: { ...truth, pt: Number.NaN } } });
    assert.equal(straight.helix, null);
    const r = Math.hypot(BARREL.radius, truth['y-local'] * 1000); // µm
    close(straight.impactParameter, (r * r * 0.3 * BARREL.field) / (2 * Math.abs(truth.pt) * 1e6), 2, `event ${i}: straight miss vs sagitta (µm)`);
  }
});

test('helix: radius |pT|/(0.3·B), ends on the top crossing with the PixelAV direction, starts on the beam axis', () => {
  const R = BARREL.radius;
  const deg2 = (a) => (Math.atan(a) * 180) / Math.PI;
  // An event built from the exact relation the dataset follows (see OPEN_DECISIONS §5).
  const make = (u, pt, tanX) => {
    const r = Math.hypot(R, u);
    const cotBeta = -Math.tan(Math.atan(u / R) - Math.asin((r / 1e6) * 0.3 * BARREL.field / (2 * pt)));
    const tanY = -cotBeta;
    return { x0: -600 * tanX, y0: -600 * tanY, z0: 600, thetaX: deg2(tanX), thetaY: deg2(tanY), event: { truth: { 'y-local': u / 1000, pt } } };
  };
  for (const [u, pt, tanX] of [[6200, 0.4, -2], [-3000, -0.05, 4], [0, 2, 0.5], [8000, -0.031, -8]]) {
    const t = barrelTrack(make(u, pt, tanX));
    const h = t.helix;
    close(h.radius, bendingRadius(pt), 1e-9);
    close(bendingRadius(1), 1e6 / (0.3 * 3.8), 1e-6, '1 GeV: 0.877 m');
    assert.ok(t.impactParameter < 1e-3, `starts on the axis (${t.impactParameter} µm) for pT ${pt}`);
    close(t.vertex.x, 0, 1e-6);
    const end = pointOnHelix(h, 1);
    for (const k of ['x', 'y', 'z']) close(end[k], t.top[k], 1e-6, `ends on the top crossing ${k}`);
    // every sample lies on the circle, and the beam coordinate grows linearly with the turn
    for (const f of [0.1, 0.5, 0.9]) {
      const q = pointOnHelix(h, f);
      close(Math.hypot(q.y - h.centre.y, q.z - h.centre.z), h.radius, 1e-6);
      close(q.x, h.x0 + f * (t.top.x - h.x0), 1e-6);
    }
    // tangent at the top crossing = the PixelAV direction (transverse part)
    const a = pointOnHelix(h, 1 - 1e-7);
    const dir = localDirToBarrel({ x: Math.tan((make(u, pt, tanX).thetaX * Math.PI) / 180), y: Math.tan((make(u, pt, tanX).thetaY * Math.PI) / 180), z: -1 }, t.placement);
    const along = Math.hypot(t.top.y - a.y, t.top.z - a.z);
    close((t.top.y - a.y) / along, dir.y / Math.hypot(dir.y, dir.z), 1e-5, 'tangent y');
    close((t.top.z - a.z) / along, dir.z / Math.hypot(dir.y, dir.z), 1e-5, 'tangent z');
    assert.ok(t.helix.turn > 0 && t.helix.turn < Math.PI, 'less than half a turn from the axis to R');
    // the opposite charge bends the other way and misses the axis
    const flipped = barrelTrack({ ...make(u, pt, tanX), event: { truth: { 'y-local': u / 1000, pt: -pt } } });
    assert.ok(flipped.impactParameter > 100, `opposite charge misses (${flipped.impactParameter} µm)`);
    // animation follows the helix and is continuous at the top crossing
    close(Math.hypot(barrelPointAtProgress(t, t.enter / 2).y - h.centre.y, barrelPointAtProgress(t, t.enter / 2).z - h.centre.z), h.radius, 1e-6);
    assert.deepEqual(barrelPointAtProgress(t, t.enter), t.top);
    assert.deepEqual(barrelPointAtProgress(t, 0), t.vertex);
    assert.ok(t.flightLength > Math.hypot(t.top.x - t.vertex.x, t.top.y - t.vertex.y, t.top.z - t.vertex.z) - 1e-6, 'arc is at least the chord');
  }
});

test('helix edge cases: straight fallback for no/absurd pT and for inward tracks; exact flight length; clamped placement', () => {
  const withTruth = (params, truth) => ({ ...params, event: { truth } });
  const base = through(-3, 0.05);
  for (const pt of [0, -0, Number.NaN, Infinity, 'x', 1e5]) {
    assert.equal(barrelTrack(withTruth(base, { 'y-local': 1, pt })).helix, null, `pT ${pt}: straight`);
  }
  // moving inward at the crossing (tangential slope −5 at y-local 8 mm): a helix would loop almost a full turn
  const inward = barrelTrack(withTruth(through(0, -5), { 'y-local': 8, pt: 1 }));
  assert.equal(inward.helix, null);
  // flight length = ρ · turn · √(1 + beam advance per transverse length²)
  const t = barrelTrack(withTruth(through(-3, 0.05), { 'y-local': 2, pt: 0.2 }));
  const h = t.helix;
  close(t.flightLength, h.radius * h.turn * Math.hypot(1, h.beamPerArc), 1e-6);
  let arc = 0;
  for (let i = 0, prev = pointOnHelix(h, 0); i < 2000; i++) {
    const q = pointOnHelix(h, (i + 1) / 2000);
    arc += Math.hypot(q.x - prev.x, q.y - prev.y, q.z - prev.z);
    prev = q;
  }
  close(t.flightLength, arc, 1e-6 * arc, 'numeric arc length');
  // steep enough to clamp (not in the dataset): the sensor at the barrel end, the helix vertex past the centre
  const steep = barrelTrack(withTruth(through(-9, 0.05), { 'y-local': 2, pt: 0.2 }));
  assert.equal(steep.placement.z, -BARREL_SENSOR.maxZ, 'tan θX = −9 travels toward −z');
  assert.ok(steep.helix && steep.vertex.x > 0, 'vertex on the other side of the centre');
});

test('scripts/check-barrel.mjs recomputes the barrel conventions on the example events and passes', async () => {
  const { spawnSync } = await import('node:child_process');
  const script = fileURLToPath(new URL('../scripts/check-barrel.mjs', import.meta.url));
  const r = spawnSync(process.execPath, [script, '--sample', '--json'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const out = JSON.parse(r.stdout);
  assert.equal(out.events, 6);
  // The statistical checks (correlations, reaching the end, uniformity) need the full dataset: skipped, not passed.
  const skipped = out.checks.filter((c) => c.status === 'skip').map((c) => c.n);
  assert.deepEqual(skipped, [1, 2, 9, 12]);
  assert.ok(out.checks.length === 12 && out.checks.every((c) => c.status === 'ok' || c.status === 'skip'));
  // The fit is sensitive: R off by 0.1 mm or B by 0.01 T is far worse than the nominal residual.
  const nominal = out.checks.find((c) => c.n === 3).value;
  assert.ok(out.fitSensitivity.every((v) => v.rms > 50 * nominal));
});
