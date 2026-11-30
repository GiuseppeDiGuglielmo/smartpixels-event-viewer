#!/usr/bin/env node
// Browser smoke test: serves the 6 bundled example events, opens the 2D and 3D
// views in headless Chrome and checks that the page loads without exceptions,
// shows an event, and that the display-only Z stretch never changes the
// physical trace. Needs Chrome (CHROME=/path overrides) and Node 22+.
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
const runs = [
  { name: '2D', url: base, steps: [...common, { expect: "pixelSensorDebug.state.view === '2d'" }] },
  { name: '3D', url: `${base}?view=3d`, steps: [...common, { expect: "pixelSensorDebug.state.view === '3d'" }, ...stretchCheck] },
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
