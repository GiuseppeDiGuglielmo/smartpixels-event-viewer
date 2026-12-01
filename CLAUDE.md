# Claude Code — Project instructions

You are working in **SmartPixels Event Viewer**, an interactive **particle-to-pixel silicon detector visualization** project. It displays PixelAV output; it does not simulate. The user is a detector/ASIC researcher and needs a credible visual illustration of how a charged particle crosses a pixel sensor, in addition to a path to real simulated data.

## First actions

1. Read `README.md` and `docs/PROJECT_SPEC.md` to understand the fixed detector dimensions and coordinate conventions.
2. Inspect `src/geometry.js` (physical math), `src/renderer.js` (display), and `src/main.js` (UI).
3. Run `npm test` before changing code.
4. Run `npm run dev`, open http://127.0.0.1:5173/, and verify the UI when browser tooling is available.

## Non-negotiable constraints

- One sensor **group** is **48 X pixels × 192 Y pixels** (9,216 pixels), NOT 192 × 768 for this viewer.
- X pitch = **50 µm**, Y pitch = **12.5 µm**, sensor thickness = **100 µm**.
- X,Y active footprint = `[-1200,1200) × [-1200,1200) µm²`.
- Top plane z = 0; midplane z = −50 µm; bottom z = −100 µm. Increasing negative z is farther into silicon.
- Particle starts at `(x0,y0,z0)`, with `z0 > 0` (above sensor). Define angles as independent slopes: `x(z) = x0 + (z0-z)*tan(thetaX)`, `y(z) = y0 + (z0-z)*tan(thetaY)`.
- Zero-based pixel coordinates: X 0..47, Y 0..191. Do not silently transpose axes or pixels. The 2D axis in pixel units is a distance from the sensor centre (x −24..24, y −96..96), not a pixel address.
- Visual Z stretch is rendering only. All computations use physical µm.
- PixelAV is the only data source: the illustrative Gaussian and the geometric demo source were removed. Do not add a made-up pixel response; the only charge shown is PixelAV simulated data.
- Do not quietly replace top-surface-hit semantics. If you add side entry / volume intersection, separate it clearly and test it.

## Code organization

- `src/geometry.js`: pure functions, no DOM, authoritative coordinates and mapping. Favor adding/testable physics or geometry here.
- `src/sceneTransform.js`: display-only physical→Three.js mapping (Z stretch lives here only). Tested.
- `src/renderer3d.js`: Three.js (WebGL) renderer; draws only what geometry.js returns.
- `src/renderer.js`: legacy 2D-canvas renderer (fallback, `?renderer=2d`); keep physical coordinates distinct from projected coordinates.
- `src/barrel.js`: barrel geometry (sensor placement on the R = 30 mm, L = 518 mm barrel from y-local, track extended back to the beam axis as a helix in 3.8 T from pT); pure, tested in `tests/barrel.test.js`. `src/barrel3d.js` draws it (`?view=barrel`); `src/threeUtils.js` holds helpers shared with `renderer3d.js`. Convention constants and their open questions: `docs/OPEN_DECISIONS.md` §5.
- `src/tour.js`: guided-tour timeline (`?tour`), pure and tested in `tests/tour.test.js`; `src/tourPlayer.js` plays it in the page; `scripts/record-tour.mjs` (`npm run record:tour`) records it to MP4 with headless Chrome + ffmpeg. The tour picks low-pT events by default and spreads the extra events in azimuth, both display choices only (named on screen); keep every drawn track and charge from PixelAV data.
- `src/pixelMap2d.js`: 2D top-view pixel map (the default view; `?view=3d` for 3D): pure layout/marker/label/axis-tick helpers plus canvas drawing. Tested in `tests/pixelMap2d.test.js`.
- `docs/SETUP.md`, `docs/USER_GUIDE.md`: install and usage docs. Update them when commands or controls change.
- `index.html` UI rule: controls that apply to one view carry `view-2d` / `view-3d` / `view-barrel` and are hidden in the others (`no-barrel` hides a control only in the barrel view); one name and colour per concept (Surface z = 0, Midplane z = −50 µm, Exit z = −100 µm) across toggles, legend, labels and readout.
- `src/pixelav.js`, `src/eventSource.js`, `src/dataPanel.js`: PixelAV simulated-event mode (decoder + mapping, Range loader, UI). Charge colours come only from loaded simulated events (`pixelShading`). `src/eventFilter.js` finds events by truth ranges from the index (pure, `tests/eventFilter.test.js`); it selects events, never changes one.
- `scripts/check-barrel.mjs` (`npm run check:barrel`): recomputes the dataset-wide evidence behind the barrel conventions with the viewer's own code. Rerun it after changing `src/barrel.js`; `docs/BARREL_REVIEW.md` is the reviewer's guide.
- `scripts/pixelav_convert.py`: Parquet → sparse converter (Python + pyarrow, see `requirements.txt`). Format and conventions: `docs/PIXELAV_DATA.md`.
- `vendor/three/`: unmodified Three.js r187 (MIT), loaded via the import map in index.html (including the `addons/lines/` wide lines used by the barrel tracks). No npm install.
- `src/main.js`: UI state, input validation, animation, interaction.
- `tests/*.test.js`: regression tests. Add tests for any new geometry or hit logic.
- `legacy/original-single-file.html`: untouched historical reference; useful if you need to compare visual behavior.
- `assets/reference-geometry.png`: original dimensioned drawing supplied by the user.

## Development guidance

- Prefer incremental, working changes with a short explanation of what changed.
- If migrating to Three.js, keep `src/geometry.js` and tests. Explicitly document the rendering dependency and update the run instructions.
- Support Linux and local development with minimal setup; the current app uses Node 20+ and no npm packages (Three.js is vendored).
- Do not commit personal agent state (`.omc/`, `.claude/CLAUDE.md`), datasets or credentials. Contribution rules are in `CONTRIBUTING.md`; unresolved physics conventions are in `docs/OPEN_DECISIONS.md`.
- Run `npm test` after edits. A change that only alters screenshots does not validate correct detector geometry.
- Prioritize a polished, accurate, interactive visualization for talks and demos.

## Recommended next task

Read `docs/HANDOVER_CLAUDE.md` for the current state, the open decisions (PixelAV origin and readout face) and the verification steps, including `npm run qa:browser` for UI checks. `docs/CLAUDE_START_PROMPT.md` is the completed milestone-1 prompt; don't re-run it. Ask the user for changes only if the requested behavior is scientifically ambiguous; preserve original defaults otherwise.
