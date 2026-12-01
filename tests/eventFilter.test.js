import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { decodeIndex } from '../src/pixelav.js';
import { FILTER_FIELDS, parseFilter, matchesTruth, matchingEvents, stepMatch } from '../src/eventFilter.js';

const FIX = fileURLToPath(new URL('./fixtures/pixelav/', import.meta.url));
const manifest = JSON.parse(readFileSync(`${FIX}manifest.json`, 'utf8'));
const buf = readFileSync(`${FIX}test/part.0.index.bin`);
const index = decodeIndex(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength), manifest.truthColumns);

test('parseFilter: empty fields are no limit; bad numbers and min > max are errors', () => {
  const none = parseFilter({});
  assert.equal(none.active, false);
  assert.deepEqual(none.errors, []);
  for (const f of FILTER_FIELDS) assert.deepEqual(none.ranges[f.key], { min: null, max: null });

  const f = parseFilter({ pt: { min: ' 0.1', max: '0.5' }, cotAlpha: { min: '−8' } });
  assert.equal(f.active, true);
  assert.deepEqual(f.ranges.pt, { min: 0.1, max: 0.5 });
  assert.deepEqual(f.ranges.cotAlpha, { min: -8, max: null }); // the typographic minus is accepted

  assert.deepEqual(parseFilter({ pt: { min: 'abc' } }).errors, ['pt']);
  assert.deepEqual(parseFilter({ cotBeta: { min: '1', max: '0' } }).errors, ['cotBeta']);
  assert.deepEqual(parseFilter({ pt: { max: '0,2' } }).ranges.pt, { min: null, max: 0.2 }); // decimal comma
  assert.deepEqual(parseFilter({ pt: { max: '0x10' } }).errors, ['pt']); // only plain decimals
  assert.deepEqual(parseFilter({ pt: { min: '-1' } }).errors, ['pt']); // |pT| cannot be negative
  assert.deepEqual(parseFilter({ cotAlpha: { min: '-1e1' } }).ranges.cotAlpha, { min: -10, max: null });
});

test('the index exposes truth columns for every event, matching truthOf', () => {
  const pt = index.column('pt');
  assert.equal(pt.length, index.nEvents);
  for (let i = 0; i < index.nEvents; i++) {
    assert.equal(pt[i], index.truthOf(i).pt);
    assert.equal(index.column('cotBeta')[i], index.truthOf(i).cotBeta);
  }
  assert.equal(index.column('no-such-column'), null);
});

test('matchingEvents on the real example events: |pT| uses the magnitude, cot ranges are signed', () => {
  // Fixture pT: −0.121 0.087 −0.178 0.630 −0.288 0.668; cotα: 7.84 −8.42 7.60 5.00 −7.28 7.23.
  const all = matchingEvents(index, parseFilter({}));
  assert.deepEqual([...all], [0, 1, 2, 3, 4, 5]);
  const lowPt = matchingEvents(index, parseFilter({ pt: { max: '0.2' } }));
  assert.deepEqual([...lowPt], [0, 1, 2]); // negative pT counts by its magnitude
  const negAlpha = matchingEvents(index, parseFilter({ cotAlpha: { max: '0' } }));
  assert.deepEqual([...negAlpha], [1, 4]);
  const both = matchingEvents(index, parseFilter({ pt: { min: '0.2' }, cotAlpha: { min: '6' } }));
  assert.deepEqual([...both], [5]);
  assert.deepEqual([...matchingEvents(index, parseFilter({ pt: { min: 'x' } }))], []);
  // The same answer event by event.
  const filter = parseFilter({ pt: { max: '0.2' } });
  for (let i = 0; i < index.nEvents; i++) assert.equal(matchesTruth(index.truthOf(i), filter), lowPt.includes(i));
});

test('a filter on a column the dataset lacks matches nothing, instead of everything', () => {
  const noCot = { nEvents: 3, column: (name) => (name === 'pt' ? new Float64Array([1, 2, 3]) : null) };
  assert.deepEqual([...matchingEvents(noCot, parseFilter({ cotBeta: { min: '0' } }))], []);
  assert.deepEqual([...matchingEvents(noCot, parseFilter({ pt: { min: '2' } }))], [1, 2]);
  assert.equal(matchesTruth({ pt: NaN }, parseFilter({ pt: { min: '0' } })), false);
});

test('stepMatch: next and previous match, wrapping around the file', () => {
  const m = Int32Array.from([2, 5, 9]);
  assert.equal(stepMatch(m, 0, 1), 2);
  assert.equal(stepMatch(m, 5, 1), 9);
  assert.equal(stepMatch(m, 9, 1), 2); // wraps
  assert.equal(stepMatch(m, 5, -1), 2);
  assert.equal(stepMatch(m, 2, -1), 9); // wraps
  assert.equal(stepMatch(m, 6, -1), 5); // from a non-matching event
  assert.equal(stepMatch(new Int32Array(0), 3, 1), null);
});
