import assert from 'node:assert/strict';
import {
  abroadIn,
  addressIn,
  cityCount,
  cityInText,
  citiesInText,
  classifyPhone,
  landlineAreas,
  latin,
  nearestCity,
  parseMapsUrl,
  phonesIn,
  placeKey,
  provinceOf,
  resolvePlace,
  resolvePlaceForSource,
  evidenceLine,
} from '../src/place.js';

// ---------------------------------------------------------------- vocabulary
// The city vocabulary is the app's (IronPin1 lib/domain/phone_city.dart), not a
// server-only list: a name the phone can filter on must be a name the server can
// write, otherwise `cityMatches` in the app never matches the row.
assert.ok(cityCount > 800, `gazetteer must stay the app's GeoNames table (${cityCount})`);
assert.equal(provinceOf('مشهد'), 'خراسان رضوی');
assert.equal(provinceOf('اصفهان'), 'اصفهان');
assert.equal(provinceOf('کاشان'), 'اصفهان');
assert.equal(provinceOf('شهر ناموجود'), '');

// -------------------------------------------------------------------- phones
assert.equal(latin('۰۹۱۲-۳۴۵ ۶۷۸۹'), '0912-345 6789');
assert.equal(placeKey('خرم‌آباد'), placeKey('خرم آباد'));

const landline = classifyPhone('05137281401');
assert.equal(landline.kind, 'ثابت');
assert.equal(landline.city, 'مشهد');
assert.equal(landline.province, 'خراسان رضوی');
assert.equal(landline.complete, true);

// county digits of اصفهان: 031-552… is کاشان, not the provincial capital
const county = classifyPhone('03155234567');
assert.equal(county.city, 'کاشان');
assert.equal(county.countyLevel, true);
assert.equal(county.province, 'اصفهان');

// a shared prefix is never resolved below the province
const shared = classifyPhone('03142234567');
assert.equal(shared.city, 'اصفهان');
assert.equal(shared.countyLevel, false);

// a mobile names an operator, never a city (this is the honest refusal)
const mobile = classifyPhone('09151234567');
assert.equal(mobile.kind, 'موبایل');
assert.equal(mobile.city, '');
assert.equal(mobile.operator, 'همراه اول');
assert.ok(mobile.evidence === undefined);

// an unknown landline prefix stays unknown instead of being guessed
assert.equal(classifyPhone('09999999999').city, '');

// every documented area code is a two-digit map on a three-character key
for (const [code, place] of Object.entries(landlineAreas)) {
  assert.equal(code.length, 3, code);
  assert.equal(place.length, 2, code);
  assert.ok(place[0] && place[1], code);
}

// phone extraction from real-world shapes (RTL, bracketed, truncated)
const phones = phonesIn(`
  تلفن: ۰۲۱-۹۱۳۲۳۰۰۰
  دفتر مشهد: 91323000-051
  موبایل: +98 912 345 6789
`);
assert.ok(phones.some((p) => p.city === 'تهران'));
assert.ok(phones.some((p) => p.city === 'مشهد'));
assert.ok(phones.some((p) => p.kind === 'موبایل'));

// --------------------------------------------------------------------- text
assert.equal(cityInText('دفتر فروش مشهد بلوار طرحچی'), 'مشهد');
assert.equal(cityInText('تهران بازار آهن شادآباد'), 'تهران');
// a mill in a price list is not the seller's city
assert.equal(citiesInText('میلگرد نیشابور در مشهد').includes('نیشابور'), false);
assert.equal(citiesInText('میلگرد نیشابور در مشهد')[0], 'مشهد');
// written address lines only
assert.ok(addressIn('آدرس: مشهد، بلوار توس ۷').startsWith('مشهد'));
assert.ok(addressIn('محل بارگیری: اصفهان، شهرک صنعتی').includes('اصفهان'));
assert.equal(addressIn('کارخانه ذوب آهن اصفهان قیمت میلگرد'), '');

// ---------------------------------------------------------------- maps links
const coordsLink = parseMapsUrl('https://www.google.com/maps/@32.6539,51.6660,15z');
assert.equal(coordsLink.kind, 'مختصات');
assert.equal(coordsLink.city, 'اصفهان');
assert.equal(coordsLink.cityBasis, 'مختصات');

const placeLink = parseMapsUrl('https://www.google.com/maps/place/Mashhad/');
assert.equal(placeLink.city, 'مشهد');

const shortLink = parseMapsUrl('https://maps.app.goo.gl/KyKq5eXyZ');
assert.equal(shortLink.kind, 'لینک کوتاه');
assert.equal(shortLink.city, '');

// A coordinate inside Iran's bounding box but closer to a foreign city is abroad:
// the Gulf coast (دبی، شارجه، دوحه، کویت) lies inside that box, so a plain box
// test would have filed a Dubai yard under Iran.
const abroadCoords = parseMapsUrl('https://www.google.com/maps/@25.2048,55.2708,12z');
assert.equal(abroadCoords.inIran, false);
assert.equal(abroadCoords.city, 'دبی');
assert.equal(abroadCoords.country, 'امارات');
// …and a coordinate genuinely in Iran stays in Iran
const iranCoords = parseMapsUrl('https://www.google.com/maps/@36.2970,59.6060,14z');
assert.equal(iranCoords.inIran, true);
assert.equal(iranCoords.country, '');

assert.equal(nearestCity(36.297, 59.606).city.name, 'مشهد');

// ------------------------------------------------------------------- abroad
assert.deepEqual(abroadIn('دفتر ما در اربیل، عراق'), { city: 'اربیل', country: 'عراق' });
assert.deepEqual(abroadIn('قیمت آهن در تهران'), { city: '', country: '' });
assert.equal(abroadIn('فروش میلگرد دبی').country, 'امارات');

// ------------------------------------------------------------ resolve ladder
// 1) written address wins over every other signal
const byAddress = resolvePlace('آدرس: مشهد بلوار توس\nتلفن: 021-91323000');
assert.equal(byAddress.city, 'مشهد');
assert.equal(byAddress.basis, 'آدرس نوشته‌شده در متن');
assert.equal(byAddress.province, 'خراسان رضوی');
assert.equal(byAddress.scope, 'iran');

// 2) then a map pin
const byMaps = resolvePlace('موقعیت: https://www.google.com/maps/@35.6944,51.4215,16z');
assert.equal(byMaps.city, 'تهران');
assert.equal(byMaps.basis, 'مختصات لینک نقشه');

// 3) then a landline
const byPhone = resolvePlace('تلفن ثابت: 051-37281401\nهمراه: 09151234567');
assert.equal(byPhone.city, 'مشهد');
assert.ok(byPhone.basis.startsWith('پیش‌شماره'), byPhone.basis);
assert.ok(evidenceLine(byPhone).includes('051'));

// 4) a mobile alone yields «نامشخص» — never a guess
const mobileOnly = resolvePlace('تماس: 09151234567');
assert.equal(mobileOnly.city, 'نامشخص');
assert.equal(mobileOnly.scope, 'unknown');
assert.ok(evidenceLine(mobileOnly).includes('شهر از شماره همراه تعیین نمی‌شود'));

// 5) conflicting evidence is reported, not silently dropped
const conflicting = resolvePlace('نشانی: تهران، جاده قدیم کرج\nتلفن ثابت: 051-37281401');
assert.equal(conflicting.city, 'تهران', 'the written address wins');
assert.ok(conflicting.evidence['مقایسه شواهد شهر'].includes('مشهد'), 'the landline city is kept as weighed evidence');

// 6) a seller outside Iran is recorded as such, not as «نامشخص»
const abroad = resolvePlace('دفتر ما در اربیل، صادرات میلگرد به عراق');
assert.equal(abroad.city, 'اربیل');
assert.equal(abroad.country, 'عراق');
assert.equal(abroad.scope, 'abroad');
assert.ok(evidenceLine(abroad).includes('خارج از ایران'));

// ------------------------------------------------ source-level (name) rung
// A channel/site name is the seller's own text and is used after the ladder.
const namedChannel = resolvePlaceForSource({ name: 'کانال تلگرام فولاد گستر مشهد' });
assert.equal(namedChannel.city, 'مشهد');
assert.equal(namedChannel.basis, 'نام سایت/کانال');

const namedAbroad = resolvePlaceForSource({ name: 'آهن آلات دبی | صادرات' });
assert.equal(namedAbroad.city, 'دبی');
assert.equal(namedAbroad.scope, 'abroad');

// The ladder still wins over the name, and the disagreement is written down
const ladderWins = resolvePlaceForSource({
  name: 'فولاد گستر مشهد',
  contact: 'نشانی: اصفهان، شهرک صنعتی',
});
assert.equal(ladderWins.city, 'اصفهان');
assert.ok(ladderWins.evidence['مقایسه شواهد شهر'].includes('مشهد'));

// A snippet that names only a mill leaves the source unknown
assert.equal(resolvePlaceForSource({ snippet: 'قیمت میلگرد نیشابور امروز' }).city, 'نامشخص');
// …while a snippet that names the seller's place is used
assert.equal(resolvePlaceForSource({ snippet: 'آهن فروشی مشهد، تلفن 05137281401' }).city, 'مشهد');
// -------------------------------------------------------------------- url rung
// A social channel has no public text, so its Persian/latin handle is sometimes the
// only thing the seller ever wrote about themselves; a product path names a mill.

const fromHandle = resolvePlaceForSource({
  key: 'instagram:ahanalat.shiraz',
  url: 'https://instagram.com/ahanalat.shiraz',
});
assert.equal(fromHandle.city, 'شیراز');
assert.equal(fromHandle.scope, 'iran');
assert.equal(fromHandle.basis, 'نشانی اینترنتی/شناسه منبع');
assert.equal(fromHandle.province, 'فارس');

// Persian handle
assert.equal(resolvePlaceForSource({ key: 'eitaa:tehran_ahan' }).city, 'تهران');

// A product path names a mill, not the seller's office.
assert.equal(
  resolvePlaceForSource({
    url: 'https://assen.ir/factory/قیمت-میلگرد-نیشابور',
    key: 'site:assen.ir/factory/قیمت-میلگرد-نیشابور',
  }).city,
  'نامشخص'
);

// A latin slug about steel is not a city either.
assert.equal(
  resolvePlaceForSource({
    url: 'https://moshaveranahan.com/steel/sheet/foulad-mobarakeh-sheet',
    key: 'site:moshaveranahan.com/steel/sheet/foulad-mobarakeh-sheet',
  }).city,
  'نامشخص'
);

// A city name buried inside a domain word is not that city.
assert.equal(
  resolvePlaceForSource({ url: 'https://sarina-steel.ir/price', key: 'site:sarina-steel.ir/price' }).city,
  'نامشخص'
);

// A landline beats a handle when the row has both.
const phoneBeatsHandle = resolvePlaceForSource({
  contact: '051-37281401',
  url: 'https://instagram.com/ahanalat.shiraz',
  key: 'instagram:ahanalat.shiraz',
});
assert.equal(phoneBeatsHandle.city, 'مشهد');
assert.equal(phoneBeatsHandle.basis, 'پیش‌شماره و رقم‌های شهرستان تلفن ثابت');

// ------------------------------------------------------- abroad, as evidence
// A live database of 1011 sources had 17 rows labelled «بیرون از ایران» by a plain
// mention rule; all 17 were a weekday, an Isfahan district or a history paragraph.
assert.deepEqual(abroadIn('گزارش دوشنبه ۲ آذر ۱۴۰۵'), { city: '', country: '' });
assert.deepEqual(abroadIn('انبار اصفهان، سه‌راه خمینی‌شهر به طرف نجف آباد'), { city: '', country: '' });
assert.equal(
  resolvePlace('برای انتقال گاز به لامپ‌ها در خیابان‌های لندن اختراع شد').scope,
  'unknown'
);
assert.equal(resolvePlace('هم‌وزن اروپا، ورق سیاه ضخامت ۲').scope, 'unknown');

// A seller signal is what turns a foreign city into the seller's city.
const erbil = resolvePlace('دفتر ما در اربیل، صادرات میلگرد به عراق');
assert.equal(erbil.city, 'اربیل');
assert.equal(erbil.scope, 'abroad');

// A landline of the seller beats a foreign city mentioned in the same page.
const tehranBeatsDubai = resolvePlace('مشاور املاک دبی، تلفن دفتر تهران 02188451234');
assert.equal(tehranBeatsDubai.city, 'تهران');
assert.equal(tehranBeatsDubai.scope, 'iran');

// A country in free text is a market, not an address; the mention is kept as evidence.
const marketOnly = resolvePlace('تولید ورق و صادرات به بازار اروپا و آمریکا');
assert.equal(marketOnly.scope, 'unknown');
assert.ok(marketOnly.evidence['شهر خارجی رد شد'].length > 0);

// ------------------------------------------------ the mill is not the seller
// «میلگرد نیشابور» is a product of فولاد خراسان, not a seller in Nishapur; what
// matters is where the seller is present.
const millNames = [
  'قیمت امروز میلگرد نیشابور ۱۶ هزار تومان',
  'میلگرد آجدار فولاد خراسان نیشابور، آج ۴۰۰',
  'قیمت تیرآهن ذوب آهن اصفهان و ورق فولاد مبارکه',
  'نبشی و ناودانی سرمد ابرکوه موجود',
  'قیمت میلگرد میانه و فولاد بناب',
  'آنالیز شمش فولاد خوزستان',
];
for (const text of millNames) {
  assert.equal(resolvePlace(text).city, 'نامشخص', `factory name is not a seller city: ${text}`);
}
// …and the same holds for a channel whose whole name is a product of a mill
assert.equal(resolvePlaceForSource({ name: 'میلگرد نیشابور | قیمت روز' }).city, 'نامشخص');

// Presence of the seller is what counts: office, warehouse, stock, branch.
assert.equal(resolvePlace('فروشنده میلگرد در مشهد موجود است').city, 'مشهد');
assert.equal(resolvePlace('فروشنده میلگرد در مشهد موجود است').basis, 'نشانهٔ حضور فروشنده در متن');
assert.equal(resolvePlace('انبار ما در بناب').city, 'بناب');
assert.equal(resolvePlace('دفتر فروش در تبریز و شعبه در ارومیه').city, 'تبریز');
// A destination list is not a presence list.
assert.equal(resolvePlace('ارسال به مشهد و تبریز و شیراز').city, 'نامشخص');

// The product word does not have to touch the city: size and grade words in between
// still make it a mill. A preposition before the city means the opposite.
assert.equal(resolvePlace('قیمت روز میلگرد آجدار سایز ۱۶ نیشابور').city, 'نامشخص');
assert.equal(resolvePlace('قیمت میلگرد خراسان رضوی نیشابور').city, 'نامشخص');
assert.equal(resolvePlace('فروشنده میلگرد در مشهد موجود است').city, 'مشهد');
assert.equal(resolvePlace('توزیع ورق در تبریز').city, 'تبریز');

// A size range keeps the mill reading, so the city after it is still a mill town.
assert.equal(
  resolvePlace('قیمت میلگرد ۱۴ تا ۲۸ نیشابور\nقیمت میلگرد ساده در انبار مشهد').city,
  'مشهد'
);
assert.equal(resolvePlace('میلگرد ۱۰ الی ۳۲ اصفهان').city, 'نامشخص');

console.log('place.test.js PASS');
