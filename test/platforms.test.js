// The «داخلی/خارجی» axis is the platform family, not the seller's country.
import assert from 'node:assert/strict';
import {
  PLATFORMS,
  PLATFORM_SCOPE_LIST,
  partOf,
  platformGroups,
  platformOf,
  platformScopeOf,
} from '../src/platforms.js';
import { MESSENGERS_KINDS, classifyLink } from '../src/classify.js';

// Every messenger the classifier can produce must be named on the axis.
const iran = ['eitaa', 'bale', 'rubika', 'soroush', 'igap', 'gap', 'virasty'];
const foreign = ['telegram', 'instagram', 'whatsapp'];
for (const kind of [...iran, ...foreign, 'site']) {
  assert.ok(PLATFORMS[kind], `${kind} must be a known platform`);
  assert.ok(PLATFORM_SCOPE_LIST.includes(platformScopeOf(kind)));
}
for (const kind of iran) {
  assert.equal(platformScopeOf(kind), 'iran', `${kind} is an Iranian platform`);
  assert.equal(partOf(kind), 2, `${kind} belongs to part 2`);
}
for (const kind of foreign) {
  assert.equal(platformScopeOf(kind), 'foreign', `${kind} is a foreign platform`);
  assert.equal(partOf(kind), 1, `${kind} belongs to part 1`);
}
assert.equal(platformScopeOf('site'), 'web');
assert.equal(partOf('site'), 0);

// The classifier and the axis must agree, otherwise the panel would lie.
for (const kind of MESSENGERS_KINDS) {
  assert.ok(PLATFORMS[kind], `classifier emits ${kind} but the axis does not know it`);
  assert.equal(partOf(kind), PLATFORMS[kind].part);
}

// Friends' platforms and their real domains.
const cases = [
  ['https://ble.ir/ahan_mashhad', 'bale', 'iran'],
  ['https://bale.ai/ahan_mashhad', 'bale', 'iran'],
  ['https://rubika.ir/ahan_mashhad', 'rubika', 'iran'],
  ['https://rubika.app/ahan_mashhad', 'rubika', 'iran'],
  ['https://eitaa.com/ahan_mashhad', 'eitaa', 'iran'],
  ['https://splus.ir/ahan_mashhad', 'soroush', 'iran'],
  ['https://igap.net/ahan_mashhad', 'igap', 'iran'],
  ['https://gap.im/ahan_mashhad', 'gap', 'iran'],
  ['https://virasty.com/ahan_mashhad', 'virasty', 'iran'],
  ['https://t.me/ahan_mashhad', 'telegram', 'foreign'],
  ['https://www.instagram.com/ahan.mashhad/', 'instagram', 'foreign'],
];
for (const [url, kind, scope] of cases) {
  const c = classifyLink(url);
  assert.ok(c, `${url} must classify`);
  assert.equal(c.kind, kind, url);
  assert.equal(platformScopeOf(c.kind), scope, url);
  assert.equal(c.part, partOf(kind), `${url} part must match the axis`);
}

// The reported groups name the platforms, so no reader has to guess.
const groups = platformGroups();
assert.ok(groups.iran.includes('بله') && groups.iran.includes('روبیکا') && groups.iran.includes('ویراستی'));
assert.ok(groups.foreign.includes('تلگرام') && groups.foreign.includes('واتساپ'));
assert.equal(groups.web[0], 'وب‌سایت');
assert.equal(platformOf('telegram'), 'تلگرام');

console.log('platforms.test.js PASS');
