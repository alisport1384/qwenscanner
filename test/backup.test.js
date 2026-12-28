import assert from 'node:assert/strict';
import {
  BACKUP_FORMAT,
  buildBackupNdjson,
  buildImportStatements,
  fnv1aHex,
  parseBackupNdjson,
} from '../src/backup.js';

// --- buildBackupNdjson / parseBackupNdjson ---------------------------------
const sample = buildBackupNdjson({
  sources: [
    { key: 'site-a', url: 'https://a.example', kind: 'site', updated_at: 10, name: 'سایت الف' },
    { key: 'tg-b', url: 'https://t.me/b', kind: 'telegram', updated_at: 20 },
  ],
  searchTasks: [{ kind: 'product', query: 'میلگرد', status: 'pending', cycle_id: 3 }],
  customProducts: [{ name: 'تیرآهن', normalized: 'تیرآهن', status: 'active' }],
  meta: [{ key: 'scanner_state', value: '{}', updated_at: 99 }],
  exportedAt: '2026-12-28T00:00:00.000Z',
});

assert.ok(sample.split('\n').length >= 7, 'one line per row plus envelope');
assert.deepEqual(Object.keys(JSON.parse(sample.split('\n')[0])).sort(), ['exported_at', 'format', 'tables', 'type', 'version']);

const parsed = parseBackupNdjson(sample);
assert.equal(parsed.tables.sources.length, 2);
assert.equal(parsed.tables.search_tasks.length, 1);
assert.equal(parsed.tables.custom_products.length, 1);
assert.equal(parsed.tables.meta.length, 1);
assert.equal(parsed.header.format, BACKUP_FORMAT);
assert.equal(parsed.tables.sources[0].name, 'سایت الف'); // UTF-8 survives the round trip

// --- checksum guards ----------------------------------------------------------
const truncated = sample.slice(0, sample.length - 40);
assert.throws(() => parseBackupNdjson(truncated), /سطر پایانی|جمع کنترلی|ساختار/);

const tampered = sample.replace('site-a', 'site-x');
assert.throws(() => parseBackupNdjson(tampered), /جمع کنترلی/);

const badHeader = sample.replace(BACKUP_FORMAT, 'wrong-format');
assert.throws(() => parseBackupNdjson(badHeader), /هدر نامعتبر/);

// hand-crafted file missing a table count
const noMeta = buildBackupNdjson({ sources: [], searchTasks: [], customProducts: [], meta: [], exportedAt: 'x' })
  .replace('"meta":0', '"meta":1');
assert.throws(() => parseBackupNdjson(noMeta), /شمارش/);

// --- buildImportStatements ------------------------------------------------------
const PRAGMA = {
  sources: 'key,url,kind,part,host,handle,name,title,site_name,contact,city,province,country,place_scope,city_basis,city_evidence,serp_text,has_table,readable,state,verify_tries,depth,is_inner,hinted,origin,matched_product,discovered_from,provider,note,next_retry_at,discovered_at,verified_at,updated_at',
  search_tasks: 'id,kind,part,query,product_name,status,tries,cycle_id,created_at',
  custom_products: 'id,name,normalized,status,queries_done,queries_total,discovered_count,last_scanned_at,created_at',
  meta: 'key,value,updated_at',
};
const columns = Object.fromEntries(Object.entries(PRAGMA).map(([t, s]) => [t, new Set(s.split(','))]));

const stmts = buildImportStatements(parsed, { includeMeta: false, columns });
assert.equal(stmts.report.sources, 2);
assert.equal(stmts.report.search_tasks, 1);
assert.equal(stmts.report.custom_products, 1);
assert.equal(stmts.report.meta, 0, 'meta must be skipped by default');
const sql = stmts.statements.map((s) => s.sql).join('\n');
assert.ok(/ON CONFLICT\(key\) DO UPDATE/.test(sql), 'sources upsert is newer-wins');
assert.ok(/ON CONFLICT\(kind, query\) DO NOTHING/.test(sql));
assert.ok(/ON CONFLICT\(normalized\) DO NOTHING/.test(sql));
assert.ok(!/custom_products \([^)]*\bid\b/.test(sql), 'custom_products must not insert the old AUTOINCREMENT id');
assert.ok(!/search_tasks \([^)]*\bid\b/.test(sql), 'search_tasks must not insert the old AUTOINCREMENT id');

const withMeta = buildImportStatements(parsed, { includeMeta: true, columns });
assert.equal(withMeta.report.meta, 1);
assert.ok(/ON CONFLICT\(key\) DO UPDATE SET value = excluded\.value/.test(withMeta.statements.at(-1).sql));

// a row with a key is required for every sources upsert
const broken = buildBackupNdjson({ sources: [{ url: 'https://x', updated_at: 1 }] });
assert.throws(() => {
  buildImportStatements(parseBackupNdjson(broken), { includeMeta: false, columns });
}, /key/);

console.log('backup.test.js: ok');
