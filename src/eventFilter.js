/**
 * Find events by their PixelAV truth: ranges on |pT|, cotα and cotβ, applied
 * to the truth columns of a file's index (no event is fetched). Pure, no DOM;
 * tested in tests/eventFilter.test.js. It only selects which event to show; it
 * never changes an event.
 */

/** The truth values a range can be set on. `abs`: the range applies to |value| (pT carries the charge sign). */
export const FILTER_FIELDS = Object.freeze([
  Object.freeze({ key: 'pt', column: 'pt', abs: true }),
  Object.freeze({ key: 'cotAlpha', column: 'cotAlpha', abs: false }),
  Object.freeze({ key: 'cotBeta', column: 'cotBeta', abs: false }),
]);

// A plain decimal number: optional sign, digits with a point or a comma, optional exponent.
const DECIMAL = /^[+-]?(\d+([.,]\d*)?|[.,]\d+)(e[+-]?\d+)?$/i;
const parseBound = (text) => {
  const t = String(text ?? '').trim().replace('−', '-');
  if (t === '') return null;
  return DECIMAL.test(t) ? Number(t.replace(',', '.')) : NaN;
};

/**
 * Ranges from the min/max text fields, { pt: { min, max }, … }: an empty field
 * is no limit. Returns { ranges, active, errors }: `errors` names the fields
 * that are not numbers or have min > max; such a filter matches nothing.
 */
export function parseFilter(fields = {}) {
  const ranges = {};
  const errors = [];
  let active = false;
  for (const f of FILTER_FIELDS) {
    const min = parseBound(fields[f.key]?.min);
    const max = parseBound(fields[f.key]?.max);
    const negativeMagnitude = f.abs && ((min !== null && min < 0) || (max !== null && max < 0));
    if (Number.isNaN(min) || Number.isNaN(max) || (min !== null && max !== null && min > max) || negativeMagnitude) errors.push(f.key);
    ranges[f.key] = { min, max };
    if (min !== null || max !== null) active = true;
  }
  return { ranges, active, errors };
}

/** Whether one truth value lies in a field's range (|value| for pT). */
const inRange = (f, { min, max }, raw) => {
  const v = f.abs ? Math.abs(raw) : raw;
  return Number.isFinite(v) && (min === null || v >= min) && (max === null || v <= max);
};
const usedFields = (filter) => FILTER_FIELDS.filter((f) => filter.ranges[f.key].min !== null || filter.ranges[f.key].max !== null);

/** Whether one event's truth record falls in every range. */
export function matchesTruth(truth, filter) {
  if (filter.errors.length) return false;
  return usedFields(filter).every((f) => inRange(f, filter.ranges[f.key], truth[f.column]));
}

/**
 * Indices (ascending) of the events in a file whose truth falls in every
 * range. `column(name)` returns that truth column for all `nEvents` events
 * (the index's own accessor). An inactive filter matches every event.
 */
export function matchingEvents({ nEvents, column }, filter) {
  if (filter.errors.length) return new Int32Array(0);
  const used = usedFields(filter).map((f) => ({ f, range: filter.ranges[f.key], values: column(f.column) }));
  if (used.some((u) => !u.values)) return new Int32Array(0); // the dataset lacks a column
  const out = [];
  for (let i = 0; i < nEvents; i++) {
    if (used.every(({ f, range, values }) => inRange(f, range, values[i]))) out.push(i);
  }
  return Int32Array.from(out);
}

/**
 * The next (dir = +1) or previous (dir = −1) matching event after `current`,
 * wrapping around the file; null when nothing matches. `matches` is ascending.
 */
export function stepMatch(matches, current, dir) {
  const n = matches.length;
  if (!n) return null;
  if (dir > 0) {
    for (let k = 0; k < n; k++) if (matches[k] > current) return matches[k];
    return matches[0];
  }
  for (let k = n - 1; k >= 0; k--) if (matches[k] < current) return matches[k];
  return matches[n - 1];
}
