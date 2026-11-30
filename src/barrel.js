/**
 * Barrel geometry: where one 48 × 192 sensor group sits on the silicon pixel
 * barrel, and the straight PixelAV track seen in barrel coordinates.
 * Pure functions, no DOM, all distances in µm (see docs/PROJECT_SPEC.md §7).
 *
 * Barrel frame (right-handed): x along the beam axis (barrel z), y radial
 * toward the sensor (up in the drawing), z tangential. The beam axis is the
 * line y = z = 0.
 *
 * The sensor frame is the one in geometry.js. Its top surface (local z = 0)
 * faces the beam axis and silicon lies radially outward (local z < 0), so a
 * particle coming from the interaction region enters the top face. The sensor
 * is treated as a flat tile tangent to the cylinder at radius R (the sagitta of
 * a 2.4 mm tile on R = 30 mm is about 24 µm, not drawn).
 *
 * Two conventions are NOT settled by the data and are single constants here:
 *  - BARREL_SENSOR.alongBeam: which sensor axis runs along the beam;
 *  - BARREL_SENSOR.z: where along the barrel the sensor sits (see barrelPlacement).
 */
import { SENSOR, traceParticle, progressAtZ, point, lerp, clamp } from './geometry.js';

export const BARREL = Object.freeze({
  radius: 30000, // R = 30 mm
  halfLength: 200000, // L = 400 mm in total, centred on z = 0
  luminousHalfLength: 100000, // luminous region: z in [-100, +100] mm
  luminousRadius: 500, // ASSUMPTION, drawing only: 1 mm across; the drawing marks the transverse size with "?"
});

export const BARREL_SENSOR = Object.freeze({
  /**
   * 'x': the 50 µm axis runs along the beam. Matches the PixelAV notes (3.8 T
   *      field parallel to sensor X, i.e. the barrel field along the beam) and
   *      cot α = L/R in the drawing, because cotAlpha is the x slope.
   * 'y': the 12.5 µm axis runs along the beam.
   */
  alongBeam: 'x',
  /**
   * Sensor centre along the beam at the +z end: its outer edge sits flush with
   * the barrel end, as drawn. barrelPlacement() mirrors it to the −z end when
   * the track travels toward −z.
   */
  z: BARREL.halfLength - SENSOR.halfX,
});

/**
 * Which end of the barrel the sensor sits at for a given track. A particle
 * leaving the interaction region moves away from it, so a sensor at +z sees
 * motion toward +z and one at −z toward −z. The sensor is only translated
 * along the beam (same orientation), so its pixel addresses never change.
 * Motion with no beam component uses the +z end.
 */
export function barrelPlacement({ thetaX, thetaY }, base = BARREL_SENSOR) {
  const slope = { x: Math.tan((thetaX * Math.PI) / 180), y: Math.tan((thetaY * Math.PI) / 180), z: -1 };
  const alongBeam = rotate(slope, base.alongBeam).x;
  return { alongBeam: base.alongBeam, z: alongBeam < 0 ? -base.z : base.z };
}

/** Linear part of the sensor → barrel map (no translation). Proper rotation for both orientations. */
function rotate(v, alongBeam) {
  return alongBeam === 'y'
    ? { x: v.y, y: -v.z, z: -v.x }
    : { x: v.x, y: -v.z, z: v.y };
}

/** Sensor-local point (µm) → barrel frame (µm). */
export function localToBarrel(p, placement = BARREL_SENSOR) {
  const r = rotate(p, placement.alongBeam);
  return point(placement.z + r.x, BARREL.radius + r.y, r.z);
}

/** Sensor-local direction → barrel frame (rotation only). */
export function localDirToBarrel(d, placement = BARREL_SENSOR) {
  return rotate(d, placement.alongBeam);
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The straight track of a sensor-local trace in barrel coordinates, extended
 * backwards to its point of closest approach to the beam axis (the vertex).
 *
 *  placement       where the sensor sits (barrelPlacement unless one is given)
 *  top, mid, exit  crossings of z = 0, −50, −100 µm (sensor frame)
 *  vertex          closest approach to the beam axis
 *  impactParameter distance of that approach from the axis (µm)
 *  inLuminousRegion vertex z within the luminous half length. The transverse
 *                  position is deliberately not judged: where a PixelAV track
 *                  enters the 2.4 mm tile is not tied to a beamline vertex, so
 *                  impactParameter is reported but not compared with a radius.
 *  enter           animation progress of the top crossing (same as geometry.js)
 */
export function barrelTrack(params, placement = barrelPlacement(params)) {
  const trace = traceParticle(params);
  const top = localToBarrel(trace.top, placement);
  const mid = localToBarrel(trace.mid, placement);
  const exit = localToBarrel(trace.bottom, placement);
  // Direction per unit of descent in sensor z; its local z component is −1,
  // so the barrel radial component is +1 and the track always moves outward.
  const d = localDirToBarrel(
    { x: Math.tan((params.thetaX * Math.PI) / 180), y: Math.tan((params.thetaY * Math.PI) / 180), z: -1 },
    placement,
  );
  const lateral = d.y * d.y + d.z * d.z; // ≥ 1 because d.y or d.z carries the unit descent
  const s = -(top.y * d.y + top.z * d.z) / lateral; // parameter of closest approach, from the top crossing
  const vertex = point(top.x + s * d.x, top.y + s * d.y, top.z + s * d.z);
  const impactParameter = Math.hypot(vertex.y, vertex.z);
  return {
    trace,
    placement,
    top,
    mid,
    exit,
    vertex,
    impactParameter,
    vertexBehind: s <= 0,
    inLuminousRegion: Math.abs(vertex.x) <= BARREL.luminousHalfLength,
    enter: progressAtZ(trace, SENSOR.zTop),
    flightLength: dist(vertex, top),
  };
}

/**
 * Position on the barrel track for animation progress p (the same variable
 * the other views use). 0 is the vertex, the top crossing is reached at the
 * same progress as in geometry.js, and 1 is the bottom crossing, so the charge
 * slices still follow the particle while it is inside the silicon.
 */
export function barrelPointAtProgress(track, progress) {
  const p = clamp(progress, 0, 1);
  const { enter, vertex, top, exit } = track;
  const f = p <= enter ? p / enter : (p - enter) / (1 - enter);
  const [a, b] = p <= enter ? [vertex, top] : [top, exit];
  return point(lerp(a.x, b.x, f), lerp(a.y, b.y, f), lerp(a.z, b.z, f));
}
