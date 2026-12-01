# Open decisions

Conventions the data does not fully settle. Each is implemented in a reversible way and shown rather than hidden. If you know the PixelAV configuration, please open an issue with your source.

## 1. Where is PixelAV (x, y) = (0, 0) on the 48 × 192 array?

**Evidence** (`test/part.0`, 5000 events): the mean of charge centroid minus truth midplane, with truth taken as array-centred, is (−24.7 ± 0.3, −22.2 ± 0.1) µm. Across all 100 files it stays between −25.8 and −24.3 µm in x, and between −22.4 and −22.0 µm in y.

| Option | Effect |
|---|---|
| **A. Centre of pixel (23, 95)**, viewer (−25, −6.25) µm (**current**) | x residual about 0; leaves a y residual of about −16 µm |
| B. Array centre (0, 0) | Residuals of (−25, −22) µm remain visible |
| C. Empirical origin (−24.7, −22.2) µm | Forces the residual to zero and would hide a physical drift (not recommended) |

To change it, edit `PIXELAV_ORIGIN` in `src/pixelav.js`.

## 2. Which face holds the readout pixels?

The charge is drawn on the entry face (viewer z = 0, PixelAV z = 100). For steep tracks (|cotα| > 5, 800 events), the charge in slice 0 has its centroid 0.31 of the way along the track from the entry face, while the final charge sits at 0.50. Charge produced near the entry face therefore arrives first, which suggests the implants are on that face.

## 3. What is the y residual of about −16 µm?

It is shown, not corrected. The dataset uses a 3.8 T field along sensor X, so a Lorentz drift along Y is the likely explanation. Its expected size and sign have not been computed. A check on 1,500 events also found a weak dependence on cotβ (about −1.4 µm per unit of cotβ).

## 4. Smaller open points

- When slice 0 starts relative to the particle crossing.
- `n_x`, `n_y`, `n_z` are described as a unit vector in the [Zenodo record](https://zenodo.org/records/17180303), but their length here ranges from 0.04 to 36. The viewer uses `cotAlpha` and `cotBeta` for the direction.

See [PIXELAV_DATA.md](PIXELAV_DATA.md) for the full comparison.

## 5. Barrel view: orientation, placement, luminous region

Where the sensor sits on the barrel (`barrelPlacement` in `src/barrel.js`). What the data fixes is used; what it does not is one constant or rule, shown in the UI.

| Question | Current choice | Evidence and what changes it |
|---|---|---|
| Which sensor axis runs along the beam? | **x (50 µm)** along the beam, y around the barrel (`BARREL_SENSOR.alongBeam`) | **Supported by the data.** `y-local` correlates with `cotBeta` (r = −0.85) and not with `cotAlpha` (r = −0.001), so y is the r-φ direction. The sketch's cot α = L/R is longitudinal, and the PixelAV notes put the 3.8 T barrel field parallel to sensor X. `'y'` remains available and tested |
| Where around the module (r-φ)? | The track crosses the module at the event's **`y-local`** from its tangent point; the sensor centre is offset accordingly (`placement.offset` = y-local − where the track enters the sensor, at most ±0.19 mm apart) | **From the data, exactly.** On all events `cotBeta = −tan(atan(u/R) − asin(r·0.3B/(2·pT)))` with u = y-local, r = √(R² + u²), R = 30.000 mm, B = 3.800 T fits to an rms of 1.7e-6: a helix from the beam axis hitting a flat module tangent at R. Adding `y-entry` makes it 1000× worse, so y-local is the crossing point, not the array centre. With it, the helix the view draws (ρ = \|pT\|/(0.3·B), ending on the PixelAV crossing and direction) passes the beam axis within 0.53 µm on every event (median 0.014 µm); a straight line would miss by the sagitta r²·0.3B/(2\|pT\|), median 1.1 mm. Of the two circles that fit the crossing, the one through the axis is always on the side −sign(pT), so the field direction is consistent over the dataset |
| Where along the beam, and how long is the barrel? | Vertex at z = 0, the sensor where the helix crosses; barrel **L = 518 mm** (`BARREL.halfLength` = 259.0 mm). The clamp (`BARREL_SENSOR.maxZ`, the sensor may overhang an end by half its width) is never reached | **From the data for the distance; an inference for the vertex** (a generator cutting \|cot θ\| ≤ L/2R from any vertex would give the same distribution; `npm run check:barrel` recomputes the numbers below). No column gives one event's z, but with the vertex at z = 0 the crossings of all 499,743 events fill \|z\| ≤ 259.0 mm **uniformly** (flat in 20 mm bins, ~19,300 each) and stop at 259.000 mm on both sides with a hard edge (nothing beyond; R = 30.000 mm and B = 3.80 T, fixed by the helix fit, put it at ±0.003 mm). That is a point-like vertex and hits spread evenly over a 518 mm barrel, the dimensioned drawing A (518.2 mm, cot θ ≤ 8.65; the data give 518.0 mm). Sketch B (400 mm barrel, ±100 mm luminous region) predicts a trapezoid, flat only to ±100 mm and tailing to ±300 mm: ruled out. The largest cot θ = cotα/√(1+cot²β) is 8.632 = 259.0/30; `cotAlpha` itself reaches 9.99 only through the √(1+cot²β) factor |
| Azimuth around the beam? | Top of the barrel | **Not in the data**, and the barrel is symmetric in φ, so it does not change any physics shown |
| How big is the luminous region? | A 1 × 1 × 1 mm cube at the centre of the barrel (`BARREL.luminousHalf` = 0.5 mm), as in drawing A | **The size is from the drawing; where tracks start in it is from the data.** Every dataset track starts at the cube's centre point. Across the beam: the helix reaches the axis within 0.5 µm on every event, and the exact cotBeta–y-local relation (rms 1.7e-6) leaves no room for an offset, since 0.5 mm off the axis would change cotBeta by about 0.017. Along the beam: any spread would blur the hard edge at 259.000 mm; it is below a few µm (vertices spread over the full 1 mm would put about 960 events past it, and there are none). So, reading the edge as the barrel's end, the generator used the centre of the region, not its volume |

The sensor lies flat in the module plane, which touches the drawn barrel only at its tangent point (the dashed line runs from there to y-local). Away from it the sensor sits outside the cylinder, up to √(30² + 8.1²) − 30 ≈ 1.1 mm at the largest y-local. The barrel shows one sensor group, not the full tiling of the surface. From the vertex to the sensor the track is that helix; inside the 100 µm of silicon it stays the PixelAV straight line (the bending there is below 0.5 µm). Multiple scattering and energy loss are not modelled.
