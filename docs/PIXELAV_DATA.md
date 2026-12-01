# PixelAV simulated events in the viewer

The viewer shows real **PixelAV simulated** events:
- the truth straight track,
- the collected charge per pixel (electrons), on the pads and as bars,
- the charge's evolution over the 20 time slices,
- a 2D top-view pixel map of the charge, with markers for the surface impact, midplane crossing and exit.

Source dataset used during development (not in this repository):

```
dataset_2su_-9_9_48x192_50x12P5_parquets/{test,train}/part.N.parquet   (100 files, 14 GB)
```

To try the viewer without it, run `npm run sample`, which serves 6 real events from `tests/fixtures/pixelav/`. Installation steps are in [SETUP.md](SETUP.md).

## Quick start

```bash
source .venv/bin/activate                    # any Python ≥ 3.9 with pyarrow + numpy (see SETUP.md)
# convert a couple of files first (≈ 15 s and ≈ 1 GB RAM per file):
npm run convert:pixelav -- /path/to/dataset_2su_-9_9_48x192_50x12P5_parquets --split test --limit 2
# or everything (≈ 1.5 GB output; --jobs N uses ≈ 1 GB RAM per worker):
npm run convert:pixelav -- /path/to/dataset_2su_-9_9_48x192_50x12P5_parquets --jobs 4
npm run dev                                  # serves ./data/pixelav at /data/pixelav/
```

Open http://127.0.0.1:5173/; the first event loads automatically.
You can also link straight to an event: `http://127.0.0.1:5173/?file=test/part.0&event=42`.

The converter writes to `data/pixelav/` by default (git-ignored). It is incremental: unchanged files are skipped.
- To write elsewhere, use `--out DIR`.
- To serve another folder, run `PIXELAV_DATA=DIR npm run dev`.

## Published datasets and references

- **PixelAV:** M. Swartz, "CMS pixel simulations", *Nucl. Instrum. Meth. A* 511 (2003) 88–91, [doi:10.1016/S0168-9002(03)01757-1](https://doi.org/10.1016/S0168-9002(03)01757-1). See also [CERN CDS record 687440](https://cds.cern.ch/record/687440?ln=en).
- **Datasets:** *Smartpixels co-design datasets*, Zenodo, [doi:10.5281/zenodo.17180303](https://doi.org/10.5281/zenodo.17180303) (CC BY 4.0), with coordinate diagrams `SP_coordinates.pdf` and `y-local_coordinate.pdf`.

**The dataset used here is not in that record.** The Zenodo files are 21 × 13 arrays (`recon3D`, shaped `(20, 13, 21)` as time, y, x), about 171 GB in total. This viewer's `dataset_2su_…_48x192_50x12P5` has a larger window and extra columns (`offset1`, `offset2`, `*_atEdge`). The project maintainer confirms it was produced with the same settings as the record (200 ps slices, 3.8 T, barrel), so the statements below apply to it.

| Topic | Zenodo record | Checked on this dataset (1,500 events) |
|---|---|---|
| Sensor | S2 is 50 × 12.5 × 100 µm, 100 V bias | Same pitch and thickness |
| Time slices | 20 slices of 200 ps (4 ns in total) | 20 slices; charge is cumulative and reaches its final value at slice 10 |
| Magnetic field | 3.8 T, parallel to sensor X (barrel) | The unexplained charge shift is along Y, as a Lorentz drift in this field would be |
| Track position | Entry and midplane impact points, in µm | `midplane = entry − 50 · cot`, exact |
| Angles | `cotAlpha` in x–z, `cotBeta` in y–z (bending plane) | Used directly for the drawn track |
| `n_x`, `n_y`, `n_z` | Described as a unit vector | **Not unit length here** (0.04 to 36), so the viewer does not use them for the direction |
| `number_eh_pairs` | Pairs created in the active volume | Equals the final total charge |
| `pt` | GeV; the sign gives the particle's charge sign | Range −5.0 to 5.0. The barrel view bends the track with it: radius \|pT\|/(0.3·B), side set by the sign |
| `y-local` | Described as mm from the array centre to the centre of a flat module | Here it is where the **track** crosses the module, from its tangent point: `cotBeta = −tan(atan(u/R) − asin(r·0.3B/(2·pT)))` with u = y-local, R = 30 mm, B = 3.8 T holds to 1.7e-6, and adding `y-entry` breaks it. The barrel view uses it (see [OPEN_DECISIONS](OPEN_DECISIONS.md) §5) |

**Still open after reading these sources:** the (x, y) origin on the 48 × 192 array, the readout face, the size and sign of the expected Lorentz drift, the start time of slice 0, and the charge units. The record states no temperature, threshold or noise. It also lists the irradiated sensors inconsistently (S2 in the text, S1 in its table).

## Why convert, and how memory stays bounded

Each source file holds 5000 events in **one row group**, as **184,341 columns**: 21 truth columns plus 20 time slices × 9216 pixels.
- The Parquet footer alone is about 100 MB, so opening a file costs about 0.7 GB of RAM.
- Reading even one event touches every column chunk.

A browser can't do this sensibly. The charge is very sparse, though: about 0.2 % of pixels are non-zero, typically 30–60 pixels per slice. So:

| Step | What is read | Peak memory |
|---|---|---|
| Convert (once) | One file per worker process. Truth columns first, then the pixel columns in chunks of 2304 columns, each reduced to its non-zero entries immediately. The worker exits after each file, which frees the footer memory. | ≈ 1.1 GB per worker (measured) |
| Browse | `manifest.json` (a few KB), then one file's index (≈ 0.9 MB: offsets and truth), then **one event per HTTP Range request (≈ 3–5 KB)** | Tiny. LRU caches keep 4 indexes and 64 events. |

Full dataset (100 files, 499,743 events): converted in **7.6 min with `--jobs 4`**, peak **1.1 GB RSS per worker**, giving **1.5 GB of sparse data** (from 14 GB of Parquet).

Measured on `test/part.0.parquet`: 143 MB of Parquet became 14.8 MB of sparse events plus a 0.9 MB index, in 13 s. Conversion is **exact for the integer charges** (essentially all values). Charges are stored as float32, so the rare non-integer values, such as −0.1 e⁻ (≈ 0.04 % of non-zero entries), carry about 1e-7 relative rounding. `scripts/test_pixelav_convert.py` checks decoded slices against the Parquet values cast to float32.

The dev server streams files and answers single `Range` requests with `206 Partial Content`. If a server ignores Range, the loader still works but downloads the whole events file, and `pixelSensorDebug.dataStats.fullFileFallbacks` counts it.

## File format (`pixelav-sparse-v1`)

All values are little-endian.

- `manifest.json`: geometry, `truthColumns`, `slices`, and the file list with split, name, events and paths. It also records each file's QA residual (below).
- `<split>/<stem>.index.bin`, in order:
  - `"PXAVIDX1"`
  - `u32 nEvents`, `u32 nTruth`
  - `f64[nEvents+1]` byte offsets
  - `f64[nTruth][nEvents]` truth values, column-major (booleans stored as 0/1)
- `<split>/<stem>.events.bin`: concatenated records. Each record is:
  - `u32 event`, `u16 nSlices`, `u16 0`
  - then, for each slice: `u32 count`, `u16[count]` pixel indices (plus one `u16` of padding if `count` is odd), `f32[count]` electrons.
  - `count = 0xFFFFFFFF` means "identical to the previous slice". Charge saturates after about slice 10, so the late slices cost 4 bytes each.

Pixel index: `p = iy·48 + ix`, and the source column is `t·9216 + p`. This was verified on the data: the charge centroid correlates with truth at r = 0.996, while the transposed layout gives r ≈ 0. So the indices are the viewer's zero-based (ix, iy) with no transpose.

## Coordinate mapping (PixelAV → viewer)

| PixelAV | Viewer |
|---|---|
| top surface `z = 100`, midplane `50`, bottom `0` | `z − 100` → 0 / −50 / −100 |
| `cotAlpha = n_x/n_z`, `cotBeta = n_y/n_z` (n_z < 0, moving toward −z) | `tan θX = −cotAlpha`, `tan θY = −cotBeta` |
| `x-entry`, `y-entry` at the top surface | the line's top crossing |
| `(x, y) = (0, 0)` | **centre of pixel (23, 95)** = viewer (−25, −6.25) µm, set in `PIXELAV_ORIGIN` in `src/pixelav.js` |

All of these are covered by `tests/pixelav.test.js`, which uses real events. For example, the drawn line passes through the truth `x/y-midplane` to within 1e-6 µm.

**Origin convention: please confirm.** On test/part.0, the charge centroid minus the truth midplane, measured relative to the array centre, is (−24.7, −22.2) µm. It does not depend on cotα, cotβ, pT or the offsets, and it is the same in all 100 files: x from −25.8 to −24.3 µm, y from −22.4 to −22.0 µm (`qaCentroidMinusTruthMidplaneUm` in the manifest, measured relative to the array centre). Taking the origin at the centre of pixel (23, 95) removes the x part exactly, since 25 µm is half the 50 µm pitch. It leaves a constant ≈ −16 µm shift in y, which looks like Lorentz drift, and the viewer deliberately does **not** remove it. The UI shows "centroid − truth mid" for every event. To change the convention, edit the single constant `PIXELAV_ORIGIN`.

A later check on 1,500 events found a weak dependence of the y shift on cotβ (about −1.4 µm per unit of cotβ), which a pure constant would not show. Recheck it when confirming the origin.

**Readout face.** The charge is drawn on the entry face, which is the viewer's top (z = 0) and PixelAV z = 100. The data support this. For steep tracks (|cotα| > 5, 800 events), the charge collected in the first time slice has its centroid at 0.31 of the way along the track from the entry face, while the final charge sits at 0.50. So the charge produced near the entry face reaches the pixels first, which puts the implants on that face. Please confirm with the PixelAV configuration.

Data angles reach about ±84° (|cotα| up to about 9.8).

## What is simulated and what is not

- **Simulated (PixelAV):** per-pixel collected charge in electrons, cumulative over 20 time slices, and the truth track parameters.
- **Display only:**
  - the colour map (log scale up to the event's maximum pixel),
  - the bar heights (linear in charge, with the event's maximum shown as 400 µm of display height; this height is not a z coordinate),
  - the Z exaggeration,
  - the start height above the sensor (`z0`, which only moves the start point along the truth line).
- There is no demo source or made-up pixel response; PixelAV is the only data source.
- **Negative charge is real data and is drawn.** In a 2,000-event sample (4 files), every event has negative pixels in slices 0–10, none from slice 11 on, down to −2,333 e⁻ and typically about 8 % of the event's maximum. The 3D charge bars still show positive charge only.
- **Not interpreted:** columns such as `offset1/2` and `*_atEdge` are shown as stored. In the barrel view, `y-local` places the sensor and `pt` bends the track. From the data, `offset1` tracks y-midplane and `offset2` tracks x-midplane (r ≈ 0.98).

## Tests

```bash
npm test                                   # JS: decoder, mapping, loader, Range, server (uses tests/fixtures/pixelav)
npm run test:converter                     # Python: synthetic round trip
PIXELAV_SOURCE=/path/to/dataset_... npm run test:converter   # + float32-exact check vs real parquet, refreshes the fixture
```
