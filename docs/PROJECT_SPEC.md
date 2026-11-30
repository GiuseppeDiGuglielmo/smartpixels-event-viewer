# Project specification — Pixel Sensor Particle Simulator

## Mission

Build an interactive visualization of a charged particle flying toward a silicon pixel sensor, entering the sensor at an arbitrary position and angle, traversing the volume, and showing where it intersects the pixels. The initial use case is an attractive research / presentation graphic, with an extra barrel view that puts one sensor group in the context of the whole barrel; the architecture should allow future loading of simulated detector hit/charge data.

The source of the geometry is `assets/reference-geometry.png`. This project represents one **48 × 192 pixel region**, not the entire larger chip. Since milestone 1 (v0.2.0) the main view is a Three.js r187 WebGL renderer, vendored under `vendor/three/`. The original 2D-canvas projection remains as a fallback (`?renderer=2d`).

## 1. Sensor and axes

| Axis | Extent | Divisions | Pitch |
|---|---|---|---|
| X | 2400 µm | 48 | 50 µm |
| Y | 2400 µm | 192 | 12.5 µm |
| Z | 100 µm | bulk volume | — |

- Center the sensor laterally at X=0, Y=0.
- Pixel `(0,0)` occupies `[-1200,-1150) × [-1200,-1187.5)` µm².
- Pixel `(47,191)` is the opposite corner.
- Top z=0 µm, midplane z=−50 µm, bottom z=−100 µm.
- Physical dimensions are *not* distorted by the optional display-only Z stretch.
- ROI is 16 × 16 pixels, which corresponds to **800 µm along X and 200 µm along Y**. Two placements (`roiWindow` in geometry.js):
  - `centered`: the hit pixel sits at local (8, 8). Near the array edge the window shifts inward, so it always stays inside 0..47 × 0..191.
  - `aligned`: the containing tile of the fixed 3 × 12 tiling (x0 ∈ {0, 16, 32}, y0 ∈ {0, 16, …, 176}).
  These helpers are kept in geometry.js for later analysis; the viewer no longer draws an ROI.

## 2. Particle motion

A user can set (x0,y0,z0) and (thetaX,thetaY) for a single particle.

- Starting point must be above silicon (`z0 > 0`).
- `thetaX` sets `dx/d(-z)` and `thetaY` sets `dy/d(-z)`.
- As z decreases, x and y advance by `tan(thetaX)` and `tan(thetaY)` per micrometer respectively.
- Calculate and display intercepts at top/mid/bottom plane.
- Translate a top-plane impact to pixel indices by using the half-open physical footprint.
- For now, **HIT** means the extrapolated ray hits the top face of the sensor. This is deliberately narrower than full solid-volume ray-box intersection.
- `intersectVolume` (slab method, same half-open lateral footprint as `pixelAt`, 1e-9 µm tie tolerance; a top-face HIT always reports entry face `top`) separately reports the entry and exit faces (`top`, `bottom`, `x±`, `y±`) and the 3D chord. A side entry is shown in the UI but is **not** a HIT.
- `traversedPixels` lists the pixel columns crossed by the in-silicon segment, in track order, with the geometric path length in each. It splits the segment at pixel boundaries and classifies each piece by its midpoint, using the half-open convention.
- Animation progress runs linearly from the start (0) to the bottom-plane crossing (1): `progressAtZ`, `pointAtProgress`.

## 3. User experience (implemented)

- Volumetric translucent slab (WebGL) with a 48 × 192 pixel-pad texture and grid on top, midplane, backside, axis triad, and edge index labels.
- Track origin and direction come from the loaded PixelAV event's truth; only the display start height z₀ is editable.
- Orbit, pan and zoom camera (OrbitControls), synced with the toolbar and keyboard. Framing: full sensor or zoom to track. Directions: iso, top, X–Z, Y–Z.
- Play, pause, loop and seek the particle path. Top impact, midplane crossing and exit markers, with their pixels, appear as the particle reaches each plane.
- Pixels crossed by the track; label toggle.
- 2D view (true-aspect top view of the whole array, the default) with highlighted central axes with toggleable markers for the surface, midplane and exit crossings, a hover readout, full-sensor (default) or zoom-to-track framing, and axis labels in µm or pixels from the sensor centre (v0.6.0).
- Readouts: top/mid/bottom positions and pixel addresses, volume entry→exit faces and chord, number of pixels crossed.
- Barrel view (`?view=barrel`): the sensor group on the whole silicon pixel barrel with the event's track extended back to the beam axis (section 7).
- PNG export of the current view (2D, 3D or barrel).

## 4. Visual and physics assumptions

The 3D view uses Three.js with a perspective camera. Physical µm are mapped to scene units only in `src/sceneTransform.js`: `(x, z·stretch, −y)·0.01`, a proper rotation with no mirroring. Z is exaggerated to improve readability, and this affects the display only.

No actual particle/material interaction is simulated. The line is straight, with no magnetic field, multiple scattering, or energy loss. Charge is shown only from PixelAV simulated events, which are the only data source; the illustrative Gaussian and geometric demo source were removed.

## 5. Future feature proposals (not implemented)

1. **WebGL renderer:** *done in v0.2.0* (orbit camera, transparent volume). Still open: selectable pixels, a clipping plane, and a multi-track event view.
2. **More physical path intersection:** *done* as the separate `intersectVolume` / `traversedPixels`. Still open: deciding whether a side entry should count as a HIT (a scientific decision).
3. **Charge cloud / drift:** optional idealized visualization of ionization and carrier drift, clearly labeled illustrative unless physics solver is integrated.
4. **External data:** *done in v0.3.0* for PixelAV parquet datasets (converted to a sparse, Range-addressable format). See `docs/PIXELAV_DATA.md`.
5. **ROI and ML:** 16 × 16 ROI analysis, center-finding, projected impact at z=−50, and reconstruction comparison.
6. **Publication output:** repeatable camera poses, adjustable colors, annotated image export and timeline video frames.

## 6. Acceptance and tests

- `npm test` passes all JavaScript tests (geometry, volume/ROI, scene transform, PixelAV decoding, 2D map, colours, dev server).
- `npm run sample` serves the UI with the 6 bundled example events, and `npm run dev` serves converted data from `data/pixelav/`; neither needs a dependency installation.
- Starting point and angles visibly change the trajectory and numeric intercept readouts.
- Edge handling honors the half-open footprint, and a miss has no pixel address.
- The current layout is shown in `assets/preview-pixelav.png` (2D) and `assets/preview-3d.png` (3D); controls are described in `docs/USER_GUIDE.md`.
- No user-visible feature claims non-existent physical accuracy.

## 7. Barrel view

Source: the dimensioned barrel sketch supplied by the user (R = 30 mm, L = 400 mm, cot α = L/R = 10, luminous region ±100 mm, sensor tile 2.4 × 2.4 mm). `src/barrel.js` holds the geometry (pure, tested in `tests/barrel.test.js`) and `src/barrel3d.js` the Three.js drawing.

- Barrel frame (µm, right-handed): x along the beam, y radial toward the sensor, z tangential; the beam axis is y = z = 0. Scene scale 1 unit = 1 mm, no Z stretch.
- The sensor group keeps its own frame and pixel addresses. Its top face (local z = 0) looks at the beam axis and silicon lies radially outward, so the particle enters the top face. The tile is flat and tangent at R.
- The track is the PixelAV truth line of the loaded event, straight, extended backwards to its point of closest approach to the beam axis (the vertex). Reported: vertex z, impact parameter, and whether the vertex z is within ±100 mm. The transverse position is not judged against the luminous region (see below).
- Animation uses the same progress variable as the other views: 0 is the vertex, the top-surface crossing comes at the same progress as in geometry.js, 1 is the bottom crossing. The charge-slice lock therefore still follows the particle inside the silicon.
- Not settled by the data, each a single constant in `barrel.js` (see `OPEN_DECISIONS.md`): which sensor axis runs along the beam (`BARREL_SENSOR.alongBeam`, default x), where along the barrel the sensor sits (`BARREL_SENSOR.z`, default flush with the end), and the luminous region's transverse size (`BARREL.luminousRadius`, drawing only).
- No new pixel response is added; charge is PixelAV output only.
