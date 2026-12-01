/**
 * Barrel geometry: where one 48 × 192 sensor group sits on the silicon pixel
 * barrel, and the PixelAV track seen in barrel coordinates, extended back to
 * the beam axis as a helix in the barrel field.
 * Pure functions, no DOM, all distances in µm (see docs/PROJECT_SPEC.md §7).
 *
 * Barrel frame (right-handed): x along the beam axis (barrel z), y radial
 * toward the sensor (up in the drawing), z tangential. The beam axis is the
 * line y = z = 0.
 *
 * The sensor frame is the one in geometry.js. Its top surface (local z = 0)
 * faces the beam axis and silicon lies radially outward (local z < 0), so a
 * particle coming from the interaction region enters the top face. The sensor
 * lies in the plane of a flat module tangent to the cylinder at radius R, at
 * the top of the barrel.
 *
 * Where the sensor sits (barrelPlacement, docs/OPEN_DECISIONS.md §5):
 *  - around the module (r-φ): the event's `y-local` is where the track crosses
 *    the module, measured from its tangent point. The data ties it exactly to a
 *    helix from the beam axis (R = 30 mm, B = 3.8 T):
 *    cotBeta = −tan(atan(u/R) − asin(r·0.3B/(2·pT))), u = y-local, r = √(R² + u²);
 *  - along the beam: the data gives only |z_hit − z_vertex| ≈ R·|cotAlpha|, so
 *    the sensor is placed with the vertex at z = 0, clamped to the barrel;
 *  - azimuth: not in the data (the barrel is symmetric); fixed at the top.
 * BARREL_SENSOR.alongBeam ('x') is supported by the data: y-local correlates
 * with cotBeta only, never with cotAlpha.
 */
import { SENSOR, traceParticle, progressAtZ, point, lerp, clamp } from './geometry.js';

export const BARREL = Object.freeze({
  radius: 30000, // R = 30 mm
  // L = 518 mm, centred on z = 0. From the data: the vertex-to-hit distance along
  // the beam is uniform over |Δz| ≤ 259.000 mm with a hard edge (all 499,743
  // events; R and B fixed by the helix fit put it at ±0.003 mm). The dimensioned
  // drawing gives 518.2 mm. A 400 mm barrel with a ±100 mm luminous region would
  // give a trapezoid reaching ±300 mm instead.
  halfLength: 259000,
  // The luminous region: a 1 × 1 × 1 mm cube at the centre of the barrel, as in
  // the dimensioned drawing. The dataset's tracks all start at its centre point:
  // across the beam the helix reaches the axis within 0.5 µm on every event, and
  // along it any vertex spread is below a few µm (the 259.000 mm edge would blur), if
  // that edge is the barrel's end rather than a cut on the generated angle.
  luminousHalf: 500,
  field: 3.8, // T, along the beam (PixelAV dataset settings); bends the track back to the vertex
});

export const BARREL_SENSOR = Object.freeze({
  /**
   * 'x': the 50 µm axis runs along the beam. Matches the PixelAV notes (3.8 T
   *      field parallel to sensor X, i.e. the barrel field along the beam) and
   *      the drawing's longitudinal cot α = (L/2)/R, because cotAlpha is the x slope.
   * 'y': the 12.5 µm axis runs along the beam.
   */
  alongBeam: 'x',
  /**
   * Furthest the sensor centre can sit from z = 0. Track crossings reach the
   * barrel end (|z| = 259.0 mm), so the sensor may overhang it by up to half its
   * width; no dataset event needs the clamp.
   */
  maxZ: BARREL.halfLength + SENSOR.halfX,
});

/** The event's signed pT (GeV, a PixelAV truth column), or null without an event. */
export function ptOf(params) {
  const pt = params.event?.truth?.pt;
  // Beyond 1e4 GeV (ρ ≈ 9 km) the bending is negligible and the arc loses precision: straight.
  return Number.isFinite(pt) && pt !== 0 && Math.abs(pt) <= 1e4 ? pt : null;
}

/** Transverse radius of curvature (µm) of a track with this pT (GeV) in BARREL.field: ρ = |pT| / (0.3·B). */
export const bendingRadius = (pt) => (Math.abs(pt) / (0.3 * BARREL.field)) * 1e6;

/** The event's y-local (a PixelAV truth column, mm) in µm, or null without an event. */
export function yLocalOf(params) {
  const yLocal = params.event?.truth?.['y-local'];
  return Number.isFinite(yLocal) ? yLocal * 1000 : null;
}

/**
 * Where the sensor sits for a given track. A placement is { alongBeam, z, offset }:
 *  z       sensor centre along the beam (µm);
 *  offset  sensor centre along the module, in r-φ, from the module's tangent
 *          point (µm): chosen so the track's top-surface crossing lies at
 *          y-local, i.e. y-local minus where the track enters the sensor. With
 *          it, the straight track misses the beam axis only by the helix
 *          sagitta r²·0.3B/(2|pT|) (median 1.1 mm; matched to 0.5 µm).
 * Along the beam the data gives the vertex-to-hit distance and a point-like
 * vertex, so z puts the vertex at z = 0 (clamped to maxZ, which no dataset
 * event reaches). The sensor is
 * only translated (same orientation), so its pixel addresses never change.
 */
export function barrelPlacement(params, base = BARREL_SENSOR) {
  const flat = { alongBeam: base.alongBeam, z: 0, offset: 0 };
  const yLocal = yLocalOf(params);
  // Translating the sensor moves its crossings and its vertex by the same amount.
  const offset = yLocal === null ? 0 : yLocal - localToBarrel(traceParticle(params).top, flat).z;
  const placed = { ...flat, offset };
  const { vertex } = closestApproach(params, placed);
  return { ...placed, z: clamp(-vertex.x, -base.maxZ, base.maxZ) };
}

/** Linear part of the sensor → barrel map (no translation). Proper rotation for both orientations. */
function rotate(v, alongBeam) {
  return alongBeam === 'y'
    ? { x: v.y, y: -v.z, z: -v.x }
    : { x: v.x, y: -v.z, z: v.y };
}

/** Sensor centred at z = 0 on the module's tangent point: the default for the plain mapping helpers. */
const CENTRED = Object.freeze({ alongBeam: BARREL_SENSOR.alongBeam, z: 0, offset: 0 });

/** Sensor-local point (µm) → barrel frame (µm). */
export function localToBarrel(p, placement = CENTRED) {
  const r = rotate(p, placement.alongBeam);
  return point(placement.z + r.x, BARREL.radius + r.y, (placement.offset ?? 0) + r.z);
}

/** Sensor-local direction → barrel frame (rotation only). */
export function localDirToBarrel(d, placement = CENTRED) {
  return rotate(d, placement.alongBeam);
}

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The track of a sensor-local trace in barrel coordinates, extended backwards
 * from its top-surface crossing to its point of closest approach to the beam
 * axis (the vertex). With the event's pT it is the helix in BARREL.field that
 * has the PixelAV direction at the crossing; without it, a straight line.
 * Inside the 100 µm of silicon it stays the PixelAV straight line (the bending
 * there is below 0.5 µm on the dataset).
 *
 *  placement       where the sensor sits (barrelPlacement unless one is given)
 *  top, mid, exit  crossings of z = 0, −50, −100 µm (sensor frame)
 *  vertex          closest approach to the beam axis
 *  helix           { centre, radius, sense, phiVertex, turn, beamPerArc, x0 } or
 *                  null (straight: no pT, or a helix that would need half a turn
 *                  or more, i.e. a track moving inward at the crossing); see pointOnHelix
 *  impactParameter distance of the vertex from the axis (µm): below 1 µm on the
 *                  dataset with the helix, about r²·0.3B/(2|pT|) for a straight line
 *  inLuminousRegion vertex inside the 1 × 1 × 1 mm luminous cube
 *  enter           animation progress of the top crossing (same as geometry.js)
 *  flightLength    path length from the vertex to the top crossing (µm)
 */
export function barrelTrack(params, placement = barrelPlacement(params)) {
  const { trace, top, vertex, s, helix } = closestApproach(params, placement);
  const mid = localToBarrel(trace.mid, placement);
  const exit = localToBarrel(trace.bottom, placement);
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
    inLuminousRegion: Math.max(Math.abs(vertex.x), Math.abs(vertex.y), Math.abs(vertex.z)) <= BARREL.luminousHalf,
    enter: progressAtZ(trace, SENSOR.zTop),
    helix,
    flightLength: helix ? helix.radius * helix.turn * Math.hypot(1, helix.beamPerArc) : dist(vertex, top),
  };
}

/** The top crossing and the closest approach of the track (helix or straight) to the beam axis, for a placement. */
function closestApproach(params, placement) {
  const trace = traceParticle(params);
  const top = localToBarrel(trace.top, placement);
  // Direction per unit of descent in sensor z; its local z component is −1,
  // so the barrel radial component is +1 and the track always moves outward.
  const d = localDirToBarrel(
    { x: Math.tan((params.thetaX * Math.PI) / 180), y: Math.tan((params.thetaY * Math.PI) / 180), z: -1 },
    placement,
  );
  const pt = ptOf(params);
  const helix = pt === null ? null : helixTo(top, d, pt);
  // From the axis to R a helix turns less than half a circle (at most 71° on the dataset).
  if (helix && helix.turn < Math.PI) return { trace, top, s: -1, helix, vertex: pointOnHelix(helix, 0) };
  const lateral = d.y * d.y + d.z * d.z; // ≥ 1 because d.y or d.z carries the unit descent
  const s = -(top.y * d.y + top.z * d.z) / lateral; // parameter of closest approach, from the top crossing
  return { trace, top, s, helix: null, vertex: point(top.x + s * d.x, top.y + s * d.y, top.z + s * d.z) };
}

/**
 * The helix that reaches `top` moving along direction `d` (barrel frame), for a
 * particle of signed pT in BARREL.field along the beam. Across the beam it is a
 * circle of radius ρ = |pT|/(0.3·B); along the beam it advances in proportion to
 * the transverse arc length. The circle's centre lies on the side −sign(pT) of
 * the direction (rotated +90° in the radial–tangential plane): on all 499,743
 * dataset events that circle passes the beam axis within 0.53 µm, the other
 * side misses it by at least 0.2 mm (median 2.2 mm). The vertex is the circle's closest point to the
 * axis, reached going backwards along the motion.
 */
function helixTo(top, d, pt) {
  const radius = bendingRadius(pt);
  const lateral = Math.hypot(d.y, d.z);
  const t = { y: d.y / lateral, z: d.z / lateral }; // transverse unit direction of motion
  const side = pt > 0 ? -1 : 1;
  const centre = { y: top.y - side * radius * t.z, z: top.z + side * radius * t.y };
  const sense = Math.sign((top.y - centre.y) * t.z - (top.z - centre.z) * t.y) || 1; // +1: counter-clockwise in (y, z)
  const phiTop = Math.atan2(top.z - centre.z, top.y - centre.y);
  const phiVertex = Math.atan2(-centre.z, -centre.y); // the circle's point nearest the axis
  const turn = (((sense * (phiTop - phiVertex)) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const beamPerArc = d.x / lateral; // beam advance per unit of transverse path
  const x0 = top.x - radius * turn * beamPerArc;
  return { centre, radius, sense, phiVertex, turn, beamPerArc, x0 };
}

/** Point on a helix at fraction u of the way from the vertex (0) to the top crossing (1). */
export function pointOnHelix(helix, u) {
  const { centre, radius, sense, phiVertex, turn, beamPerArc, x0 } = helix;
  const phi = phiVertex + sense * u * turn;
  return point(x0 + radius * u * turn * beamPerArc, centre.y + radius * Math.cos(phi), centre.z + radius * Math.sin(phi));
}

/**
 * Position on the barrel track for animation progress p (the same variable
 * the other views use). 0 is the vertex, the top crossing is reached at the
 * same progress as in geometry.js, and 1 is the bottom crossing, so the charge
 * slices still follow the particle while it is inside the silicon.
 */
export function barrelPointAtProgress(track, progress) {
  const p = clamp(progress, 0, 1);
  const { enter, vertex, top, exit, helix } = track;
  const f = p <= enter ? p / enter : (p - enter) / (1 - enter);
  if (helix && p <= enter) return f >= 1 ? { ...top } : pointOnHelix(helix, f);
  const [a, b] = p <= enter ? [vertex, top] : [top, exit];
  return point(lerp(a.x, b.x, f), lerp(a.y, b.y, f), lerp(a.z, b.z, f));
}
