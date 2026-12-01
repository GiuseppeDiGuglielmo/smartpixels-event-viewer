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

import { BARREL } from './barrel.js';
import { SENSOR } from './geometry.js';

export const TOUR_DURATION = 36;

/** Which view each part of the tour uses. Switches happen at the peak of a fade to black. */
export const TOUR_SCENES = Object.freeze([
  Object.freeze({ view: 'barrel', from: 0, to: 17.5 }),
  Object.freeze({ view: '3d', from: 17.5, to: 27.5 }),
  Object.freeze({ view: '2d', from: 27.5, to: TOUR_DURATION }),
]);

/** Barrel part: the orbit, then the fly-in to the featured sensor. */
export const BARREL_TIMES = Object.freeze({
  orbitEnd: 12, // one turn around the beam axis
  revealStart: 0.8, // the first track starts to grow
  revealSpan: 7.5, // the last track starts this long after the first
  revealEach: 1.6, // seconds for one track to grow from the vertex to its sensor
  flyStart: 12,
  flyTargetEnd: 14.5, // the camera's aim reaches the sensor
  flyEnd: 16.5, // the camera has arrived
  particleStart: 13,
  particleEnd: 16.5,
});

/** Display only: the size of the fade to black between views (s, each side of the switch). */
const FADE_HALF = 0.5;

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

const slicesText = (slices) => (Number.isInteger(slices) && slices > 0 ? `${slices} time slices` : 'its time slices');

/**
 * Captions. The detector numbers come from barrel.js and geometry.js, and the
 * number of time slices from the loaded event (`captionAt(t, { slices })`), so
 * none of them can drift from what is drawn.
 */
export const TOUR_CAPTIONS = Object.freeze([
  { from: 1.0, to: 11.8, title: 'The pixel barrel', subtitle: `R = ${mm(BARREL.radius)} · L = ${mm(2 * BARREL.halfLength)} · ${num(BARREL.field)} T field along the beam` },
  { from: 12.3, to: 17.1, title: 'Into one sensor', subtitle: `${num(2 * SENSOR.halfX / 1000)} × ${num(2 * SENSOR.halfY / 1000)} mm · ${SENSOR.pixelsX} × ${SENSOR.pixelsY} pixels of ${num(SENSOR.pitchX)} × ${num(SENSOR.pitchY)} µm` },
  { from: 18.2, to: 27.1, title: 'Inside the silicon', subtitle: ({ slices }) => `${num(SENSOR.thickness)} µm thick · the collected charge builds up over ${slicesText(slices)}` },
  { from: 28.2, to: 34.8, title: 'The pixel map', subtitle: 'Charge per pixel, with the surface, midplane and exit crossings' },
].map(Object.freeze));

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
 * The caption on screen at t, with its opacity (0.4 s fade each side), or
 * null. `context.slices` is the loaded event's number of time slices.
 */
export function captionAt(t, context = {}) {
  const c = TOUR_CAPTIONS.find((k) => t >= k.from && t < k.to);
  if (!c) return null;
  const opacity = Math.min(span(t, c.from, c.from + 0.4), 1 - span(t, c.to - 0.4, c.to));
  const subtitle = typeof c.subtitle === 'function' ? c.subtitle(context) : c.subtitle;
  return { title: c.title, subtitle, opacity };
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
  return 1 - 0.8 * ease(span(t, BARREL_TIMES.flyStart + 0.5, BARREL_TIMES.flyEnd - 1));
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

/**
 * Barrel camera at t: { target, direction, distance } in scene units (mm).
 * `overview` frames the whole barrel ({ target, distance }); `close` is the
 * sensor close-up ({ target, direction, distance }). The aim reaches the sensor
 * before the camera gets close, so the sensor stays in the picture, and the
 * distance shrinks geometrically (a steady zoom over three decades).
 */
export function barrelCameraAt(t, overview, close) {
  const { flyStart, flyTargetEnd, flyEnd } = BARREL_TIMES;
  const aim = ease(span(t, flyStart, flyTargetEnd));
  const zoom = ease(span(t, flyStart + 0.5, flyEnd));
  const turn = ease(span(t, flyStart, flyEnd));
  return {
    target: lerp3(overview.target, close.target, aim),
    direction: normalize(lerp3(orbitDirection(t), normalize(close.direction), turn)),
    distance: Math.exp(lerp(Math.log(overview.distance), Math.log(close.distance), zoom)),
  };
}

/** 3D part: slow turn and slight push-in around the close-up on the track; the particle crosses the silicon. */
export function threeDAt(t) {
  const u = span(t, 17.5, 27.5);
  return {
    azimuth: lerp(50, -40, ease(u)),
    elevation: lerp(34, 22, ease(u)),
    zoomFactor: lerp(0.8, 1.05, ease(u)),
    progress: span(t, 19, 24),
  };
}

/** 2D part: from the full sensor to the track (0..1 blend of the two windows) while the particle replays. */
export function twoDAt(t) {
  return {
    zoom: ease(span(t, 28.4, 31.4)),
    progress: span(t, 29.2, 33.6),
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
 * Parse `events=3,5,8` and `featured=5` from the URL query. Returns
 * { events: number[] | null, featured: number | null }; bad entries are dropped.
 */
export function tourOptions(search) {
  const params = new URLSearchParams(search);
  const ints = (params.get('events') ?? '').split(',').map((s) => s.trim()).filter((s) => /^\d+$/.test(s)).map(Number);
  const featured = /^\d+$/.test(params.get('featured') ?? '') ? Number(params.get('featured')) : null;
  return { events: ints.length ? [...new Set(ints)] : null, featured };
}
