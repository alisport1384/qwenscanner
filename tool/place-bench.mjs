#!/usr/bin/env node
// Measures the city coverage of the place engine on a real dump of the live API.
//
// The dump comes from `GET /api/sources` of the deployed worker (2.0.0), so every row
// carries the city that the old fixed vocabulary had assigned. We re-run the 2.1.0
// engine on the same row using only the fields that a 2.0.0 row actually has
// (site_name/title/name/contact) and compare the two.
//
// Old rows have no `serp_text`, so this is a LOWER BOUND: after deploy, the backfill
// sees exactly these fields for the rows that are already stored, and new rows will
// additionally carry the search snippet.
//
// Usage:
//   node tool/place-bench.mjs dump.json            # human report
//   node tool/place-bench.mjs dump.json --json     # machine report
// Exit code 1 when the new engine is worse than the old one on the same rows.

import { readFileSync } from 'node:fs';
import { resolvePlaceForSource, placeFields } from '../src/place.js';

const UNKNOWN = 'نامشخص';

const file = process.argv[2];
const asJson = process.argv.includes('--json');
if (!file) {
  console.error('usage: node tool/place-bench.mjs <sources-dump.json> [--json]');
  process.exit(2);
}

const dump = JSON.parse(readFileSync(file, 'utf8'));
const rows = Array.isArray(dump) ? dump : dump.sources || [];
if (!rows.length) {
  console.error('dump contains no rows');
  process.exit(2);
}

const known = (city) => !!city && city !== UNKNOWN;
const tally = (obj, key) => {
  obj[key] = (obj[key] || 0) + 1;
};

const report = {
  rows: rows.length,
  baseline_known: 0,
  new_known: 0,
  gained: 0,
  lost: [],
  conflicts: [],
  abroad: 0,
  basis: {},
  by_city: {},
  by_province: {},
  unreadable_gain: 0,
};

for (const row of rows) {
  // Exactly the call that backfillPlaces() makes for a stored row.
  const place = resolvePlaceForSource({
    name: `${row.site_name || ''} ${row.title || ''} ${row.name || ''}`.trim(),
    contact: row.contact || '',
    snippet: row.serp_text || '',
    url: row.url || '',
    key: row.key || '',
  });
  const fields = placeFields(place);
  const before = row.city || UNKNOWN;
  const after = fields.city;
  const abroad = fields.place_scope === 'abroad';

  if (known(before)) report.baseline_known++;
  if (known(after) || abroad) report.new_known++;
  if (!known(before) && (known(after) || abroad)) {
    report.gained++;
    if (row.readable === false) report.unreadable_gain++;
  }
  if (known(before) && !known(after) && !abroad) {
    report.lost.push({ key: row.key, before, after, name: row.name });
  }
  if (known(before) && known(after) && before !== after) {
    report.conflicts.push({ key: row.key, before, after, basis: fields.city_basis, name: row.name });
  }
  if (abroad) report.abroad++;
  tally(report.basis, fields.city_basis || '—');
  if (known(after)) tally(report.by_city, after);
  if (fields.province) tally(report.by_province, fields.province);
}

const pct = (n) => `${((n / report.rows) * 100).toFixed(1)}%`;
const top = (obj, n = 10) =>
  Object.entries(obj)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);

report.coverage_before = pct(report.baseline_known);
report.coverage_after = pct(report.new_known);
report.regression = report.new_known < report.baseline_known;

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log(`rows                     : ${report.rows}`);
  console.log(`old vocabulary knew city : ${report.baseline_known} (${report.coverage_before})`);
  console.log(`place engine knows city  : ${report.new_known} (${report.coverage_after})`);
  console.log(`gained                   : +${report.gained} (of which unreadable platforms: ${report.unreadable_gain})`);
  console.log(`lost                     : ${report.lost.length}`);
  console.log(`conflicts (old ≠ new)    : ${report.conflicts.length}`);
  console.log(`abroad                   : ${report.abroad}`);
  console.log('\nbasis:');
  for (const [k, v] of top(report.basis, 20)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log('\ntop cities:');
  for (const [k, v] of top(report.by_city, 15)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  console.log('\ntop provinces:');
  for (const [k, v] of top(report.by_province, 10)) console.log(`  ${String(v).padStart(4)}  ${k}`);
  if (report.lost.length) {
    console.log('\nlost (old knew, new does not) — first 10:');
    for (const r of report.lost.slice(0, 10)) console.log(`  ${r.key} | ${r.before} -> ${r.after}`);
  }
  if (report.conflicts.length) {
    console.log('\nconflicts — first 10:');
    for (const r of report.conflicts.slice(0, 10)) console.log(`  ${r.key} | ${r.before} -> ${r.after} (${r.basis})`);
  }
}

process.exit(report.regression ? 1 : 0);
