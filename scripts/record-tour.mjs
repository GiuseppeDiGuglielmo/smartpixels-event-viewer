#!/usr/bin/env node
// Records the guided tour (src/tour.js) to an MP4 for talks: headless Chrome
// over the DevTools protocol shows the tour frame by frame (window.tour.seek),
// and each screenshot is piped into ffmpeg. Frame-exact and independent of the
// machine's speed: WebGL runs on SwiftShader, so the 72 s tour at 1080p takes a
// few minutes. No npm packages; needs Node 22+, google-chrome and ffmpeg.
//
//   npm run record:tour                          # tour.mp4, 1920×1080, 30 fps, full data if converted
//   npm run record:tour -- --sample --out demo.mp4 --size 1280x720 --fps 25
//   npm run record:tour -- --events 0,4,9,12 --featured 9
//   npm run record:tour -- --frames /tmp/tour-frames    # PNG frames instead of a video
//
// Options: --out FILE, --size WxH, --fps N, --from S, --to S (part of the tour),
// --sample (the 6 bundled example events), --url URL (a viewer already running on this machine,
// viewer instead of starting one), --events LIST, --featured N, --crf N
// (H.264 quality, default 18), --frames DIR. CHROME=/path overrides the browser.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

if (typeof WebSocket === 'undefined') {
  console.error(`record-tour needs Node 22 or newer (found ${process.version}).`);
  process.exit(2);
}

/* ---------------- options ---------------- */
const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const value = args[i + 1];
  if (value === undefined || value.startsWith('--')) { console.error(`--${name} needs a value.`); process.exit(2); }
  return value;
};
const flag = (name) => args.includes(`--${name}`);
if (flag('help') || flag('h')) {
  console.log('Usage: node scripts/record-tour.mjs [--out tour.mp4] [--size 1920x1080] [--fps 30] [--from 0] [--to 72] [--sample] [--url URL] [--events 0,3,5] [--featured 3] [--crf 18] [--frames DIR]');
  process.exit(0);
}
const out = resolve(opt('out', 'tour.mp4')); // absolute, so ffmpeg never reads it as an option; an existing file is overwritten
const size = opt('size', '1920x1080');
const [width, height] = /^\d+x\d+$/.test(size) ? size.split('x').map(Number) : [NaN, NaN];
const fps = Number(opt('fps', 30));
const crf = Number(opt('crf', 18));
const framesDir = opt('frames', null);
const events = opt('events', null);
const featured = opt('featured', null);
const valid = (n, lo, hi) => Number.isFinite(n) && n >= lo && n <= hi;
if (!valid(width, 160, 7680) || !valid(height, 120, 4320) || width % 2 || height % 2) {
  console.error('--size must be WxH with even numbers, e.g. 1920x1080.');
  process.exit(2);
}
if (!valid(fps, 1, 120) || !valid(crf, 0, 51)) {
  console.error('--fps must be 1..120 and --crf 0..51.');
  process.exit(2);
}
if (events !== null && !/^\d+(,\d+)*$/.test(events)) { console.error('--events must be a list like 0,3,5.'); process.exit(2); }
if (featured !== null && !/^\d+$/.test(featured)) { console.error('--featured must be an event index.'); process.exit(2); }

if (!framesDir && spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status !== 0) {
  console.error('ffmpeg not found: install it (e.g. apt install ffmpeg), or use --frames DIR to write PNG frames.');
  process.exit(2);
}

/* ---------------- processes ---------------- */
const children = [];
const temps = [];
let closing = false; // set once we close Chrome ourselves
let server = null;
let cleaning = null;
const cleanup = () => (cleaning ??= (async () => {
  closing = true;
  for (const child of children) { try { child.kill(); } catch { /* gone */ } }
  await Promise.all(children.map((c) => (c.exitCode !== null || c.signalCode !== null ? null
    : Promise.race([new Promise((r) => c.once('exit', r)), new Promise((r) => setTimeout(r, 3000))]))));
  for (const dir of temps) { try { rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* temp */ } }
})());
const fail = async (message) => { console.error(message); await cleanup(); process.exit(1); };
// Never leave Chrome, the server or ffmpeg running: on a signal, a closed terminal or any unexpected error.
for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143], ['SIGHUP', 129]]) process.on(signal, async () => { await cleanup(); process.exit(code); });
process.on('uncaughtException', (error) => fail(`Recording failed: ${error.message}`));
process.on('unhandledRejection', (error) => fail(`Recording failed: ${error?.message ?? error}`));
/** Start a child process; failing to start it (e.g. not installed) is reported and cleans up. */
const start = (command, argv, options, what) => {
  const child = spawn(command, argv, options);
  child.once('error', (error) => fail(`Could not start ${what} (${command}): ${error.message}`));
  children.push(child);
  return child;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

let base = opt('url', null);
if (base) {
  let url = null;
  try { url = new URL(base); } catch { await fail(`--url is not a valid URL: ${base}`); }
  // Chrome runs without its sandbox here: only ever point it at a viewer on this machine.
  if (!['http:', 'https:'].includes(url.protocol) || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)) {
    await fail(`--url must be a viewer on this machine (http://127.0.0.1:…, localhost or [::1]), not ${url.href}`);
  }
  base = url.href;
} else {
  const dataDir = process.env.PIXELAV_DATA; // the dev server prefers it to --sample
  const sample = !dataDir && (flag('sample') || !existsSync(join(root, 'data/pixelav/manifest.json')));
  const port = Number(process.env.TOUR_PORT ?? 5198);
  // A server already on the port would be recorded instead of this checkout.
  if (await fetch(`http://127.0.0.1:${port}/`).then(() => true, () => false)) await fail(`Port ${port} is in use; set TOUR_PORT to a free port.`);
  server = start(process.execPath, [join(root, 'scripts/dev-server.mjs'), ...(sample ? ['--sample'] : [])], {
    cwd: root, env: { ...process.env, PORT: String(port) }, stdio: 'ignore',
  }, 'the viewer server');
  base = `http://127.0.0.1:${port}/`;
  console.log(`Serving ${dataDir ? dataDir : sample ? 'the 6 example events' : 'data/pixelav'} at ${base}`);
  for (let i = 0; ; i++) {
    try { if ((await fetch(base)).ok) break; } catch { /* not up yet */ }
    if (i > 40) await fail('The viewer server did not start.');
    await sleep(250);
  }
}
const pageUrl = new URL(base);
pageUrl.searchParams.set('tour', 'capture');
if (events) pageUrl.searchParams.set('events', events);
if (featured) pageUrl.searchParams.set('featured', featured);

const cdpPort = Number(process.env.CDP_PORT ?? 9350);
if (await fetch(`http://127.0.0.1:${cdpPort}/json`).then(() => true, () => false)) await fail(`Port ${cdpPort} is in use (another Chrome?); set CDP_PORT to a free port.`);
const profile = mkdtempSync(join(tmpdir(), 'tour-chrome-'));
temps.push(profile);
start(process.env.CHROME ?? 'google-chrome', [
  '--headless=new', '--no-sandbox', `--user-data-dir=${profile}`,
  '--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--hide-scrollbars',
  '--disable-renderer-backgrounding', '--disable-background-timer-throttling',
  `--window-size=${width},${height}`, '--force-device-scale-factor=1',
  `--remote-debugging-port=${cdpPort}`, 'about:blank',
], { stdio: 'ignore' }, 'Chrome (set CHROME=/path/to/chrome)');

/* ---------------- DevTools protocol ---------------- */
let ws;
for (let i = 0; i < 40 && !ws; i++) {
  try {
    const page = (await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json()).find((t) => t.type === 'page');
    if (page) ws = new WebSocket(page.webSocketDebuggerUrl);
  } catch { /* Chrome not up yet */ }
  if (!ws) await sleep(250);
}
if (!ws) await fail('Could not reach Chrome DevTools; is google-chrome installed (or CHROME set)?');
await new Promise((r) => {
  ws.addEventListener('open', r);
  ws.addEventListener('error', () => fail('The DevTools connection to Chrome failed.'));
});
ws.addEventListener('close', () => { if (!closing) fail('Chrome closed the DevTools connection (did it crash?).'); });
let id = 0;
const pending = new Map();
const problems = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
});
const send = (method, params = {}, timeout = 120000) => new Promise((resolve, reject) => {
  const i = ++id;
  const timer = setTimeout(() => { pending.delete(i); reject(new Error(`${method} timed out`)); }, timeout);
  pending.set(i, (m) => { clearTimeout(timer); resolve(m); });
  ws.send(JSON.stringify({ id: i, method, params }));
});
const evaluate = async (expression) => {
  const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
  if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description ?? r.result.exceptionDetails.text);
  return r.result?.result?.value;
};

await send('Runtime.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: pageUrl.href });
let info;
try {
  for (let i = 0; i < 120; i++) {
    if (await evaluate('Boolean(window.tour)')) break;
    await sleep(250);
  }
  info = await evaluate('window.tour ? window.tour.ready : Promise.reject(new Error("no tour on the page"))');
} catch (error) {
  await fail(`The tour did not start: ${error.message}${problems.length ? `\n${problems.join('\n')}` : ''}`);
}
const duration = await evaluate('window.tour.duration');
const from = Math.max(0, Number(opt('from', 0)));
const to = Math.min(duration, Number(opt('to', duration)));
if (!(to > from)) await fail('--to must be after --from.');
const frames = Math.round((to - from) * fps);
if (frames < 1) await fail('--from … --to is shorter than one frame.');
if (featured !== null && info.featured !== Number(featured)) console.warn(`Event ${featured} is not among the tour's events; featuring #${info.featured} instead.`);
console.log(`Events ${info.events.join(', ')} of file ${info.fileId}; featured #${info.featured}. ${frames} frames at ${width}×${height}, ${fps} fps.`);

/* ---------------- frames → ffmpeg ---------------- */
let ffmpeg = null;
let ffmpegDone = null;
if (framesDir) {
  mkdirSync(framesDir, { recursive: true });
} else {
  ffmpeg = start('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(fps), '-c:v', 'png', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(crf), '-pix_fmt', 'yuv420p', '-movflags', '+faststart', out,
  ], { stdio: ['pipe', 'inherit', 'inherit'] }, 'ffmpeg');
  ffmpegDone = new Promise((r) => ffmpeg.once('exit', (code, signal) => r(signal ? `signal ${signal}` : code)));
  ffmpeg.stdin.on('error', () => { /* ffmpeg exited; reported by write() and at the end */ });
}
const ffmpegStopped = () => ffmpeg.exitCode !== null || ffmpeg.signalCode !== null;
const write = (buffer) => new Promise((done, reject) => {
  if (ffmpegStopped()) { reject(new Error('ffmpeg stopped early (see its message above)')); return; }
  if (ffmpeg.stdin.write(buffer)) { done(); return; }
  // Wait for room in the pipe, unless ffmpeg exits first.
  ffmpeg.stdin.once('drain', done);
  ffmpegDone.then(() => reject(new Error('ffmpeg stopped early (see its message above)')));
});

const started = Date.now();
try {
  for (let i = 0; i < frames; i++) {
    const t = from + i / fps;
    await evaluate(`window.tour.seek(${t})`);
    const shot = await send('Page.captureScreenshot', { format: 'png', fromSurface: true });
    if (!shot.result?.data) throw new Error(`no screenshot at t = ${t.toFixed(2)} s`);
    const png = Buffer.from(shot.result.data, 'base64');
    if (framesDir) writeFileSync(join(framesDir, `frame-${String(i).padStart(5, '0')}.png`), png);
    else await write(png);
    if (i % Math.max(1, Math.round(fps)) === 0 || i === frames - 1) {
      const elapsed = (Date.now() - started) / 1000;
      const left = (elapsed / (i + 1)) * (frames - i - 1);
      process.stdout.write(`\r  frame ${i + 1}/${frames} · t = ${t.toFixed(1)} s · ${Math.round(left)} s left   `);
    }
  }
} catch (error) {
  process.stdout.write('\n');
  await fail(`Recording stopped: ${error.message}`);
}
process.stdout.write('\n');
if (problems.length) console.warn(`Page errors during the recording:\n${problems.join('\n')}`);
closing = true;
ws.close();
if (ffmpeg) {
  ffmpeg.stdin.end();
  const code = await ffmpegDone;
  if (code !== 0) await fail(`ffmpeg exited with ${code}.`);
  console.log(`Wrote ${out} (${(to - from).toFixed(1)} s) in ${Math.round((Date.now() - started) / 1000)} s.`);
} else {
  console.log(`Wrote ${frames} frames to ${framesDir}.`);
}
await cleanup();
process.exit(problems.length ? 1 : 0);
