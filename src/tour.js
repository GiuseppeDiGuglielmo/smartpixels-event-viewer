/**
 * The guided tour (`?tour`): a fixed timeline that goes from the whole barrel
 * with several PixelAV events, around it, into one sensor, then to the 3D and
 * 2D views of that event. Made for talks and demos.
 *
 * Pure functions of the tour time t (seconds), with no DOM and no Three.js, so
 * the same t always gives the same picture: the live player and the frame-by-
 * frame recorder (scripts/record-tour.mjs) both call them. Nothing here
 * decides geometry or charge: every track and pixel drawn still comes from
 * barrel.js, geometry.js and the loaded PixelAV events.
 */

import { BARREL, bendingRadius } from './barrel.js';
import { SENSOR } from './geometry.js';

export const TOUR_DURATION = 72;

/** Which view each part of the tour uses. Switches happen at the peak of a fade to black. */
export const TOUR_SCENES = Object.freeze([
  Object.freeze({ view: 'barrel', from: 0, to: 40 }),
  Object.freeze({ view: '3d', from: 40, to: 56 }),
  Object.freeze({ view: '2d', from: 56, to: TOUR_DURATION }),
]);

/** Barrel part: the orbit, the end-on look along the beam, then the fly-in to the featured sensor. */
export const BARREL_TIMES = Object.freeze({
  orbitEnd: 16, // one turn around the beam axis
  revealStart: 1.0, // the first track starts to grow
  revealSpan: 9.5, // the last track starts this long after the first
  revealEach: 2.2, // seconds for one track to grow from the vertex to its sensor
  endOnStart: 16, // the camera swings round to look along the beam
  endOnArrive: 21.5,
  endOnEnd: 29.5, // the end-on look holds until here (with a slight push-in)
  flyStart: 29.5,
  flyLensEnd: 32.5, // the narrow end-on lens is back to normal
  flyTargetEnd: 33.5, // the camera's aim reaches the sensor
  flyEnd: 38, // the camera has arrived (then holds until the switch to 3D)
  particleStart: 31,
  particleEnd: 38,
});

/** Display only: the size of the fade to black between views (s, each side of the switch). */
const FADE_HALF = 0.8;

/**
 * What the tour turns on in every view. The tour is its own page: the user's
 * settings are not kept, and Esc reloads the normal viewer.
 */
export const TOUR_DISPLAY = Object.freeze({
  showGrid: true,
  showTrackIn: true,
  showTrackOff: true,
  showTraversed: false,
  markTop: true,
  markMid: true,
  markExit: true,
  showChargeBars: true,
  showLabels: false,
  showLuminous: true,
  showBarrelLabels: false, // the captions carry R and L
  lockCharge: true, // the charge time slice follows the particle: a display mapping (see the 3D footnote)
  loop: false,
  zStretch: 5,
  axisUnits: 'um',
});

/** PixelAV time slice length (docs/PIXELAV_DATA.md: 200 ps each). The number of slices comes from the event. */
const SLICE_PS = 200;

const num = (v) => Number(v.toFixed(2)).toString();
const mm = (um) => `${num(um / 1000)} mm`;

const mev = (gev) => Number((gev * 1000).toPrecision(3)).toString();
const signed = (v) => (v < 0 ? `−${num(-v)}` : num(v));

const slicesText = (slices) => (Number.isInteger(slices) && slices > 0 ? `${slices} time slices` : 'its time slices');

/** Seconds a caption, and each of its notes, takes to fade in or out. */
const CAPTION_FADE = 0.7;

/**
 * Captions: a heading per part of the tour, and short notes that pop up under
 * it one after another (`at`: tour time). The detector numbers come from
 * barrel.js and geometry.js, and the event numbers from the loaded events
 * (`captionAt(t, context)`, see captionAt), so none of them can drift from what
 * is drawn. A note that returns null is left out (e.g. no event has that property).
 */
export const TOUR_CAPTIONS = Object.freeze([
  {
    from: 1.2, to: 15.6, title: 'The pixel barrel',
    subtitle: `R = ${mm(BARREL.radius)} · L = ${mm(2 * BARREL.halfLength)} · ${num(BARREL.field)} T field along the beam`,
    notes: [
      { at: 3.5, text: ({ events, lowPt }) => (events > 1 ? `${events} ${lowPt ? 'low-pT ' : ''}PixelAV events, one particle each` : 'A PixelAV event: one particle') },
      { at: 7.5, text: ({ helices }) => (helices === false ? 'Each track starts near the beam axis' : 'Every track starts on the beam axis, at the barrel centre') },
      { at: 11.5, text: `…and ends on a sensor of the R = ${mm(BARREL.radius)} barrel` },
    ],
  },
  {
    from: 17, to: 29.2, title: 'Looking along the beam',
    subtitle: ({ helices }) => (helices === false
      ? `End-on: the ${num(BARREL.field)} T field bends the tracks that have a pT`
      : `End-on: the ${num(BARREL.field)} T field bends each track into a helix`),
    notes: [
      { at: 20.5, text: 'Radius of curvature ρ [m] = pT [GeV] / (0.3 · B [T])' },
      { at: 23.5, text: ({ minPt }) => (Number.isFinite(minPt) && minPt > 0
        ? `Lowest pT here: ${mev(minPt)} MeV → ρ = ${num(bendingRadius(minPt) / 1000)} mm`
        : null) },
      { at: 26.5, text: ({ bothSigns }) => (bothSigns ? 'Opposite charges bend opposite ways' : null) },
    ],
  },
  {
    from: 30.5, to: 39.2, title: 'Into one sensor',
    subtitle: `${num(2 * SENSOR.halfX / 1000)} × ${num(2 * SENSOR.halfY / 1000)} mm · ${SENSOR.pixelsX} × ${SENSOR.pixelsY} pixels of ${num(SENSOR.pitchX)} × ${num(SENSOR.pitchY)} µm`,
    notes: [
      { at: 32.5, text: 'One event: its particle flies in from the centre' },
      { at: 35.5, text: 'It enters the sensor face that looks at the beam' },
    ],
  },
  {
    from: 41, to: 55.2, title: 'Inside the silicon',
    subtitle: ({ slices }) => `${num(SENSOR.thickness)} µm thick · the collected charge builds up over ${slicesText(slices)}`,
    notes: [
      { at: 43.5, text: `The particle enters at the Surface, z = ${num(SENSOR.zTop)}` },
      { at: 46.5, text: `…and leaves at the Exit, z = ${signed(SENSOR.zBottom)} µm` },
      { at: 49.5, text: 'Bars: the charge collected in each pixel' },
      { at: 52.5, text: 'All of it PixelAV simulated data' },
    ],
  },
  {
    from: 57, to: 70.6, title: 'The pixel map',
    subtitle: 'Charge per pixel, seen from above',
    notes: [
      { at: 59, text: `The whole sensor: ${SENSOR.pixelsX} × ${SENSOR.pixelsY} pixels` },
      { at: 62.5, text: 'Zoom on the cluster the particle left' },
      { at: 65.5, text: 'Surface, Midplane and Exit crossings marked' },
      { at: 68, text: 'Colour: collected charge (electrons)' },
    ],
  },
].map((c) => Object.freeze({ ...c, notes: Object.freeze(c.notes.map(Object.freeze)) })));

/**
 * Small print in each view: what is data and what is a display choice. In the
 * barrel, `helices` is false when some drawn track is straight (no pT, or a
 * helix barrel.js cannot draw), so the note does not claim a bend it lacks.
 */
export function footnoteFor(view, { helices = true, slices = null } = {}) {
  if (view === 'barrel') {
    const tracks = helices ? `helices in ${num(BARREL.field)} T from each event’s pT` : 'tracks from each event’s truth';
    return `Independent PixelAV single-particle events, shown together · ${tracks} · azimuths spread for display`;
  }
  if (view === '3d') {
    return `PixelAV simulated charge · ${slicesText(slices)} (${SLICE_PS} ps each) paced with the particle for display · thickness ×${TOUR_DISPLAY.zStretch}`;
  }
  return 'PixelAV simulated charge · true aspect · time slices paced with the particle for display';
}

export const clamp01 = (u) => Math.min(1, Math.max(0, u));
/** Fraction of the way through [a, b], clamped to 0..1. */
export const span = (t, a, b) => clamp01((t - a) / (b - a));
/** Smooth start and stop (cubic ease in-out), 0..1 → 0..1. */
export const ease = (u) => {
  const x = clamp01(u);
  return x < 0.5 ? 4 * x * x * x : 1 - ((-2 * x + 2) ** 3) / 2;
};
const lerp = (a, b, u) => a + (b - a) * u;
const lerp3 = (a, b, u) => a.map((v, i) => lerp(v, b[i], u));
const normalize = (v) => {
  const n = Math.hypot(...v);
  return n > 0 ? v.map((x) => x / n) : [0, 1, 0];
};

/** The scene (view) at tour time t; t outside the tour is clamped. */
export function sceneAt(t) {
  const time = Math.min(Math.max(t, 0), TOUR_DURATION);
  return TOUR_SCENES.find((s) => time < s.to) ?? TOUR_SCENES.at(-1);
}

/** Opacity of the black cover: fade in at the start, through black between views, fade out at the end. */
export function fadeAt(t) {
  const through = (at) => clamp01(1 - Math.abs(t - at) / FADE_HALF);
  return Math.max(
    clamp01(1 - t / 0.6),
    ...TOUR_SCENES.slice(1).map((s) => through(s.from)),
    span(t, TOUR_DURATION - 0.6, TOUR_DURATION),
  );
}

/**
 * The caption on screen at t, with its opacity, or null. `notes` are the
 * caption's notes that have started, each with its own opacity (fading in from
 * its `at`; all fade out with the caption). `context`: { slices, events,
 * minPt, bothSigns } of the loaded events (see tourContext).
 */
export function captionAt(t, context = {}) {
  const c = TOUR_CAPTIONS.find((k) => t >= k.from && t < k.to);
  if (!c) return null;
  const out = 1 - span(t, c.to - CAPTION_FADE, c.to);
  const opacity = Math.min(span(t, c.from, c.from + CAPTION_FADE), out);
  const text = (v) => (typeof v === 'function' ? v(context) : v);
  const notes = c.notes
    .map((n) => ({ text: text(n.text), opacity: Math.min(span(t, n.at, n.at + CAPTION_FADE), out) }))
    .filter((n) => n.text && n.opacity > 0);
  return { title: c.title, subtitle: text(c.subtitle), opacity, notes };
}

/**
 * The numbers the captions quote from the loaded events: time slices of the
 * featured one, count of all, and the pT of those drawn as helices
 * (`bent[i]`: event i's track is a helix; by default every event with a pT).
 * `helices`: every track is a helix; `lowPt`: the default low-pT choice was used.
 */
export function tourContext(featured, all, { bent = null, lowPt = false } = {}) {
  const pts = all
    .filter((_, i) => !bent || bent[i])
    .map((ev) => ev?.truth?.pt)
    .filter((pt) => Number.isFinite(pt) && pt !== 0);
  return {
    slices: featured?.slices?.length,
    events: all.length,
    minPt: pts.length ? Math.min(...pts.map(Math.abs)) : null,
    bothSigns: pts.some((pt) => pt > 0) && pts.some((pt) => pt < 0),
    helices: bent ? bent.every(Boolean) : true,
    lowPt,
  };
}

/**
 * Azimuth (radians, about the beam axis) of each of n events. The first, the
 * featured event, stays at φ = 0, where the barrel view always puts the sensor;
 * the others are spread evenly. The data gives no azimuth, and a rotation about
 * the field axis maps a helix to a helix, so each drawn track is still one its
 * event could have: this is a display choice, labelled on screen.
 */
export function overlayAzimuths(n) {
  return Array.from({ length: Math.max(0, n) }, (_, i) => (2 * Math.PI * i) / n);
}

/** How far (0..1) track i of n has grown from the vertex toward its sensor at t. */
export function revealAt(t, i, n) {
  const { revealStart, revealSpan, revealEach } = BARREL_TIMES;
  const start = revealStart + (n > 1 ? (revealSpan * i) / (n - 1) : 0);
  return ease(span(t, start, start + revealEach));
}

/** Opacity of the other events' tracks: full during the orbit, faded as the camera closes on the featured sensor. */
export function othersOpacityAt(t) {
  return 1 - 0.8 * ease(span(t, BARREL_TIMES.flyStart + 2, BARREL_TIMES.flyEnd - 1.5));
}

/** Particle position (0..1, as in the other views) of the featured event in the barrel: it runs during the fly-in. */
export function barrelProgressAt(t) {
  return span(t, BARREL_TIMES.particleStart, BARREL_TIMES.particleEnd);
}

/** Direction (barrel scene frame: x beam, y up) from which the camera looks during the orbit. */
export const ORBIT = Object.freeze({
  phi0: Math.atan2(0.84, 0.45), // matches the barrel view's default framing
  theta: 68, // degrees from the beam axis at the start and end of the turn
  dip: 42, // degrees closer to the beam axis at mid-turn, toward an end-on look
});

export function orbitDirection(t) {
  const u = span(t, 0, BARREL_TIMES.orbitEnd);
  const phi = ORBIT.phi0 + 2 * Math.PI * ease(u);
  const theta = ((ORBIT.theta - ORBIT.dip * Math.sin(Math.PI * u) ** 2) * Math.PI) / 180;
  return [-Math.cos(theta), Math.sin(theta) * Math.cos(phi), Math.sin(theta) * Math.sin(phi)];
}

const DEFAULT_FOV = 35;
const tanHalf = (fovDeg) => Math.tan((fovDeg * Math.PI) / 360);
const fovOf = (pose) => pose.fov ?? DEFAULT_FOV;
/** Half-height (scene units) of what a pose frames at its target. */
const frameOf = (pose) => pose.distance * tanHalf(fovOf(pose));
const logLerp = (a, b, u) => Math.exp(lerp(Math.log(a), Math.log(b), u));

/**
 * A camera between poses a and b. Each blend (0..1) moves one part: `aim` the
 * target, `turn` the direction, `lens` the field of view, `frame` how much of
 * the scene is framed. Lens and frame change geometrically and the distance
 * follows from both (distance = frame / tan(fov/2)): a dolly zoom, so the
 * narrow, nearly orthographic end-on lens opens or closes without a jump.
 */
function blendPose(a, b, { aim, turn, lens, frame }) {
  const fov = (360 / Math.PI) * Math.atan(logLerp(tanHalf(fovOf(a)), tanHalf(fovOf(b)), lens));
  return {
    target: lerp3(a.target, b.target, aim),
    direction: normalize(lerp3(normalize(a.direction), normalize(b.direction), turn)),
    distance: logLerp(frameOf(a), frameOf(b), frame) / tanHalf(fov),
    fov,
  };
}

/** Display only: the end-on look pushes in this much (fraction of the frame) while it holds. */
const END_ON_PUSH = 0.03;

/**
 * Display only: on a wide screen the end-on cross-section moves right of
 * centre, clear of the captions on the left. The preset frames the barrel
 * circle in about 1/1.15 of the half-height; the shift (a fraction of the
 * half-height, at most 0.45) keeps it inside the right edge, and is 0 on a
 * screen too narrow to spare it. The camera looks along −x with y up, so the
 * screen's right is −z: moving the target to +z moves the picture right.
 */
function endOnAside(pose, aspect) {
  const shift = Math.min(0.45, Math.max(0, aspect - 1 / 1.15 - 0.45)) * frameOf(pose);
  if (!shift || !pose.target) return pose;
  return { ...pose, target: [pose.target[0], pose.target[1], pose.target[2] + shift] };
}

/**
 * Barrel camera at t: { target, direction, distance, fov } in scene units (mm,
 * degrees). The poses are the barrel view's presets: `overview` frames the
 * whole barrel ({ target, distance }), `endOn` looks along the beam through a
 * narrow lens ({ target, direction, distance, fov }), `close` is the sensor
 * close-up ({ target, direction, distance }); `aspect` is the screen's width /
 * height (see endOnAside). The orbit turns around the
 * overview, swings round to end-on, holds, then flies to the close-up: the
 * lens opens first, the aim reaches the sensor before the camera gets close
 * (so the sensor stays in the picture), and the frame shrinks geometrically (a
 * steady zoom from about a metre to millimetres).
 */
export function barrelCameraAt(t, overview, endOn, close, { aspect = 1 } = {}) {
  const T = BARREL_TIMES;
  endOn = endOnAside(endOn, aspect);
  const orbit = { ...overview, direction: orbitDirection(Math.min(t, T.orbitEnd)) };
  if (t < T.endOnStart) return { ...orbit, fov: fovOf(orbit) };
  if (t < T.endOnArrive) {
    const u = ease(span(t, T.endOnStart, T.endOnArrive));
    return blendPose(orbit, endOn, { aim: u, turn: u, lens: u, frame: u });
  }
  const pushed = { ...endOn, distance: endOn.distance * (1 - END_ON_PUSH) };
  if (t < T.flyStart) {
    return blendPose(endOn, pushed, { aim: 1, turn: 1, lens: 0, frame: ease(span(t, T.endOnArrive, T.endOnEnd)) });
  }
  return blendPose(pushed, close, {
    aim: ease(span(t, T.flyStart, T.flyTargetEnd)),
    turn: ease(span(t, T.flyStart, T.flyEnd)),
    lens: ease(span(t, T.flyStart, T.flyLensEnd)),
    frame: ease(span(t, T.flyStart + 0.5, T.flyEnd)),
  });
}

/** 3D part: slow turn and slight push-in around the close-up on the track; the particle crosses the silicon. */
export function threeDAt(t) {
  const u = span(t, 40, 56);
  return {
    azimuth: lerp(50, -40, ease(u)),
    elevation: lerp(34, 22, ease(u)),
    zoomFactor: lerp(0.8, 1.05, ease(u)),
    progress: span(t, 42.5, 51),
  };
}

/** 2D part: from the full sensor to the track (0..1 blend of the two windows) while the particle replays. */
export function twoDAt(t) {
  return {
    zoom: ease(span(t, 61.5, 65)),
    progress: span(t, 62, 68.5),
  };
}

/** µm window between two windows { x0, x1, y0, y1 }, at blend u. */
export function blendWindow(a, b, u) {
  return { x0: lerp(a.x0, b.x0, u), x1: lerp(a.x1, b.x1, u), y0: lerp(a.y0, b.y0, u), y1: lerp(a.y1, b.y1, u) };
}

/** Index of the event to feature: the most pixels above threshold (the biggest cluster); the first on a tie. */
export function pickFeatured(pixelCounts) {
  let best = 0;
  pixelCounts.forEach((n, i) => { if (n > pixelCounts[best]) best = i; });
  return best;
}

/**
 * Default events for the tour, from a file's pT column (one value per event):
 * low-|pT| events, whose helices bend visibly, of both charge signs. From the
 * lowest-|pT| `pool` fraction of each sign, n/2 events evenly spread by rank
 * (the lowest included), interleaved −, +, −, … so neighbouring azimuths bend
 * opposite ways. It only chooses which events to show. Without a pT column
 * (null; `count` is then the number of events), or with at most n events,
 * the first n events. If too few events have a signed pT, the lowest unused
 * indices fill the list up to n.
 */
export function pickTourEvents(pt, n, count = pt?.length ?? 0, pool = 0.4) {
  const first = (k) => Array.from({ length: Math.min(n, k) }, (_, i) => i);
  if (!pt || count <= n) return first(count);
  const bySign = (sign) => Array.from({ length: count }, (_, i) => i)
    .filter((i) => Number.isFinite(pt[i]) && Math.sign(pt[i]) === sign)
    .sort((a, b) => Math.abs(pt[a]) - Math.abs(pt[b]) || a - b);
  const spread = (list, k) => {
    const size = Math.min(list.length, Math.max(k, Math.ceil(list.length * pool)));
    return Array.from({ length: Math.min(k, size) }, (_, j) => list[k > 1 ? Math.round((j * (size - 1)) / (k - 1)) : 0]);
  };
  const neg = bySign(-1);
  const pos = bySign(1);
  const kNeg = Math.min(neg.length, Math.max(Math.ceil(n / 2), n - pos.length));
  const a = spread(neg, kNeg);
  const b = spread(pos, Math.min(pos.length, n - kNeg));
  const out = [];
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    if (i < a.length) out.push(a[i]);
    if (i < b.length) out.push(b[i]);
  }
  for (let i = 0; out.length < Math.min(n, count) && i < count; i++) if (!out.includes(i)) out.push(i);
  return out;
}

/**
 * Parse `events=3,5,8` and `featured=5` from the URL query. Returns
 * { events: number[] | null, featured: number | null }; bad entries are dropped.
 */
export function tourOptions(search) {
  const params = new URLSearchParams(search);
  const ints = (params.get('events') ?? '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
  const featured = /^\d+$/.test(params.get('featured') ?? '') ? Number(params.get('featured')) : null;
  return { events: ints.length ? [...new Set(ints)] : null, featured };
}
