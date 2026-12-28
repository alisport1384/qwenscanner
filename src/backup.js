/**
 * Cloud backup (اکسپورت/ایمپورت) for the qwen_scanner D1 database.
 *
 * The server had no way to snapshot or restore its own data. This module adds
 * two endpoints, both behind a shared-secret admin token:
 *
 *   GET  /api/backup/export                  → application/gzip NDJSON dump of every table
 *   POST /api/backup/import                  → merge-only restore of that dump
 *        (query params: dry_run=1 → validate + report, no writes;
 *         include_meta=1 → also restore the `meta` table, off by default)
 *
 * The format mirrors the app's local `.ironpin.jsonl.gz` backup:
 *
 *   line 1   {"type":"header","format":"ironpin-d1-backup-v1","version":1,...}
 *   rows     {"type":"row","table":"sources","row":{...}}
 *   last     {"type":"end","counts":{...},"checksum":"<fnv1a-hex>"}
 *
 * `checksum` is FNV-1a/32 over every byte of the NDJSON before the end line —
 * exactly the algorithm used by the app — so a truncated or hand-edited file is
 * rejected wholesale and nothing is half-imported.
 *
 * Import is merge-only by design, mirroring the app: it NEVER deletes rows.
 *   sources:         upsert by key, newer row wins (updated_at)
 *   search_tasks:    INSERT OR NOTHING on (kind, query)
 *   custom_products: INSERT OR NOTHING on normalized (existing user rows win)
 *   meta:            upsert by key, newer wins, only with include_meta=1
 */

export const BACKUP_FORMAT = 'ironpin-d1-backup-v1';
export const BACKUP_TABLES = ['sources', 'search_tasks', 'custom_products', 'meta'];
const MAX_IMPORT_BYTES = 30 * 1024 * 1024;

const encoder = new TextEncoder();

export function fnv1aHex(text) {
  let h = 0x811c9dc5 >>> 0;
  const bytes = encoder.encode(text);
  for (let i = 0; i < bytes.length; i += 1) {
    h ^= bytes[i];
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, '0');
}

export function buildBackupNdjson({ sources = [], searchTasks = [], customProducts = [], meta = [], exportedAt } = {}) {
  const exported = exportedAt || new Date().toISOString();
  const header = {
    type: 'header',
    format: BACKUP_FORMAT,
    version: 1,
    exported_at: exported,
    tables: BACKUP_TABLES,
  };
  const lines = [JSON.stringify(header)];
  const counts = {};
  const dump = (table, rows) => {
    counts[table] = rows.length;
    for (const row of rows) {
      lines.push(JSON.stringify({ type: 'row', table, row }));
    }
  };
  dump('sources', sources);
  dump('search_tasks', searchTasks);
  dump('custom_products', customProducts);
  dump('meta', meta);
  const body = `${lines.join('\n')}\n`;
  const end = { type: 'end', counts, checksum: fnv1aHex(body) };
  return `${body}${JSON.stringify(end)}\n`;
}

export function parseBackupNdjson(text) {
  if (typeof text !== 'string' || text.length === 0) {
    throw new Error('فایل بکاپ خالی است');
  }
  const lines = text.split('\n');
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  if (lines.length < 2) throw new Error('ساختار فایل بکاپ ناقص است');

  let header;
  try {
    header = JSON.parse(lines[0]);
  } catch {
    throw new Error('سطر اول فایل بکاپ JSON معتبر نیست');
  }
  if (header?.type !== 'header' || header?.format !== BACKUP_FORMAT) {
    throw new Error('این فایل بکاپ دیتابیس IronPin نیست (هدر نامعتبر)');
  }

  let end;
  try {
    end = JSON.parse(lines[lines.length - 1]);
  } catch {
    throw new Error('سطر پایانی فایل بکاپ JSON معتبر نیست');
  }
  if (end?.type !== 'end') throw new Error('سطر پایانی بکاپ پیدا نشد؛ فایل ناقص یا دستکاری‌شده است');

  const signedBody = `${lines.slice(0, -1).join('\n')}\n`;
  const actual = fnv1aHex(signedBody);
  if (String(end.checksum || '') !== actual) {
    throw new Error('جمع کنترلی فایل بکاپ مطابقت ندارد؛ فایل ناقص یا تغییرکرده است و بازیابی نمی‌شود');
  }

  const counts = end.counts || {};
  const tables = { sources: [], search_tasks: [], custom_products: [], meta: [] };
  for (const raw of lines.slice(1, -1)) {
    let item;
    try {
      item = JSON.parse(raw);
    } catch {
      throw new Error('یک سطر داده در فایل بکاپ JSON معتبر نیست');
    }
    if (item?.type !== 'row' || !Object.prototype.hasOwnProperty.call(tables, item?.table)) {
      throw new Error('سطر ناشناخته‌ای در فایل بکاپ وجود دارد');
    }
    tables[item.table].push(item.row);
  }
  for (const table of BACKUP_TABLES) {
    const claimed = Number(counts[table]);
    if (!Number.isFinite(claimed) || claimed !== tables[table].length) {
      throw new Error(`شمارش جدول ${table} با سطر پایانی مطابقت ندارد`);
    }
  }
  return { header, end, tables };
}

async function tableColumns(env, table) {
  const rows = (await env.DB.prepare(`PRAGMA table_info(${table})`).all()).results || [];
  return new Set(rows.map((r) => String(r.name)));
}

function intersectRow(row, allowed) {
  const out = {};
  for (const [key, value] of Object.entries(row || {})) {
    if (allowed.has(key)) out[key] = value;
  }
  return out;
}

function requireKeys(table, obj, keys) {
  for (const k of keys) {
    if (obj[k] === undefined || obj[k] === null || obj[k] === '') {
      throw new Error(`سطر جدول ${table} بدون ستون الزامی «${k}» است`);
    }
  }
}

function buildSourcesUpsert(cols, row) {
  const keys = Object.keys(row);
  if (!keys.length) return null;
  const placeholders = keys.map(() => '?').join(', ');
  const setClause = keys
    .filter((k) => k !== 'key')
    .map((k) => `${k} = excluded.${k}`)
    .join(', ');
  const sql =
    `INSERT INTO sources (${keys.join(', ')}) VALUES (${placeholders}) ` +
    `ON CONFLICT(key) DO UPDATE SET ${setClause} ` +
    `WHERE COALESCE(excluded.updated_at, 0) > COALESCE(sources.updated_at, 0)`;
  return { sql, args: keys.map((k) => row[k]) };
}

function buildNoopUpsert(table, conflictKeys, row) {
  const keys = Object.keys(row);
  const placeholders = keys.map(() => '?').join(', ');
  const sql = `INSERT INTO ${table} (${keys.join(', ')}) VALUES (${placeholders}) ON CONFLICT(${conflictKeys.join(', ')}) DO NOTHING`;
  return { sql, args: keys.map((k) => row[k]) };
}

function buildMetaUpsert(row) {
  const sql =
    'INSERT INTO meta (key, value, updated_at) VALUES (?, ?, ?) ' +
    'ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at ' +
    'WHERE COALESCE(excluded.updated_at, 0) > COALESCE(meta.updated_at, 0)';
  return { sql, args: [row.key, row.value, row.updated_at] };
}

export function buildImportStatements(parsed, { includeMeta = false, columns } = {}) {
  const statements = [];
  const report = { sources: 0, search_tasks: 0, custom_products: 0, meta: 0 };

  for (const row of parsed.tables.sources) {
    const clean = intersectRow(row, columns.sources);
    requireKeys('sources', clean, ['key']);
    const stmt = buildSourcesUpsert(columns.sources, clean);
    if (stmt) { statements.push(stmt); report.sources += 1; }
  }
  for (const row of parsed.tables.search_tasks) {
    const clean = intersectRow(row, columns.search_tasks);
    delete clean.id; // let SQLite assign fresh ids; natural key is (kind, query)
    requireKeys('search_tasks', clean, ['kind', 'query']);
    statements.push(buildNoopUpsert('search_tasks', ['kind', 'query'], clean));
    report.search_tasks += 1;
  }
  for (const row of parsed.tables.custom_products) {
    const clean = intersectRow(row, columns.custom_products);
    delete clean.id; // never fight the AUTOINCREMENT sequence; normalized is the natural key
    requireKeys('custom_products', clean, ['normalized']);
    statements.push(buildNoopUpsert('custom_products', ['normalized'], clean));
    report.custom_products += 1;
  }
  if (includeMeta) {
    for (const row of parsed.tables.meta) {
      const clean = intersectRow(row, columns.meta);
      requireKeys('meta', clean, ['key', 'value', 'updated_at']);
      statements.push(buildMetaUpsert(clean));
      report.meta += 1;
    }
  } else {
    report.meta = 0;
  }
  return { statements, report };
}

async function readUpToLimit(request, limit) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > limit) throw new Error('حجم بکاپ از سقف مجاز بیشتر است');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > limit) throw new Error('حجم بکاپ از سقف مجاز بیشتر است');
  return buf;
}

async function gunzipIfNeeded(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    return await new Response(stream).text();
  }
  return new TextDecoder().decode(bytes);
}

async function gzipText(text) {
  const stream = new Blob([text]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Response(stream).body;
}

export function backupAuthorized(request, env) {
  const expected = env.BACKUP_ADMIN_TOKEN;
  if (!expected) {
    return { ok: false, status: 503, error: 'بکاپ روی این سرویس فعال نیست (BACKUP_ADMIN_TOKEN تنظیم نشده)' };
  }
  const header = request.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  const given = match ? match[1].trim() : '';
  if (!given || given.length !== expected.length) {
    return { ok: false, status: 401, error: 'توکن بکاپ معتبر نیست' };
  }
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) {
    diff |= expected.charCodeAt(i) ^ given.charCodeAt(i);
  }
  return diff === 0
    ? { ok: true }
    : { ok: false, status: 401, error: 'توکن بکاپ معتبر نیست' };
}

async function tableRows(env, table) {
  return (await env.DB.prepare(`SELECT * FROM ${table}`).all()).results || [];
}

export async function exportBackup(env) {
  const [sources, searchTasks, customProducts, meta] = await Promise.all([
    tableRows(env, 'sources'),
    tableRows(env, 'search_tasks'),
    tableRows(env, 'custom_products'),
    tableRows(env, 'meta'),
  ]);
  const ndjson = buildBackupNdjson({ sources, searchTasks, customProducts, meta });
  const body = await gzipText(ndjson);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'application/gzip',
      'Content-Disposition': `attachment; filename="IronPin-d1-${stamp}.ironpin.jsonl.gz"`,
      'Cache-Control': 'no-store',
    },
  });
}

export async function importBackup(request, env) {
  const url = new URL(request.url);
  const dryRun = url.searchParams.get('dry_run') === '1';
  const includeMeta = url.searchParams.get('include_meta') === '1';

  const raw = await readUpToLimit(request, MAX_IMPORT_BYTES);
  const text = await gunzipIfNeeded(raw);
  const parsed = parseBackupNdjson(text);

  const columns = {
    sources: await tableColumns(env, 'sources'),
    search_tasks: await tableColumns(env, 'search_tasks'),
    custom_products: await tableColumns(env, 'custom_products'),
    meta: await tableColumns(env, 'meta'),
  };
  const { statements, report } = buildImportStatements(parsed, { includeMeta, columns });

  if (dryRun) {
    return {
      ok: true,
      dry_run: true,
      include_meta: includeMeta,
      would_apply: statements.length,
      report,
      checksum_verified: true,
    };
  }

  const CHUNK = 50;
  let applied = 0;
  for (let i = 0; i < statements.length; i += CHUNK) {
    const chunk = statements.slice(i, i + CHUNK);
    await env.DB.batch(chunk.map(({ sql, args }) => env.DB.prepare(sql).bind(...args)));
    applied += chunk.length;
  }
  return {
    ok: true,
    dry_run: false,
    include_meta: includeMeta,
    applied,
    report,
    checksum_verified: true,
  };
}
