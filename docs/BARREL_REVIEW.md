# Reviewing the barrel view

This guide is for someone checking the **Barrel** tab: which parts are measured from the PixelAV dataset, which come from the detector drawing, which are conventions, and how to check each one yourself. Evidence tables with the full derivations are in [OPEN_DECISIONS.md](OPEN_DECISIONS.md) §5.

The barrel tab **displays** PixelAV output. It simulates nothing: the charge is PixelAV's, and the track is the event's truth line, extended back to the beam axis.

## 1. Set up (5 minutes)

```bash
npm test                     # unit tests, including tests/barrel.test.js
npm run check:barrel         # recompute the dataset-wide evidence (needs the converted data)
npm run check:barrel -- --sample   # the per-event checks on the 6 example events in the repository
npm run dev                  # then open http://127.0.0.1:5173/?view=barrel
```

`npm run check:barrel` reads only the truth columns of every event (about 500,000, in about a second) and runs them through the viewer's own code, `src/barrel.js`, so it checks what is drawn, not a separate calculation. Each numbered check prints the measured value next to the expected one; below them it shows how much worse check 3 gets with R or B slightly changed, and the hits per 20 mm along the beam. The exit code is 1 if any check fails. On the 6 example events the four statistical checks (1, 2, 9, 12) print `n/a`: they need the full dataset.

In the browser, the three cameras in the toolbar are the useful ones: **Whole barrel**, **Sensor close-up**, and **End-on**, which looks along the beam and shows the bend in the 3.8 T field. **Find by truth** in the Event panel steps through events in a pT, cot α, cot β range: |pT| ≤ 0.1 GeV gives tracks that curl visibly.

## 2. What is drawn, and where it comes from

| What | Source | Where in the code | How to check |
|---|---|---|---|
| **Track from the vertex to the sensor is a helix**, radius ρ = \|pT\| / (0.3 · B), bending to the side −sign(pT), ending on the PixelAV crossing with the PixelAV direction | **Data.** With it the track reaches the beam axis within 0.53 µm on every event; a straight line misses it by a median 1.1 mm | `helixTo`, `closestApproach` in `src/barrel.js` | `check:barrel` checks 4–7; tests "helix: radius …", "real PixelAV events: …" |
| **Where around the module the sensor sits:** the track crosses the flat module at the event's `y-local` from the module's tangent point on the barrel | **Data, exact.** cot β = −tan(atan(u/R) − asin(r·0.3B/(2pT))), u = y-local, r = √(R² + u²), fits all events to an rms of 1.7 × 10⁻⁶. Adding `y-entry` makes it about 1000× worse (from the original analysis; not recomputed by the script), so y-local is the crossing point, not the array centre | `barrelPlacement` (`offset`) in `src/barrel.js` | `check:barrel` check 3; test "around the module: …" |
| **R = 30 mm, B = 3.8 T** | **Data.** The fit above fixes R = 30.000 mm and B = 3.800 T. The PixelAV notes give 3.8 T parallel to sensor X | `BARREL.radius`, `BARREL.field` | `check:barrel` check 3 and the sensitivity rows under it: R off by 0.1 mm gives an rms of 6 × 10⁻⁴, B off by 0.01 T gives 3 × 10⁻⁴ (vs 1.7 × 10⁻⁶). The script evaluates the relation at the constants; it does not fit them |
| **The 50 µm axis (x) runs along the beam**, y around the barrel | **Data.** y-local correlates with cot β (r = −0.85) and not with cot α (r = −0.001). Agrees with the PixelAV notes (field along sensor X, i.e. the barrel axis) | `BARREL_SENSOR.alongBeam = 'x'` | `check:barrel` checks 1–2; test "alongBeam y swaps …" for the alternative |
| **Along the beam: vertex at z = 0; barrel L = 518 mm** | **Data for the distance, inference for the vertex.** No column gives an event's z; the data give only the vertex-to-hit distance along the beam. Over all 499,743 events that distance fills \|Δz\| ≤ 259.000 mm **uniformly** and stops there with a hard edge (518.0 mm in all; the dimensioned drawing says 518.2 mm). Reading the edge as the barrel's end, with every track from one point, gives the vertex at z = 0 and L = 518 mm. A generator that cut on the angle instead (\|cot θ\| ≤ L/2R from any vertex) would give the same distribution; see §3. Either way the 400 mm / ±100 mm sketch is ruled out: it predicts a trapezoid | `BARREL.halfLength`, `barrelPlacement` (`z`) | `check:barrel` checks 8–12 and the per-20 mm table it prints |
| **Luminous region: a 1 × 1 × 1 mm cube** at the centre | **Size from the drawing; the start point from the data across the beam.** Every track starts within 0.53 µm of the beam axis. Along the beam the same holds only under the reading above (a vertex spread would blur the 259.000 mm edge) | `BARREL.luminousHalf` | `check:barrel` checks 4, 8–9 |
| **Inside the 100 µm of silicon the track is straight** | **Data:** the PixelAV truth line. The helix would bend by less than 0.5 µm over that distance | `barrelTrack` (`top`, `mid`, `exit`) | Same crossings and pixels as the 2D and 3D tabs |
| **Azimuth around the beam: the top of the barrel** | **Convention.** Not in the data; the barrel and field are symmetric about the axis, so nothing shown depends on it | `localToBarrel` in `src/barrel.js` (the sensor at radius R, above the axis) | — |
| **One sensor group, flat in its module plane** | **Display.** The barrel's full tiling is not drawn. Away from its tangent point the flat sensor sits outside the drawn cylinder, by up to 1.1 mm at the largest y-local; the dashed line shows the tangent point → y-local distance | `localToBarrel` | Visible in **End-on** |
| **Not modelled between the vertex and the sensor** | Multiple scattering, energy loss, delta rays in the track drawn there (the charge inside the sensor is PixelAV's own) | — | — |

Display choices with no physics content: the 1.5 px track width, colours, round dots, label positions, the camera presets, and no Z stretch (the 100 µm thickness is drawn true). The guided tour (`?tour`) adds four more, all named on screen: independent single-particle events shown together, low-pT events chosen by default (so the helices bend visibly), their azimuths spread about the beam, and the charge time slices paced with the particle.

## 3. Things worth a second opinion

These are where the data constrains the picture but a detector person may know more:

1. **Is y-local measured from the module's tangent point at R = 30 mm** in the generator, as the fit implies, or from another reference that happens to fit equally well?
2. **The field direction.** Over the whole dataset the circle through the beam axis is always on the side −sign(pT). That fixes the sign convention between pT and the bend; is it the expected one for the 3.8 T barrel?
3. **The luminous region's size** (1 mm) comes from the drawing only. The data says the generator used its centre point, so the size never matters for a track; it is only drawn.
4. **The 518 mm length and the vertex at z = 0** come from the hit distribution, not a geometry file. The data cannot tell a 518 mm barrel hit from one point from a cut \|cot θ\| ≤ 8.633 on the generated direction: both give hits uniform in \|Δz\| ≤ 259 mm. A geometry file or the generator settings would settle it.

## 4. Is the rest of the viewer affected?

No, as far as anything the 2D and 3D tabs compute or draw. Precisely:

- **What the 2D and 3D tabs share with the barrel.** `src/main.js` imports the pure functions of `src/barrel.js` on every tab, but calls them only for the barrel readout. The barrel renderer (`src/barrel3d.js`) and the tour (`src/tourPlayer.js`) load only when opened. The barrel renderer reads the shared state and never writes it; the tour writes it, but only on a `?tour` page.
- **Shared code the barrel work touched.** Commit `970aec9` moved two helpers from `src/renderer3d.js` to `src/threeUtils.js` and the pad colouring to `fillPixelRgba` in `src/chargeColors.js` (same colours, same rule, unit-tested), and added barrel constants to `src/sceneTransform.js`. Commit `70595d0` added the tour hooks to `src/main.js` and `src/dataPanel.js`. The Find-by-truth change added a read-only `column()` accessor to `decodeIndex` in `src/pixelav.js`. `src/geometry.js`, `src/pixelMap2d.js` and `src/eventSource.js` are unchanged since before the barrel view.
- **A one-off check, not in the repository.** The code before the barrel view (`0069fde`) and the current code were run side by side on the 6 example events: identical computed values (track, crossings, pixels crossed, charge, map window, camera) and identical 2D and 3D images, with all overlays on, and also after visiting the barrel tab. The only differences were three or four colour values out of 3.6 million, off by one, which the old code also shows against itself between runs (software rendering). To repeat it, check out `0069fde` in a worktree and compare `pixelSensorDebug` values and screenshots with `scripts/qa-browser.mjs`.

The barrel view's own commits are `970aec9` (first version) and `a70bf61` (helix, y-local, 518 mm); the tour and its display changes are `70595d0`.

## 5. Open questions for the dataset's author

Questions 1–3 affect **every** tab, question 4 the barrel tab, and only the person who generated the data can settle them. Each choice is implemented as one reversible constant and shown in the UI rather than hidden. Details: [OPEN_DECISIONS.md](OPEN_DECISIONS.md) §1–4 and [PIXELAV_DATA.md](PIXELAV_DATA.md).

A note ready to send:

> Hello. We are building a viewer for the smart-pixel PixelAV dataset `dataset_2su_-9_9_48x192_50x12P5_parquets` (48 × 192 pixels, 50 × 12.5 × 100 µm) and would be grateful for a few conventions we could not settle from the data:
>
> 1. **Origin.** Where is PixelAV (x, y) = (0, 0) on the 48 × 192 array? The charge centroid minus the truth midplane, measured from the array centre, is about (−25, −22) µm in all 100 files (x from −25.8 to −24.3, y from −22.4 to −22.0 µm). Taking the origin at the centre of pixel (23, 95) removes the x part exactly; is that the convention?
> 2. **Readout face.** Are the collecting implants on the entry face (PixelAV z = 100)? For steep tracks the slice-0 charge sits 0.31 of the way along the track from the entry face, which suggests so.
> 3. **The remaining y offset of about −16 µm.** Is it the Lorentz drift in the 3.8 T field along sensor X? It also shows a weak cot β dependence (about −1.4 µm per unit of cot β).
> 4. **Barrel geometry used to generate the tracks.** The data fit a helix from the beam axis with R = 30.000 mm and B = 3.800 T, with y-local measured from the module's tangent point. Along the beam, the vertex-to-hit distance is uniform over |Δz| ≤ 259 mm. Is that a 518 mm barrel hit from a point at its centre, or a cut on the generated angle? Is there a geometry file?
> 5. **Smaller points.** When does time slice 0 start relative to the crossing? `n_x`, `n_y`, `n_z` are described as a unit vector, but their length ranges from 0.04 to 36 here; we use `cotAlpha` and `cotBeta` instead. Is that right?
>
> Thank you.
