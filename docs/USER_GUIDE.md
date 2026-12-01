# User guide

Start the viewer as described in the [README](../README.md) and open http://127.0.0.1:5173/.

## The screen

| Area | What it holds |
|---|---|
| **Top bar** | Switch between **2D**, **3D** and **Barrel**, and **Save PNG** of the current view |
| **Toolbar** | Options of the current view |
| **View** | The sensor, with the charge colour scale beside it |
| **Playback bar** | Play, Restart, and the Particle and Charge sliders |
| **Side panel** | **Event**, **Show**, and collapsible **Event details**, **Track** and **About this view** |

## Choosing an event

In **Event**, pick a **File**, then use ◀ and ▶, type an event number, or press ⤨ for a random event. Below them you always see the event's total **Charge**, the number of **Pixels** shown, and **cotα · cotβ**.

**Find by truth** steps through only the events whose PixelAV truth lies in the ranges you set: **|pT|** in GeV (either charge sign), **cot α** and **cot β**. Leave a field empty for no limit. The line between its ◀ and ▶ says how many events of the file match and where the current one is among them; the search wraps around the file. It reads the file's index, so it is instant and fetches no event. Examples: |pT| ≤ 0.1 GeV gives tracks that visibly curl in the barrel view (291 of 5,000 in `test/part.0`); cot α ≥ 9 (or ≤ −9, a second search) gives the longest clusters. Use the event numbers you find with the tour's `&events=` and `&featured=`.

Open **Event details** for the truth values and charge statistics, and **Track** for the surface, midplane and exit positions, the pixels they fall in, and the path length in silicon.

## Reading the charge

Pixels are coloured by **PixelAV simulated charge** in electrons, on a signed log scale:

- **Viridis** (purple to yellow) is positive charge.
- **Rose** is negative charge. It is real simulation output, and appears in the early time slices.
- The scale is fixed per event, so a colour keeps its meaning across time slices.

## The 2D view

A top view of all 48 × 192 pixels at true proportions, so each pixel is drawn four times wider than tall.

| Control | Action |
|---|---|
| **Full sensor / Zoom to track** | Frame the whole sensor, or the track and its charge |
| **µm / pixels** | Label the axes in µm, or in pixels counted from the sensor centre (x −24 to 24, y −96 to 96) |
| Mouse wheel | Zoom about the cursor |
| Drag | Move the map when zoomed in |
| Hover | Show the pixel's address, position and charge in the toolbar |

Axis values in **pixels** are distances from the centre. Pixel **addresses**, as in `px (17, 89)`, stay zero-based (x 0–47, y 0–191), matching the dataset.

## The 3D view

| Control | Action |
|---|---|
| **Full sensor / Zoom to track** | Frame the whole sensor, or the track and its charge |
| **Iso / Top / X–Z / Y–Z** | Set the camera direction |
| **Z** | Stretch the 100 µm thickness on screen (display only) |
| Drag | Rotate |
| Right-drag or Shift+drag | Move |
| Mouse wheel | Zoom |

The toolbar shows the current azimuth and elevation. Charge bars rise above the surface, with height proportional to positive charge; this height is not a z coordinate.

## The barrel view

Shows the one 48 × 192 sensor group on the **whole silicon pixel barrel** (radius R = 30 mm, length L = 518 mm) and the event's truth track extended back to the beam axis. It needs WebGL; without it the Barrel button opens the 3D view instead.

| Control | Action |
|---|---|
| **Whole barrel / Sensor close-up / End-on** | Frame the 518 mm barrel, the 2.4 mm sensor where the track enters it, or look along the beam to see the track bend in the transverse plane |
| Drag, right-drag, wheel | Rotate, move, zoom (the key **0** reframes the whole barrel). The wheel zooms toward what is under the cursor and slows down as it gets close, so you can go from the whole barrel to the sensor without panning; it passes through the see-through barrel shell but stops just before the sensor |
| **Luminous region** | The 1 × 1 × 1 mm cube at the centre of the barrel where collisions happen. In this dataset every track starts at its centre point (see below) |
| **Dimensions** | R, L, the axis, the z ends, the vertex and the sensor size |

What you see:

- The track runs **back** from the event's PixelAV crossing (`cotα`, `cotβ`, entry point) to its closest approach to the beam axis, the **vertex**. Outside the sensor it is a **helix** in the 3.8 T field: its radius ρ = |pT| / (0.3 × 3.8 T) comes from the event's pT (shown on the vertex label), and it bends toward the side set by the sign of pT. **End-on** shows the bend best; it is clear for low-pT tracks (ρ of a few cm) and slight above about 1 GeV, so zoom in. Inside the 100 µm of silicon the track is the PixelAV straight line. The **Track** panel gives the vertex z, its impact parameter (distance from the axis), and whether it lies in the luminous region (always, for the dataset: every track starts at its centre point, within 0.5 µm across the beam and a few µm along it).
- Where the sensor sits comes from the event where the data allows it (evidence in [OPEN_DECISIONS](OPEN_DECISIONS.md) §5):
  - **Around the module:** the track crosses the flat module at the event's `y-local` from its tangent point. The dashed line shows that distance and the sensor label gives the value. The module is flat, so away from the tangent point the sensor sits up to about 1 mm outside the drawn cylinder.
  - **Along the beam:** each event gives the distance between the vertex and the hit along the beam (cot θ times the curved path length, with cot θ = cotα/√(1+cot²β)), and the dataset as a whole shows a point-like vertex with hits spread evenly over |z| ≤ 259 mm. So the vertex is at z = 0 and the sensor sits where the track crosses, anywhere along the 518 mm barrel. Near an end the sensor can overhang it by up to 1.2 mm.
  - **Around the beam (azimuth):** not in the data, so always at the top.
  Only the position changes; the sensor's pixel addresses and axes do not.
- The sensor's 50 µm axis (x) runs **along the beam**, y runs around the barrel, and the top face looks at the beam axis.
- The charge colours, threshold, time slices and **Play** work as in the other views. The particle flies from the vertex to the sensor, then through the silicon while the charge builds up.
- No Z stretch is applied: the 100 µm thickness is drawn true, so the sensor is a thin flat tile.
- With the helix the track reaches the beam axis: the impact parameter is below 1 µm for every event of the dataset. A straight line would miss it by a median 1.1 mm. Multiple scattering and energy loss are not modelled.

## Playback

- **Play** and **Restart** run the animation. **Loop** repeats it.
- **Particle** moves the particle along its track.
- **Charge** selects one of the 20 cumulative time slices.
- The **chain** between the two sliders links them:
  - **Closed** (default): they move together. The slices are spread over the particle's path through the silicon, and no charge is shown before impact.
  - **Open**: they move independently, and **Charge vs time** plays the slices alone.

The link is a way of showing the sequence, not a physical time axis: the particle crosses the sensor much faster than the charge is collected.

## Show

Only **Grid and central axes** is on when the viewer opens.

| Group | Tick | Draws |
|---|---|---|
| **Trajectory** | Outside the sensor | The path before it enters the silicon, and after a side exit |
| | Inside the sensor | The path through the silicon |
| **Crossing points** | Surface, Midplane, Exit | Where the track crosses z = 0, −50 and −100 µm, with the pixel |
| **Pixels** | Grid and central axes | Pixel boundaries and the x = 0, y = 0 axes |
| | Crossed by the track | A thin red border on the pixels the path passes through (geometric, not charge) |
| | Hide \|q\| ≤ N e⁻ | Hides pixels at or below this charge magnitude, for both signs |
| **3D scene** (3D only) | Charge bars | Bars above the charged pixels |
| | Midplane sheet | The plane at z = −50 µm |
| | Dimensions | Sensor sizes and first and last row and column |

The threshold changes only what is drawn. Totals, the colour scale and the data are unchanged, and hovering over a hidden pixel still shows its charge.

## Guided tour (for talks)

Open **`?tour`** for a 72-second animation of the viewer, full window, paced for an audience. Each part has a heading, and short notes pop up under it one at a time with the numbers that matter (radius of curvature, pixel counts, crossings). There is no title card. The tour shows the barrel with several events whose tracks grow from the beam axis and orbits it. It then swings round to look **end-on** along the beam, where the 3.8 T field bends the tracks visibly, and flies into one sensor. Last, it shows that event in **3D** (the charge builds up over the time slices) and in the **2D** map.

| Address | What it does |
|---|---|
| `?tour` | Plays once |
| `?tour=loop` | Plays in a loop, for a booth or a screen |
| `?tour=capture` | Waits to be driven frame by frame by `npm run record:tour` |
| `&events=0,4,9&featured=9` | Which events of the file to show (default: 10 low-pT events of both charges, so the helices bend; at most 16), and which one to zoom into (default: the one with the most pixels above threshold) |
| `&file=test/part.0` | Which file the events come from |

`Space` pauses, `Esc` returns to the normal viewer (the mouse and the viewer's zoom and rotate keys are off during the tour). The tour also pauses while its tab is hidden, so you can switch to your slides and back.

Everything shown is the events' PixelAV data. Four display choices are named on screen, in the footnote or the notes:

- **The events are independent** single-particle simulations, drawn together on one barrel. They are not one collision.
- **Which events.** By default the tour picks events from the lowest 40 % in |pT| of each charge sign, spread evenly over that range and alternating in sign. Low pT bends most, and opposite charges bend opposite ways. The events themselves are not changed.
- **Where they sit around the beam.** The data gives no azimuth, so the other events are spread evenly, and the featured event stays at the top as in the barrel view. Turning a whole track about the beam axis keeps it a valid helix in the field.
- **The charge time slices follow the particle**, as with the lock in the normal viewer. The slices are 200 ps each, much longer than the crossing, and the 3D thickness is stretched ×5.

**Make a video.** `npm run record:tour` writes `tour.mp4` (1920 × 1080, 30 fps, H.264). It needs Chrome, ffmpeg and Node 22, and runs headless, frame by frame, so the video is smooth on any machine (a few minutes for the full tour). It uses the converted data if there is any, otherwise the 6 example events, and overwrites the output file. Options:

```bash
npm run record:tour -- --out demo.mp4 --size 1280x720 --fps 25
npm run record:tour -- --sample                      # the 6 example events
npm run record:tour -- --events 0,4,9,12 --featured 9
npm run record:tour -- --from 40 --to 56             # only the 3D part
npm run record:tour -- --frames /tmp/frames          # PNG frames instead of a video
npm run record:tour -- --url http://127.0.0.1:5173/  # a viewer already running on this machine
```

**The README preview.** `assets/tour.webp` (animated, plays on the GitHub page) and `assets/tour.mp4` (720p) are web copies of a full recording. To refresh them after changing the tour:

```bash
npm run record:tour
ffmpeg -i tour.mp4 -vf scale=1280:720:flags=lanczos -c:v libx264 -preset slow -crf 26 \
  -pix_fmt yuv420p -movflags +faststart -an assets/tour.mp4
ffmpeg -i tour.mp4 -vf "fps=10,scale=960:540:flags=lanczos" -c:v libwebp_anim -q:v 80 \
  -compression_level 6 -preset picture -loop 0 assets/tour.webp
```

## Keyboard

Click the view first, or reach it with `Tab`.

| Key | 2D | 3D |
|---|---|---|
| `+` / `−` | Zoom | Zoom |
| Arrow keys | Move (when zoomed in) | Rotate |
| `0` | Full sensor | Full sensor |
| `Space` | Play or pause | Play or pause |

## Shareable links

The address bar keeps the current event and main options, so you can copy it to share a view.

| Parameter | Meaning |
|---|---|
| `file=test/part.0` | File |
| `event=42` | Event number |
| `view=3d` | Open in 3D |
| `view=barrel` | Open the barrel view |
| `units=px` | Pixel axes in 2D |
| `fit=track` | Zoom to the track in 2D |
| `renderer=2d` | Force the fallback renderer |
| `tour` | The guided tour (see above) |

Example: `http://127.0.0.1:5173/?file=test/part.0&event=42&fit=track`
