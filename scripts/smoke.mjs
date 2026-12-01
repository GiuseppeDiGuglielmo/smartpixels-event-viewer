#!/usr/bin/env node
// Browser smoke test: serves the 6 bundled example events, opens the
// 2D, 3D and barrel views in headless Chrome and checks that the page loads
// without exceptions, shows an event, that the display-only Z stretch never
// changes the physical trace, and that the barrel view places the sensor from
// y-local, bends the track back to the beam axis and frames the End-on preset, and
// that the guided tour (?tour) steps through its three views and plays, pauses and exits live. Needs Chrome (CHROME=/path overrides) and Node 22+.
//
//   npm run test:smoke
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const port = Number(process.env.SMOKE_PORT ?? 5199);
const out = mkdtempSync(join(tmpdir(), 'smoke-'));
const server = spawn(process.execPath, ['scripts/dev-server.mjs', '--sample'], {
  env: { ...process.env, PORT: String(port) }, stdio: 'ignore',
});
const stopServer = () => { try { server.kill(); } catch { /* already gone */ } rmSync(out, { recursive: true, force: true }); };
process.on('exit', stopServer);

const base = `http://127.0.0.1:${port}/`;
for (let i = 0; ; i++) {
  try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ }
  if (i > 40) { console.error('smoke: server did not start'); process.exit(2); }
  await new Promise((r) => setTimeout(r, 250));
}

const common = [
  { wait: 2500, expect: 'pixelSensorDebug.event !== null' },
  { expect: 'pixelSensorDebug.dataStats !== null' },
];
// Same physical trace and pixel addresses at any Z stretch (display only).
const snapshot = 'JSON.stringify([pixelSensorDebug.trace, pixelSensorDebug.volume, pixelSensorDebug.traversed])';
const stretchCheck = [
  { js: 'window.__before = ' + snapshot + ', "saved"' },
  { set: { zStretch: 12 }, wait: 800, expect: 'pixelSensorDebug.state.zStretch === 12' },
  { expect: `${snapshot} === window.__before` },
  { set: { zStretch: 1 }, wait: 800, expect: `${snapshot} === window.__before` },
];
// Barrel view, for every example event: the track crosses the module at the event's y-local,
// and along the beam so the vertex is at z = 0, the crossing within the 518 mm barrel.
const barrelEvents = [0, 1, 2, 3, 4, 5].map((i) => ({
  set: { eventIndex: i },
  wait: 700,
  expect: `(() => { const b = pixelSensorDebug.barrel; return pixelSensorDebug.event.eventIndex === ${i} && Math.abs(b.top.z - pixelSensorDebug.event.truth['y-local'] * 1000) < 1e-6 && Math.abs(b.vertex.x) < 1e-6 && Math.abs(b.top.x) <= 259000; })()`,
}));
const closeUpOnSensor = "Math.abs(pixelSensorDebug.barrelView.cameraTarget[0] - pixelSensorDebug.barrel.top.x / 1000) < 0.5";
const runs = [
  {
    name: '2D',
    url: base,
    steps: [
      ...common,
      { expect: "pixelSensorDebug.state.view === '2d'" },
      // Find by truth: |pT| ≤ 0.2 GeV matches examples 0, 1 and 2; the next match after event 0 is event 1.
      { set: { f_pt_max: '0.2' }, wait: 500, expect: "document.getElementById('matchCount').textContent.startsWith('3 of 6')" },
      { click: 'matchNext', wait: 900, expect: 'pixelSensorDebug.event.eventIndex === 1 && Math.abs(pixelSensorDebug.event.truth.pt) <= 0.2' },
      // A non-number is an error (not an empty field): no stepping.
      { set: { f_pt_min: 'x' }, wait: 400, expect: "document.getElementById('matchCount').textContent.startsWith('check the ranges') && document.getElementById('matchNext').disabled" },
      { set: { f_pt_min: '', f_pt_max: '' }, wait: 300 },
      { click: 'viewBarrel', wait: 1500, expect: "pixelSensorDebug.state.view === 'barrel'" }, // opened from the toggle, not the URL
      { click: 'view2d', wait: 500, expect: "pixelSensorDebug.state.view === '2d'" },
    ],
  },
  { name: '3D', url: `${base}?view=3d`, steps: [...common, { expect: "pixelSensorDebug.state.view === '3d'" }, ...stretchCheck] },
  {
    name: 'Barrel',
    url: `${base}?view=barrel`,
    steps: [...common, { expect: "pixelSensorDebug.state.view === 'barrel'" }, ...barrelEvents,
      // The close-up must follow the sensor when stepping to an event that moves it.
      { set: { eventIndex: 0 }, wait: 700 },
      { click: '#barrelPreset [data-value=sensor]', wait: 600, expect: "pixelSensorDebug.barrelView.preset === 'sensor'" },
      { expect: closeUpOnSensor },
      { js: 'window.__end = pixelSensorDebug.barrel.placement.z, "saved"' },
      { set: { eventIndex: 1 }, wait: 800, expect: 'pixelSensorDebug.barrel.placement.z !== window.__end' }, // the sensor really moved
      { expect: "pixelSensorDebug.barrelView.placementZ === pixelSensorDebug.barrel.placement.z" },
      { expect: closeUpOnSensor },
      // The track is a helix from pT that reaches the beam axis; End-on looks along the beam at the sensor's z.
      { expect: 'pixelSensorDebug.barrel.helix !== null && pixelSensorDebug.barrel.impactParameter < 1' },
      { click: '#barrelPreset [data-value=endOn]', wait: 600, expect: "pixelSensorDebug.barrelView.preset === 'endOn' && Math.abs(pixelSensorDebug.barrelView.cameraTarget[0] - pixelSensorDebug.barrel.placement.z / 1000) < 1e-6 && Math.hypot(pixelSensorDebug.barrelView.cameraPosition[1], pixelSensorDebug.barrelView.cameraPosition[2]) < 1e-6" }],
  },
  {
    // The guided tour: starts on the example events, and each part of the timeline opens its view.
    name: 'Tour',
    url: `${base}?tour=capture`,
    steps: [
      { wait: 3000, js: 'window.tour.ready.then((r) => r.events.length)', expect: 'pixelSensorDebug.barrelView.overlayCount === 5' }, // the 6 examples: 1 featured + 5 around it
      { js: 'window.tour.seek(34).then(() => pixelSensorDebug.state.view)', expect: "pixelSensorDebug.state.view === 'barrel' && pixelSensorDebug.barrelView.preset === 'custom'" },
      { js: 'window.tour.seek(48).then(() => pixelSensorDebug.state.view)', expect: "pixelSensorDebug.state.view === '3d' && pixelSensorDebug.state.progress > 0.5" },
      { js: 'window.tour.seek(67).then(() => pixelSensorDebug.state.view)', expect: "pixelSensorDebug.state.view === '2d' && pixelSensorDebug.mapWindow.x1 - pixelSensorDebug.mapWindow.x0 < 2400" },
      { expect: "document.body.classList.contains('tour') && getComputedStyle(document.querySelector('.control-panel')).display === 'none'" },
    ],
  },
  {
    // The live tour: it plays by itself, Space pauses and resumes it, the viewer's keys do not move the
    // camera, and Esc returns to the viewer. Each check is in its own step, after the step that acts.
    name: 'Live tour',
    url: `${base}?tour`,
    steps: [
      { wait: 3000, js: 'window.tour.ready.then(() => window.__a = pixelSensorDebug.barrelView.cameraPosition)' },
      { wait: 800, expect: 'Math.hypot(...pixelSensorDebug.barrelView.cameraPosition.map((v, i) => v - window.__a[i])) > 1' }, // playing
      { js: 'window.dispatchEvent(new KeyboardEvent("keydown", { key: " " })), window.__p = pixelSensorDebug.barrelView.cameraPosition, "paused"' },
      { wait: 800, expect: 'Math.hypot(...pixelSensorDebug.barrelView.cameraPosition.map((v, i) => v - window.__p[i])) < 1e-6' },
      { js: 'document.getElementById("frame").dispatchEvent(new KeyboardEvent("keydown", { key: "0", bubbles: true })), "viewer key"' },
      { wait: 300, expect: "pixelSensorDebug.barrelView.preset === 'custom' && Math.hypot(...pixelSensorDebug.barrelView.cameraPosition.map((v, i) => v - window.__p[i])) < 1e-6" },
      { js: 'window.dispatchEvent(new KeyboardEvent("keydown", { key: " " })), "resumed"' },
      { wait: 800, expect: 'Math.hypot(...pixelSensorDebug.barrelView.cameraPosition.map((v, i) => v - window.__p[i])) > 1' },
      { js: 'window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), "esc"' },
      { wait: 2500, expect: "!new URLSearchParams(location.search).has('tour') && !document.body.classList.contains('tour')" },
    ],
  },
];
let failed = false;
for (const run of runs) {
  const r = spawnSync(process.execPath, ['scripts/qa-browser.mjs', run.url, out], {
    env: { ...process.env, STEPS: JSON.stringify(run.steps), CDP_PORT: String(9340 + runs.indexOf(run)) },
    encoding: 'utf8',
  });
  const ok = r.status === 0;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${run.name} view (exit ${r.status})`);
  if (!ok) { failed = true; console.log(r.stdout, r.stderr); }
}
process.exit(failed ? 1 : 0);
