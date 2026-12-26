#!/usr/bin/env node
// Compares the search engines the scanner can use on *this* job: Iranian steel
// sellers, their city, and their social channels.
//
// Why it exists: the preferred engines (ihack, edgesearch) are a different class of
// tool from the scraping fallbacks (ddg-lite, yahoo, bing…), and the difference is
// not a matter of taste — on city queries an HTML scrape returns a handful of
// navigation links while the JSON APIs return hundreds of seller pages and channels.
// Run it again whenever an endpoint changes or a new one is registered.
//
// Usage:
//   node tool/engine-probe.mjs                 # built-in queries, all engines
//   node tool/engine-probe.mjs --queries q.txt # one query per line
//   node tool/engine-probe.mjs --json

import { readFileSync } from 'node:fs';
import { SEARCH_PROVIDERS, readEdgeSearchResults, readSearchResults } from '../src/engines.js';

const args = process.argv.slice(2);
const asJson = args.includes('--json');
const qFile = args.indexOf('--queries') >= 0 ? args[args.indexOf('--queries') + 1] : '';

const DEFAULT_QUERIES = [
  'قیمت میلگرد اصفهان تلفن',
  'پخش آهن آلات مشهد',
  'site:t.me آهن آلات شیراز',
  'فروش تیرآهن تبریز',
  'بنگاه آهن بناب',
  'ورق گالوانیزه کرج',
];

const queries = qFile
  ? readFileSync(qFile, 'utf8').split('\n').map((l) => l.trim()).filter(Boolean)
  : DEFAULT_QUERIES;

/** City words of a query: the result page should be about that city. */
const cityOf = (q) =>
  (q.match(/تهران|اصفهان|مشهد|شیراز|تبریز|کرج|بناب|قم|اهواز|یزد|رشت|کاشان|اراک|کرمان|همدان/g) || [])[0] || '';

const SOCIAL = /(?:^|\.)(?:t\.me|telegram\.me|instagram\.com|eitaa\.com|rubika\.ir|whatsapp\.com|bale\.ai)/i;

/** Uses the scanner's own parser, so the probe measures what the scanner actually sees. */
function parse(body, id) {
  const raw = /edgesearch|ihack/.test(id) ? readEdgeSearchResults(body) : readSearchResults(body, id);
  const list = Array.isArray(raw) ? raw : raw?.results || [];
  return list.map((r) => ({
    url: r.url || '',
    text: r.text || `${r.title || ''} ${(r.snippets || []).join(' ')} ${r.snippet || r.description || ''}`,
  }));
}

const ordered = SEARCH_PROVIDERS;
const report = [];

for (const engine of ordered) {
  const row = { engine: engine.id, preferred: !!engine.preferred, queries: queries.length, ok: 0, failed: 0, results: 0, cityHit: 0, social: 0, ms: 0 };
  for (const q of queries) {
    const started = Date.now();
    try {
      const res = await fetch(engine.buildUrl(q), {
        headers: { 'user-agent': 'Mozilla/5.0 (compatible; qwen-scanner-probe)' },
        signal: AbortSignal.timeout(engine.timeoutMs || 15000),
      });
      row.ms += Date.now() - started;
      const list = res.ok ? parse(await res.text(), engine.id) : [];
      if (list.length) row.ok++;
      else row.failed++;
      row.results += list.length;
      const city = cityOf(q);
      for (const r of list) {
        if (city && r.text.includes(city)) row.cityHit++;
        if (SOCIAL.test(r.url.replace(/^https?:\/\//, ''))) row.social++;
      }
    } catch {
      row.failed++;
    }
  }
  row.ms = Math.round(row.ms / queries.length);
  report.push(row);
}

if (asJson) {
  console.log(JSON.stringify(report, null, 2));
} else {
  console.log('engine                 pref  ok/q   results  cityHit  social  avg ms');
  for (const r of report) {
    console.log(
      `${r.engine.padEnd(22)} ${(r.preferred ? 'yes' : ' - ').padStart(4)}  ${String(r.ok).padStart(2)}/${r.queries}  ${String(r.results).padStart(8)}  ${String(r.cityHit).padStart(7)}  ${String(r.social).padStart(6)}  ${String(r.ms).padStart(6)}`
    );
  }
  console.log('\ncityHit = results whose title/snippet names the query city; social = result on a messenger domain.');
}
