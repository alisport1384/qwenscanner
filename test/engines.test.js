import assert from 'node:assert/strict';
import {
  ALL_PROVIDERS,
  DIRECTORY_PROVIDERS,
  EDGE_SEARCH_PROVIDERS,
  SEARCH_PROVIDERS,
  answersQuestion,
  isChallengeOrBlocked,
  querySearchProvider,
  readEdgeSearchResults,
  readSearchResults,
  saysNoResults,
  unwrapResultLink,
} from '../src/engines.js';

// 2 preferred EdgeSearch endpoints + the 6 registered fallback engines that still
// answer. The five that never returned a result in ~6000 live searches are gone:
// yahoo (0 ok / 798 fail), yahoo-ca (0/789), zarebin (0/437, 403), and the channel
// directories canaljoo.ir (0/110, 404) and canalha.ir (0/110, network).
assert.equal(SEARCH_PROVIDERS.length, 8);
assert.equal(EDGE_SEARCH_PROVIDERS.length, 2);
assert.equal(DIRECTORY_PROVIDERS.length, 4);
const ids = new Set(ALL_PROVIDERS.map((p) => p.id));
for (const dead of ['yahoo', 'yahoo-ca', 'zarebin', 'dir:canaljoo.ir', 'dir:canalha.ir']) {
  assert.ok(!ids.has(dead), `${dead} must stay removed: it never answered`);
}
// The ones the counters say do answer must still be registered.
for (const alive of ['ddg', 'ddg-lite', 'gerdoo', 'naver', 'bing', 'bing-html']) {
  assert.ok(ids.has(alive), `${alive} answers in production and must stay`);
}

// Preferred order is explicit: ihack first, edgesearch second, then the fallbacks
assert.deepEqual(
  SEARCH_PROVIDERS.slice(0, 2).map((p) => p.id),
  ['ihack', 'edgesearch']
);
assert.equal(SEARCH_PROVIDERS[0].preferred, 1);
assert.equal(SEARCH_PROVIDERS[1].preferred, 2);
assert.equal(SEARCH_PROVIDERS[0].buildUrl('a b'), 'https://search.ihack.uk/api/v1/search?q=a%20b');
assert.equal(
  SEARCH_PROVIDERS[1].buildUrl('a b'),
  'https://edgesearch.alisportrst.workers.dev/api/v1/search?q=a%20b'
);
assert.ok(SEARCH_PROVIDERS.slice(2).every((p) => !p.preferred));

// EdgeSearch JSON contract: results[].url + snippets[] (live shape of 2026-12-26)
const edgeJson = JSON.stringify({
  query: 'قیمت میلگرد مشهد',
  results: [
    {
      title: 'قیمت میلگرد آجدار در انبار مشهد',
      url: 'https://mashhadfoolad.com/rebar',
      snippets: ['در جدول زیر قیمت میلگرد در مشهد را مشاهده می‌کنید', 'تماس 051-37281401'],
      engines: ['google_cse'],
    },
    { title: 'کانال', url: 'https://t.me/s/AhanPrice', snippets: [], engines: ['duckduckgo'] },
    { title: 'بدون آدرس', url: '', snippets: ['x'], engines: [] },
  ],
  partial: true,
  engine_errors: [{ engine: 'brave', error: 'HTTP 429' }],
});
const edge = readEdgeSearchResults(edgeJson);
assert.equal(edge.ok, true);
assert.equal(edge.results.length, 2);
assert.equal(edge.results[0].url, 'https://mashhadfoolad.com/rebar');
assert.ok(edge.results[0].text.includes('051-37281401'));
assert.equal(edge.partial, true);
assert.equal(edge.errors.length, 1);
// The same body read through the generic entry point
assert.equal(readSearchResults(edgeJson, 'ihack').length, 2);
assert.equal(readSearchResults(edgeJson, 'edgesearch').length, 2);
// Anything that is not the contract is a provider failure, never "no results"
assert.equal(readEdgeSearchResults('<html>502 Bad Gateway</html>').ok, false);
assert.equal(readEdgeSearchResults('{"detail":"nope"}').ok, false);
assert.equal(readEdgeSearchResults('').ok, false);

// A provider answering 200 with valid JSON but outside the contract → bad_json
const fakeFetch = (body, status = 200) => async () => ({
  ok: status < 400,
  status,
  url: 'https://search.ihack.uk/api/v1/search?q=x',
  async text() {
    return body;
  },
});
const badJson = await querySearchProvider(
  SEARCH_PROVIDERS[0],
  'قیمت آهن',
  fakeFetch('<html>edge down</html>')
);
assert.equal(badJson.status, 'bad_json');
const goodJson = await querySearchProvider(SEARCH_PROVIDERS[1], 'قیمت آهن', fakeFetch(edgeJson));
assert.equal(goodJson.status, 'ok');
assert.equal(goodJson.results.length, 2);
const notFound = await querySearchProvider(SEARCH_PROVIDERS[0], 'قیمت آهن', fakeFetch('{}', 404));
assert.equal(notFound.status, 'http_error');

// Unwrap DDG, Yahoo, Bing redirect links
assert.equal(
  unwrapResultLink('https://duckduckgo.com/l/?uddg=https%3A%2F%2Fahanmelal.com%2Frebar'),
  'https://ahanmelal.com/rebar'
);
assert.equal(
  unwrapResultLink('https://r.search.yahoo.com/_ylt=abc/RU=https%3a%2f%2fasreahan.com%2f/RK=2/RS=xyz'),
  'https://asreahan.com/'
);
const bingB64 = 'a1' + btoa('https://fardadfoolad.ir/').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
assert.equal(
  unwrapResultLink(`https://www.bing.com/ck/a?!&&p=1&u=${bingB64}&ntb=1`),
  'https://fardadfoolad.ir/'
);

// Parse Bing RSS XML
const rss = `<?xml version="1.0"?><rss><channel>
  <item>
    <title>قیمت میلگرد امروز - آهن ملل</title>
    <link>https://ahanmelal.com/rebar</link>
    <description>فروش میلگرد آجدار اصفهان با قیمت روز</description>
  </item>
</channel></rss>`;
const rssHits = readSearchResults(rss, 'bing');
assert.equal(rssHits.length, 1);
assert.equal(rssHits[0].url, 'https://ahanmelal.com/rebar');
assert.ok(answersQuestion('قیمت میلگرد امروز', rssHits));

// Parse Zarebin JSON
const zJson = JSON.stringify({
  results: [
    { web_link: 'https://t.me/s/ahanprice', title: 'کانال قیمت آهن', description: 'فروش میلگرد' },
  ],
});
const zHits = readSearchResults(zJson, 'zarebin');
assert.equal(zHits.length, 1);
assert.equal(zHits[0].url, 'https://t.me/s/ahanprice');

// Challenge & no-results checks
assert.equal(saysNoResults('متاسفانه هیچ نتیجه‌ای یافت نشد'), true);
assert.equal(isChallengeOrBlocked(429, 'Too many requests'), true);
assert.equal(isChallengeOrBlocked(200, '<html><body>Please verify you are a human</body></html>'), true);
assert.equal(isChallengeOrBlocked(200, '<html><body>قیمت میلگرد</body></html>'), false);

console.log('engines.test.js PASS');
