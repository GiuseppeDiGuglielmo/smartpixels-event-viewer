import test from 'node:test';
import assert from 'node:assert/strict';
import {
  TOUR_DURATION, TOUR_SCENES, TOUR_CAPTIONS, BARREL_TIMES, sceneAt, fadeAt, captionAt, overlayAzimuths, revealAt,
  othersOpacityAt, barrelProgressAt, orbitDirection, barrelCameraAt, threeDAt, twoDAt, blendWindow, pickFeatured,
  tourOptions, ease, pickTourEvents, tourContext,
} from '../src/tour.js';

const times = (step = 0.05) => Array.from({ length: Math.round(TOUR_DURATION / step) + 1 }, (_, i) => i * step);
const close = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

test('tour scenes run barrel → 3D → 2D, contiguous, covering the whole tour', () => {
  assert.deepEqual(TOUR_SCENES.map((s) => s.view), ['barrel', '3d', '2d']);
  assert.equal(TOUR_SCENES[0].from, 0);
  assert.equal(TOUR_SCENES.at(-1).to, TOUR_DURATION);
  for (let i = 1; i < TOUR_SCENES.length; i++) assert.equal(TOUR_SCENES[i].from, TOUR_SCENES[i - 1].to);
  assert.equal(sceneAt(-5).view, 'barrel');
  assert.equal(sceneAt(39.99).view, 'barrel');
  assert.equal(sceneAt(40).view, '3d');
  assert.equal(sceneAt(56).view, '2d');
  assert.equal(sceneAt(TOUR_DURATION).view, '2d');
  assert.equal(sceneAt(1e6).view, '2d');
});

test('each view switch happens under a full fade to black, and the picture is clear in between', () => {
  for (const s of TOUR_SCENES.slice(1)) assert.equal(fadeAt(s.from), 1);
  assert.equal(fadeAt(0), 1);
  for (const t of [3, 8, 14, 22, 30, 38, 45, 60]) assert.equal(fadeAt(t), 0);
  // Slow fades: half a second either side of a switch is still well covered.
  for (const s of TOUR_SCENES.slice(1)) assert.ok(fadeAt(s.from - 0.4) >= 0.4 && fadeAt(s.from + 0.4) >= 0.4);
  // No title card: the tour ends by fading the map to black.
  assert.equal(fadeAt(70), 0);
  assert.equal(fadeAt(TOUR_DURATION), 1);
  for (const t of times()) assert.ok(fadeAt(t) >= 0 && fadeAt(t) <= 1);
});

test('captions do not overlap, fade in and out, and none spans a view switch', () => {
  for (let i = 1; i < TOUR_CAPTIONS.length; i++) assert.ok(TOUR_CAPTIONS[i].from >= TOUR_CAPTIONS[i - 1].to);
  for (const c of TOUR_CAPTIONS) {
    assert.equal(sceneAt(c.from).view, sceneAt(c.to - 1e-6).view, c.title);
  }
  assert.equal(captionAt(0), null);
  assert.equal(captionAt(16.3), null);
  assert.equal(captionAt(TOUR_DURATION), null);
  const mid = captionAt(8);
  assert.equal(mid.title, 'The pixel barrel');
  assert.equal(mid.opacity, 1);
  assert.ok(captionAt(1.3).opacity < 1);
  // Readable: every caption stays at least 8 s.
  for (const c of TOUR_CAPTIONS) assert.ok(c.to - c.from >= 8, c.title);
  // No big title card: every caption is a view's heading.
  assert.ok(!TOUR_CAPTIONS.some((c) => c.title === 'SmartPixels Event Viewer'));
  for (const c of TOUR_CAPTIONS) assert.ok(fadeAt(c.to) < 1e-9, c.title); // gone before each fade to black
  for (const t of times()) {
    const c = captionAt(t);
    if (c) assert.ok(c.opacity >= 0 && c.opacity <= 1);
  }
});

test('notes pop up one after another under their caption, and fade out with it', () => {
  const ctx = { slices: 20, events: 10, minPt: 0.05, bothSigns: true };
  for (const c of TOUR_CAPTIONS) {
    assert.ok(c.notes.length >= 2, c.title);
    for (let i = 0; i < c.notes.length; i++) {
      const n = c.notes[i];
      assert.ok(n.at >= c.from + 1 && n.at <= c.to - 2.5, `${c.title}: a note needs time on screen`);
      if (i) assert.ok(n.at - c.notes[i - 1].at >= 2.5, `${c.title}: notes are spaced out`);
    }
    assert.equal(captionAt(c.notes[0].at - 0.01, ctx).notes.length, 0);
    const all = captionAt(c.to - 1, ctx);
    assert.equal(all.notes.length, c.notes.length, c.title);
    assert.ok(all.notes.every((n) => n.opacity === 1 && typeof n.text === 'string'));
    const leaving = captionAt(c.to - 0.2, ctx);
    assert.ok(leaving.notes.every((n) => n.opacity <= leaving.opacity + 1e-12));
  }
  // Notes about the events: their numbers come from the loaded events, and are left out when they do not apply.
  const endOn = TOUR_CAPTIONS.find((c) => c.title === 'Looking along the beam');
  const at = endOn.to - 1;
  const text = captionAt(at, ctx).notes.map((n) => n.text).join(' | ');
  assert.ok(text.includes('50 MeV → ρ = 43.86 mm'), text);
  assert.ok(text.includes('Opposite charges'));
  assert.equal(captionAt(at, { ...ctx, minPt: null, bothSigns: false }).notes.length, endOn.notes.length - 2);
  assert.ok(captionAt(5, ctx).notes[0].text.startsWith('10 PixelAV events'));
});

test('tour context: slices of the featured event, count, lowest |pT| and charge signs of all', () => {
  const ev = (pt) => ({ truth: { pt }, slices: new Array(20) });
  const all = [ev(-0.3), ev(0.08), ev(-0.12), ev(Number.NaN)];
  assert.deepEqual(tourContext(all[0], all), { slices: 20, events: 4, minPt: 0.08, bothSigns: true, helices: true, lowPt: false });
  assert.deepEqual(tourContext(all[0], [all[0], all[2]]), { slices: 20, events: 2, minPt: 0.12, bothSigns: false, helices: true, lowPt: false });
  // Only the tracks drawn as helices count; a straight one turns the bend wording off.
  const straight = tourContext(all[0], all, { bent: [true, false, true, true], lowPt: true });
  assert.deepEqual([straight.minPt, straight.bothSigns, straight.helices, straight.lowPt], [0.12, false, false, true]);
  assert.equal(tourContext(all[0], [ev(0)]).minPt, null);
  assert.ok(captionAt(19, { helices: false }).subtitle.includes('that have a pT'));
  assert.ok(captionAt(5, { events: 10, lowPt: true }).notes[0].text.startsWith('10 low-pT PixelAV events'));
  assert.equal(tourContext(null, []).minPt, null);
});

test('default events: low |pT| of both signs, interleaved, the lowest included', () => {
  const pt = Float64Array.from({ length: 200 }, (_, i) => (i % 2 ? 1 : -1) * (0.03 + 0.01 * ((i * 37) % 200)));
  const picked = pickTourEvents(pt, 10);
  assert.equal(picked.length, 10);
  assert.equal(new Set(picked).size, 10);
  picked.forEach((i, k) => assert.equal(Math.sign(pt[i]), k % 2 ? 1 : -1));
  const abs = (sign) => [...pt].filter((v) => Math.sign(v) === sign).map(Math.abs).sort((a, b) => a - b);
  for (const sign of [-1, 1]) {
    const sorted = abs(sign);
    const mine = picked.filter((i) => Math.sign(pt[i]) === sign).map((i) => Math.abs(pt[i]));
    assert.equal(Math.min(...mine), sorted[0]);
    assert.ok(Math.max(...mine) <= sorted[Math.ceil(sorted.length * 0.4) - 1]); // from the low-pT pool only
  }
  // One sign only: the other fills in.
  assert.equal(pickTourEvents(Float64Array.from({ length: 50 }, (_, i) => 0.1 + i), 6).length, 6);
  // Few events, or no pT column: the first ones.
  assert.deepEqual(pickTourEvents(Float64Array.of(0.1, -0.2, 0.3), 10), [0, 1, 2]);
  assert.deepEqual(pickTourEvents(null, 4, 100), [0, 1, 2, 3]);
  assert.deepEqual(pickTourEvents(null, 4, 2), [0, 1]);
  // Odd n, and too few signed pT values: topped up with the lowest unused indices.
  assert.equal(pickTourEvents(pt, 7).length, 7);
  const sparse = new Float64Array(50).fill(Number.NaN);
  sparse[20] = -0.1; sparse[30] = 0; sparse[40] = 0.2;
  assert.deepEqual(pickTourEvents(sparse, 5), [20, 40, 0, 1, 2]);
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
  assert.equal(othersOpacityAt(25), 1); // all tracks during the end-on look
  assert.ok(othersOpacityAt(39) < 0.3 && othersOpacityAt(39) > 0);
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

test('barrel camera: orbit, end-on look along the beam, then close-up; the fly-in distance only shrinks', () => {
  const overview = { target: [0, 0, 0], distance: 900 };
  const endOn = { target: [120, 0, 0], direction: [1, 0, 0], distance: 3000, fov: 1.5 };
  const sensor = { target: [120, 30, 2], direction: [-0.35, -0.8, 0.5], distance: 7.5 };
  const at = (t) => barrelCameraAt(t, overview, endOn, sensor);
  const same = (a, b, eps = 1e-9) => a.forEach((v, i) => assert.ok(close(v, b[i], eps), `${a} vs ${b}`));
  const T = BARREL_TIMES;
  for (const t of [0, 8, T.endOnStart]) {
    const pose = at(t);
    assert.deepEqual(pose.target, [0, 0, 0]);
    assert.ok(close(pose.distance, 900, 1e-9));
    assert.ok(close(pose.fov, 35, 1e-9));
  }
  // End-on: along the beam through the narrow lens, holding for several seconds.
  assert.ok(T.endOnEnd - T.endOnArrive >= 8);
  const arrived = at(T.endOnArrive);
  same(arrived.direction, [1, 0, 0]);
  same(arrived.target, endOn.target);
  assert.ok(close(arrived.fov, 1.5, 1e-9) && close(arrived.distance, 3000, 1e-6));
  const held = at(T.endOnEnd);
  same(held.direction, [1, 0, 0]);
  assert.ok(held.distance < 3000 && held.distance > 2500); // a slight push-in
  // The swing to end-on is a dolly zoom: the lens narrows smoothly, no jumps between frames.
  let prev = at(T.endOnStart);
  for (let t = T.endOnStart; t <= T.endOnArrive; t += 0.02) {
    const pose = at(t);
    assert.ok(pose.fov <= prev.fov + 1e-9 && pose.fov >= 1.5 - 1e-9);
    assert.ok(Math.abs(pose.distance / prev.distance - 1) < 0.05, `t = ${t}`);
    prev = pose;
  }
  const after = at(T.flyEnd);
  same(after.target, sensor.target);
  assert.ok(close(after.distance, 7.5, 1e-9));
  assert.ok(close(after.fov, 35, 1e-9));
  const unit = Math.hypot(...sensor.direction);
  same(after.direction, sensor.direction.map((v) => v / unit));
  let last = Infinity;
  for (let t = T.flyStart; t <= T.flyEnd; t += 0.05) {
    const pose = at(t);
    assert.ok(pose.distance <= last + 1e-9);
    assert.ok(close(Math.hypot(...pose.direction), 1, 1e-12));
    last = pose.distance;
  }
  assert.ok(T.flyEnd - T.flyStart >= 7); // slow enough to follow
  // Smooth at 30 fps through the whole barrel part: no jump in direction or in what is framed between frames.
  // (In a dolly zoom the distance moves fast while the picture barely changes: the frame is what the eye sees.)
  const framed = (p) => p.distance * Math.tan((p.fov * Math.PI) / 360);
  const angle = (a, b) => Math.acos(Math.min(1, a.reduce((s, v, i) => s + v * b[i], 0)));
  for (let k = 1; k <= 40 * 30; k++) {
    const p = at((k - 1) / 30);
    const q = at(k / 30);
    assert.ok(angle(p.direction, q.direction) < (3.2 * Math.PI) / 180, `turn at t = ${k / 30}`);
    assert.ok(Math.abs(Math.log(framed(q) / framed(p))) < 0.05, `zoom at t = ${k / 30}`);
    assert.ok(Math.abs(q.fov - p.fov) < 1.5, `lens at t = ${k / 30}`);
  }
  // Wide screen: the end-on picture moves right of centre (target to +z), clear of the captions; not on a square one.
  const wide = barrelCameraAt(T.endOnArrive, overview, endOn, sensor, { aspect: 16 / 9 });
  const frame = 3000 * Math.tan((1.5 * Math.PI) / 360);
  assert.ok(close(wide.target[2], 0.45 * frame, 1e-9));
  assert.deepEqual(barrelCameraAt(T.endOnArrive, overview, endOn, sensor, { aspect: 1 }).target, endOn.target);
  same(barrelCameraAt(T.flyEnd, overview, endOn, sensor, { aspect: 16 / 9 }).target, sensor.target);
});

test('3D and 2D parts: the particle crosses the whole track, and the map ends framed on the track', () => {
  assert.equal(threeDAt(40).progress, 0);
  assert.equal(threeDAt(52).progress, 1);
  assert.equal(twoDAt(56).progress, 0);
  assert.equal(twoDAt(69).progress, 1);
  assert.equal(twoDAt(56).zoom, 0);
  assert.equal(twoDAt(66).zoom, 1);
  assert.ok(twoDAt(60).zoom === 0); // the whole sensor first, while its note is up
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
  assert.ok(captionAt(45, { slices: 7 }).subtitle.includes('over 7 time slices'));
  assert.ok(captionAt(45).subtitle.includes('over its time slices'));
  const notes = TOUR_CAPTIONS.map((c) => captionAt(c.to - 1, { minPt: 0.1, bothSigns: true }).notes.map((n) => n.text).join(' | ')).join(' | ');
  assert.ok(notes.includes(`z = ${SENSOR.zTop}`) && notes.includes(`z = −${-SENSOR.zBottom} µm`));
  assert.ok(notes.includes(`${SENSOR.pixelsX} × ${SENSOR.pixelsY} pixels`));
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
