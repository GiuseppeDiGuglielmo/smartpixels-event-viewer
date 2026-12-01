#!/usr/bin/env node
// Recomputes, from the converted PixelAV data, every dataset-wide number that
// the barrel view's conventions rest on (docs/OPEN_DECISIONS.md §5,
// docs/BARREL_REVIEW.md). It uses the viewer's own code (pixelav.js decodes,
// barrel.js places and extrapolates), so it checks what is drawn.
//
//   npm run check:barrel                 # data/pixelav (all files, about 500,000 events)
//   npm run check:barrel -- --sample     # the 6 example events in tests/fixtures/pixelav
//   npm run check:barrel -- --dir DIR    # another converted dataset (or PIXELAV_DATA=DIR)
//   npm run check:barrel -- --json       # machine-readable output
//
// Only the per-file index files are read (truth values; about 0.9 MB per
// 5000 events), never the charge. Exit code 1 when a check fails.
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decodeIndex, truthToParticle, validateManifest } from '../src/pixelav.js';
import { BARREL, BARREL_SENSOR, barrelTrack } from '../src/barrel.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flagValue = (name) => {
  const i = args.indexOf(`--${name}`);
  if (i < 0) return undefined;
  if (!args[i + 1] || args[i + 1].startsWith('--')) { console.error(`--${name} needs a value.`); process.exit(2); }
  return args[i + 1];
};
const dir = resolve(flagValue('dir') ?? (args.includes('--sample') ? join(root, 'tests/fixtures/pixelav') : process.env.PIXELAV_DATA ?? join(root, 'data/pixelav')));
const json = args.includes('--json');

const manifestPath = join(dir, 'manifest.json');
if (!existsSync(manifestPath)) {
  console.error(`No converted data at ${dir} (manifest.json missing). Use --sample for the 6 example events, or see docs/SETUP.md.`);
  process.exit(2);
}
const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
validateManifest(manifest);

/* ---------------- accumulators ---------------- */
const R = BARREL.radius / 1e6; // m
const SENSOR_HALF = BARREL_SENSOR.maxZ - BARREL.halfLength; // the clamp lets the sensor overhang the end by this much
const B = BARREL.field; // T
const toArrayBuffer = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
const corr = () => ({ n: 0, sx: 0, sy: 0, sxx: 0, syy: 0, sxy: 0 });
const addCorr = (c, x, y) => { c.n++; c.sx += x; c.sy += y; c.sxx += x * x; c.syy += y * y; c.sxy += x * y; };
const pearson = (c) => (c.n * c.sxy - c.sx * c.sy) / Math.sqrt((c.n * c.sxx - c.sx ** 2) * (c.n * c.syy - c.sy ** 2));
const maxOf = (values) => values.reduce((m, v) => Math.max(m, v), -Infinity);
const median = (values) => { const v = Float64Array.from(values).sort(); return v.length ? v[(v.length - 1) >> 1] : NaN; };

const yLocalCotBeta = corr();
const yLocalCotAlpha = corr();
let fitSq = 0;
// The same relation with R or B slightly off: shows how tightly the data pins them.
const VARIANTS = [['R + 0.1 mm', R + 1e-4, B], ['R − 0.1 mm', R - 1e-4, B], ['B + 0.01 T', R, B + 0.01], ['B − 0.01 T', R, B - 0.01]];
const variantSq = VARIANTS.map(() => 0);
const cotBetaFrom = (u, pt, radius, field) => -Math.tan(Math.atan(u / radius) - Math.asin((Math.hypot(radius, u) * 0.3 * field) / (2 * pt)));
let fitN = 0;
const helixImpact = [];
const straightImpact = [];
let straightFallbacks = 0;
let maxAbsZ = 0;
let beyondHalfLength = 0;
let clamped = 0;
let maxCotTheta = 0;
let total = 0;
let skipped = 0;
const BIN = 20000; // µm: 20 mm bins over |z| ≤ 260 mm
const bins = new Map();

for (const file of manifest.files) {
  const index = decodeIndex(toArrayBuffer(readFileSync(join(dir, file.index))), manifest.truthColumns);
  for (let i = 0; i < index.nEvents; i++) {
    total++;
    const truth = index.truthOf(i);
    const u = truth['y-local'] / 1000; // m
    const pt = truth.pt;
    if (![u, pt, truth.cotAlpha, truth.cotBeta].every(Number.isFinite) || pt === 0) { skipped++; continue; }
    addCorr(yLocalCotBeta, truth['y-local'], truth.cotBeta);
    addCorr(yLocalCotAlpha, truth['y-local'], truth.cotAlpha);

    // A helix from the beam axis, crossing a flat module tangent at R at distance u from the tangent point.
    fitSq += (truth.cotBeta - cotBetaFrom(u, pt, R, B)) ** 2;
    VARIANTS.forEach(([, radius, field], k) => { variantSq[k] += (truth.cotBeta - cotBetaFrom(u, pt, radius, field)) ** 2; });
    fitN++;

    // What the view draws: barrel.js with the event's pT (helix), and without it (straight line).
    const params = { ...truthToParticle(truth), event: { truth } };
    const track = barrelTrack(params);
    if (!track.helix) straightFallbacks++;
    helixImpact.push(track.impactParameter);
    straightImpact.push(barrelTrack({ ...params, event: { truth: { ...truth, pt: NaN } } }).impactParameter);

    // Along the beam: vertex at z = 0, so the crossing's z is the vertex-to-hit distance.
    const z = track.top.x;
    if (Math.abs(Math.abs(track.placement.z) - (BARREL.halfLength + SENSOR_HALF)) < 1e-6) clamped++;
    maxAbsZ = Math.max(maxAbsZ, Math.abs(z));
    if (Math.abs(z) > BARREL.halfLength + 3) beyondHalfLength++;
    const bin = Math.floor(z / BIN);
    bins.set(bin, (bins.get(bin) ?? 0) + 1);
    maxCotTheta = Math.max(maxCotTheta, Math.abs(truth.cotAlpha) / Math.hypot(1, truth.cotBeta));
  }
}
const used = total - skipped;

/* ---------------- results ---------------- */
// Uniformity: every 20 mm bin fully inside ±240 mm, empty ones included (the two edge bins are partial by construction).
const inner = [];
for (let b = -12; b < 12; b++) inner.push(bins.get(b) ?? 0);
const innerMean = inner.reduce((a, b) => a + b, 0) / inner.length;
const innerSpread = innerMean > 0 ? (maxOf(inner) + maxOf(inner.map((n) => -n))) / innerMean : NaN;
const um = (v) => `${v.toFixed(3)} µm`;
const mm = (v) => `${(v / 1000).toFixed(3)} mm`;
const rmsOf = (sq) => Math.sqrt(sq / (fitN || 1));
// Correlations and distributions need statistics: with the 6 example events they are skipped, not passed.
const big = used >= 10000;

const checks = [
  { what: 'y-local is the r-φ coordinate: corr(y-local, cotβ)', value: pearson(yLocalCotBeta), show: (v) => v.toFixed(3), pass: (v) => Math.abs(v) > 0.5, expect: '|r| large (dataset: −0.85)', needsMany: true },
  { what: '… and not the beam coordinate: corr(y-local, cotα)', value: pearson(yLocalCotAlpha), show: (v) => v.toFixed(3), pass: (v) => Math.abs(v) < 0.05, expect: '≈ 0 (dataset: −0.001)', needsMany: true },
  { what: 'cotβ = −tan(atan(u/R) − asin(r·0.3B/(2pT))), u = y-local, r = √(R² + u²), R = 30 mm, B = 3.8 T: rms residual', value: rmsOf(fitSq), show: (v) => v.toExponential(2), pass: (v) => v < 1e-5, expect: '< 1e-5 (dataset: 1.7e-6; R or B slightly off: see below)' },
  { what: 'helix from pT (as drawn): largest distance from the beam axis', value: maxOf(helixImpact), show: um, pass: (v) => v < 1, expect: '< 1 µm (dataset: 0.53 µm)' },
  { what: 'helix from pT: median distance from the beam axis', value: median(helixImpact), show: um, pass: (v) => v < 0.1, expect: '≈ 0 (dataset: 0.014 µm)' },
  { what: 'straight line instead: median miss of the beam axis', value: median(straightImpact), show: mm, pass: (v) => v > 100, expect: '≫ helix (dataset: 1.1 mm)' },
  { what: 'events drawn straight (no pT, or inward helix)', value: straightFallbacks, show: String, pass: (v) => v === 0, expect: '0' },
  { what: 'vertex at z = 0: largest |z| of the crossing (no crossing beyond the barrel end)', value: maxAbsZ, show: mm, pass: (v) => v <= BARREL.halfLength + 3 && beyondHalfLength === 0, expect: `≤ ${mm(BARREL.halfLength)} (+3 µm)` },
  { what: '… and the crossings reach the end: largest |z| at least 50 µm from it', value: maxAbsZ, show: mm, pass: (v) => v >= BARREL.halfLength - 50, expect: `≥ ${mm(BARREL.halfLength - 50)}`, needsMany: true },
  { what: 'sensor placements clamped at the barrel end (an event the 518 mm barrel cannot hold)', value: clamped, show: String, pass: (v) => v === 0, expect: '0' },
  { what: 'largest cot θ = |cotα| / √(1 + cot²β)', value: maxCotTheta, show: (v) => v.toFixed(3), pass: (v) => v <= BARREL.halfLength / BARREL.radius + 1e-3, expect: `≤ L/2R = ${(BARREL.halfLength / BARREL.radius).toFixed(3)}` },
  { what: 'crossings uniform along z: (max − min) / mean over the 24 bins of 20 mm inside ±240 mm, empty bins included', value: innerSpread, show: (v) => (Number.isFinite(v) ? v.toFixed(3) : '—'), pass: (v) => v < 0.1, expect: '< 0.1 (flat)', needsMany: true },
];
const status = (c) => (c.needsMany && !big ? 'skip' : c.pass(c.value) ? 'ok' : 'FAIL');
const failed = checks.filter((c) => status(c) === 'FAIL');
const sensitivity = VARIANTS.map(([label], k) => ({ change: label, rms: rmsOf(variantSq[k]) }));

if (json) {
  console.log(JSON.stringify({
    dir, files: manifest.files.length, events: total, skipped, barrel: BARREL,
    checks: checks.map((c, i) => ({ n: i + 1, what: c.what, value: c.value, expect: c.expect, status: status(c) })),
    fitSensitivity: sensitivity,
    zBins20mm: Object.fromEntries([...bins.entries()].sort((a, b) => a[0] - b[0]).map(([b, n]) => [`${b * 20}..${b * 20 + 20} mm`, n])),
  }, null, 2));
} else {
  console.log(`Barrel conventions on ${dir}`);
  console.log(`${manifest.files.length} files, ${total} events${skipped ? ` (${skipped} without finite truth, not used)` : ''}. R = ${BARREL.radius / 1000} mm, L = ${(2 * BARREL.halfLength) / 1000} mm, B = ${BARREL.field} T.\n`);
  checks.forEach((c, i) => {
    const st = status(c);
    console.log(`${String(i + 1).padStart(2)}. ${st === 'ok' ? 'ok  ' : st === 'skip' ? 'n/a ' : 'FAIL'}  ${c.what}\n         ${c.show(c.value)}   expected ${c.expect}${st === 'skip' ? '   (needs the full dataset)' : ''}`);
  });
  console.log('\nHow tightly check 3 pins R and B (rms of the same relation with one of them changed):');
  for (const v of sensitivity) console.log(`    ${v.change.padEnd(11)} ${v.rms.toExponential(2)}`);
  if (big) {
    console.log('\nCrossings per 20 mm along the beam:');
    for (const [b, n] of [...bins.entries()].sort((a, b2) => a[0] - b2[0])) console.log(`  ${String(b * 20).padStart(5)} .. ${String(b * 20 + 20).padStart(4)} mm  ${String(n).padStart(6)}`);
  }
  console.log(failed.length ? `\n${failed.length} check(s) failed.` : `\nAll checks passed${big ? '' : ' (correlation and distribution checks skipped: too few events)'}.`);
}
process.exit(failed.length ? 1 : 0);
