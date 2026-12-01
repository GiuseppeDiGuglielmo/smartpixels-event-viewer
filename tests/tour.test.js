import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOUR_DURATION, TOUR_SCENES, TOUR_CAPTIONS, BARREL_TIMES, sceneAt, fadeAt, captionAt, overlayAzimuths, revealAt,
  othersOpacityAt, barrelProgressAt, orbitDirection, barrelCameraAt, threeDAt, twoDAt, blendWindow, pickFeatured,
  tourOptions, ease,
} from '../src/tour.js';

const times = (step = 0.05) => Array.from({ length: Math.round(TOUR_DURATION / step) + 1 }, (_, i) => i * step);
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('tour scenes run barrel → 3D → 2D, contiguous, covering the whole tour', () => {
  assert.deepEqual(TOUR_SCENES.map((s) => s.view), ['barrel', '3d', '2d']);
  assert.equal(TOUR_SCENES[0].from, 0);
  assert.equal(TOUR_SCENES.at(-1).to, TOUR_DURATION);
  for (let i = 1; i < TOUR_SCENES.length; i++) assert.equal(TOUR_SCENES[i].from, TOUR_SCENES[i - 1].to);
  assert.equal(sceneAt(-5).view, 'barrel');
  assert.equal(sceneAt(17.49).view, 'barrel');
  assert.equal(sceneAt(17.5).view, '3d');
  assert.equal(sceneAt(27.5).view, '2d');
  assert.equal(sceneAt(TOUR_DURATION).view, '2d');
  assert.equal(sceneAt(1e6).view, '2d');
});

test('each view switch happens under a full fade to black, and the picture is clear in between', () => {
  for (const s of TOUR_SCENES.slice(1)) assert.equal(fadeAt(s.from), 1);
  assert.equal(fadeAt(0), 1);
  for (const t of [3, 8, 14, 22, 30]) assert.equal(fadeAt(t), 0);
  // No title card: the tour ends by fading the map to black.
  assert.equal(fadeAt(35), 0);
  assert.equal(fadeAt(TOUR_DURATION), 1);
  for (const t of times()) assert.ok(fadeAt(t) >= 0 && fadeAt(t) <= 1);
});

test('captions do not overlap, fade in and out, and none spans a view switch', () => {
  for (let i = 1; i < TOUR_CAPTIONS.length; i++) assert.ok(TOUR_CAPTIONS[i].from >= TOUR_CAPTIONS[i - 1].to);
  for (const c of TOUR_CAPTIONS) {
    assert.equal(sceneAt(c.from).view, sceneAt(c.to - 1e-6).view, c.title);
  }
  assert.equal(captionAt(0), null);
  assert.equal(captionAt(12.1), null);
  assert.equal(captionAt(TOUR_DURATION), null);
  const mid = captionAt(8);
  assert.equal(mid.title, 'The pixel barrel');
  assert.equal(mid.opacity, 1);
  assert.ok(captionAt(1.1).opacity < 1);
  // No big title card: every caption is a view's heading.
  assert.ok(!TOUR_CAPTIONS.some((c) => c.title === 'SmartPixels Event Viewer'));
  for (const c of TOUR_CAPTIONS) assert.ok(c.to <= TOUR_DURATION - 0.6, c.title); // gone before the final fade
  for (const t of times()) {
    const c = captionAt(t);
    if (c) assert.ok(c.opacity >= 0 && c.opacity <= 1);
  }
});

test('the featured event stays at φ = 0 and the others are spread evenly around the beam', () => {
  assert.deepEqual(overlayAzimuths(1), [0]);
  assert.deepEqual(overlayAzimuths(0), []);
  const phis = overlayAzimuths(8);
  assert.equal(phis.length, 8);
  assert.equal(phis[0], 0);
  for (let i = 1; i < 8; i++) assert.ok(close(phis[i] - phis[i - 1], Math.PI / 4));
  assert.ok(phis.every((p) => p >= 0 && p < 2 * Math.PI));
});

test('tracks grow one after another, monotonically, and all arrive before the fly-in', () => {
  const n = 8;
  for (let i = 0; i < n; i++) {
    assert.equal(revealAt(0, i, n), 0);
    assert.equal(revealAt(BARREL_TIMES.flyStart, i, n), 1);
    let last = 0;
    for (const t of times()) {
      const r = revealAt(t, i, n);
      assert.ok(r >= last - 1e-12 && r <= 1);
      last = r;
    }
  }
  // The featured track (0) starts first.
  const start = (i) => times(0.01).find((t) => revealAt(t, i, n) > 0);
  for (let i = 1; i < n; i++) assert.ok(start(i) > start(i - 1));
  assert.equal(revealAt(5, 0, 1), 1); // one event: no division by zero
});

test('the other tracks fade during the fly-in, and the particle runs into the sensor as the camera lands', () => {
  assert.equal(othersOpacityAt(10), 1);
  assert.ok(othersOpacityAt(17) < 0.3 && othersOpacityAt(17) > 0);
  assert.equal(barrelProgressAt(BARREL_TIMES.particleStart), 0);
  assert.equal(barrelProgressAt(BARREL_TIMES.flyEnd), 1);
});

test('the orbit is one smooth turn and never looks straight down the up axis', () => {
  const a = orbitDirection(0);
  const b = orbitDirection(BARREL_TIMES.orbitEnd);
  a.forEach((v, i) => assert.ok(close(v, b[i], 1e-9)));
  for (const t of times(0.02)) {
    const d = orbitDirection(Math.min(t, BARREL_TIMES.orbitEnd));
    assert.ok(close(Math.hypot(...d), 1, 1e-12));
    assert.ok(Math.abs(d[1]) < 0.99, `t = ${t}`);
  }
});

test('barrel camera: overview during the orbit, close-up after the fly-in, the distance only shrinks', () => {
  const overview = { target: [0, 0, 0], distance: 900 };
  const sensor = { target: [120, 30, 2], direction: [-0.35, -0.8, 0.5], distance: 7.5 };
  const before = barrelCameraAt(BARREL_TIMES.flyStart, overview, sensor);
  assert.deepEqual(before.target, [0, 0, 0]);
  assert.ok(close(before.distance, 900, 1e-9));
  const after = barrelCameraAt(BARREL_TIMES.flyEnd, overview, sensor);
  after.target.forEach((v, i) => assert.ok(close(v, sensor.target[i], 1e-9)));
  assert.ok(close(after.distance, 7.5, 1e-9));
  const unit = Math.hypot(...sensor.direction);
  after.direction.forEach((v, i) => assert.ok(close(v, sensor.direction[i] / unit, 1e-9)));
  let last = Infinity;
  for (let t = BARREL_TIMES.flyStart; t <= BARREL_TIMES.flyEnd; t += 0.05) {
    const pose = barrelCameraAt(t, overview, sensor);
    assert.ok(pose.distance <= last + 1e-9);
    assert.ok(close(Math.hypot(...pose.direction), 1, 1e-12));
    last = pose.distance;
  }
});

test('3D and 2D parts: the particle crosses the whole track, and the map ends framed on the track', () => {
  assert.equal(threeDAt(17.5).progress, 0);
  assert.equal(threeDAt(26).progress, 1);
  assert.equal(twoDAt(28).progress, 0);
  assert.equal(twoDAt(34).progress, 1);
  assert.equal(twoDAt(27.5).zoom, 0);
  assert.equal(twoDAt(33).zoom, 1);
  for (const t of times()) {
    const d = threeDAt(t);
    assert.ok(d.zoomFactor > 0 && d.elevation > 0 && d.elevation < 89);
  }
});

test('window blend, easing, featured pick and URL options', () => {
  const a = { x0: -1200, x1: 1200, y0: -1200, y1: 1200 };
  const b = { x0: -100, x1: 300, y0: -50, y1: 50 };
  assert.deepEqual(blendWindow(a, b, 0), a);
  assert.deepEqual(blendWindow(a, b, 1), b);
  assert.deepEqual(blendWindow(a, b, 0.5), { x0: -650, x1: 750, y0: -625, y1: 625 });
  assert.equal(ease(0), 0);
  assert.equal(ease(1), 1);
  assert.equal(ease(0.5), 0.5);
  assert.equal(ease(-1), 0);
  assert.equal(pickFeatured([3, 9, 9, 2]), 1);
  assert.equal(pickFeatured([0]), 0);
  assert.deepEqual(tourOptions('?tour&events=3, 5,x,5,8&featured=5'), { events: [3, 5, 8], featured: 5 });
  assert.deepEqual(tourOptions('?tour'), { events: null, featured: null });
  assert.deepEqual(tourOptions('?featured=-2'), { events: null, featured: null });
});

test('captions and footnotes quote the constants that are drawn', async () => {
  const { BARREL } = await import('../src/barrel.js');
  const { SENSOR } = await import('../src/geometry.js');
  const { TOUR_DISPLAY, footnoteFor } = await import('../src/tour.js');
  const text = TOUR_CAPTIONS.map((c) => captionAt(c.from + 1, { slices: 20 }).subtitle).join(' | ');
  assert.ok(text.includes(`R = ${BARREL.radius / 1000} mm`));
  assert.ok(text.includes(`L = ${(2 * BARREL.halfLength) / 1000} mm`));
  assert.ok(text.includes(`${BARREL.field} T`));
  assert.ok(text.includes(`${SENSOR.pixelsX} × ${SENSOR.pixelsY} pixels of ${SENSOR.pitchX} × ${SENSOR.pitchY} µm`));
  assert.ok(text.includes(`${SENSOR.thickness} µm thick`));
  assert.ok(!/curls/.test(text));
  // The number of time slices comes from the event, not a literal.
  assert.ok(text.includes('over 20 time slices'));
  assert.ok(captionAt(20, { slices: 7 }).subtitle.includes('over 7 time slices'));
  assert.ok(captionAt(20).subtitle.includes('over its time slices'));
  assert.ok(footnoteFor('3d', { slices: 20 }).includes('20 time slices (200 ps each)'));
  assert.ok(!/\d+ time slices/.test(footnoteFor('3d')));
  assert.ok(footnoteFor('3d').includes(`×${TOUR_DISPLAY.zStretch}`));
  assert.ok(footnoteFor('3d').includes('paced with the particle for display'));
  assert.ok(footnoteFor('barrel').includes('Independent'));
  assert.ok(footnoteFor('barrel').includes('azimuths spread for display'));
  assert.ok(footnoteFor('barrel').includes('helices'));
  assert.ok(!footnoteFor('barrel', { helices: false }).includes('helices'));
  assert.equal(TOUR_DISPLAY.lockCharge, true); // the 3D footnote's "paced with the particle" depends on it
});
