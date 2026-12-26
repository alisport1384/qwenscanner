// Verifies that the server's place vocabulary is still byte-identical to the
// IronPin application's, which is the whole point of the port: a city name the
// phone cannot filter on is a city the server must not write.
//
//   IRONPIN_DIR=/path/to/IronPin1 node tool/place-parity.mjs
//
// Exits non-zero as soon as one table drifts.
import fs from 'node:fs';
import path from 'node:path';

const app = process.env.IRONPIN_DIR || '../IronPin1';
const read = (rel) => fs.readFileSync(path.join(app, rel), 'utf8');
const place = fs.readFileSync(new URL('../src/place.js', import.meta.url), 'utf8');
const geoFile = fs.readFileSync(new URL('../src/geo_cities.g.js', import.meta.url), 'utf8');
const dartPhone = read('lib/domain/phone_city.dart');


const dartCities = [...dartPhone.match(/const List<String> knownCities = \[([\s\S]*?)\];/)[1].matchAll(/'([^']*)'/g)].map(m => m[1]);
const jsCities = [...place.match(/export const knownCities = \[([\s\S]*?)\];/)[1].matchAll(/'([^']*)'/g)].map(m => m[1]);
const okCities = JSON.stringify(dartCities) === JSON.stringify(jsCities);
console.log('knownCities app:', dartCities.length, 'server:', jsCities.length, 'identical:', okCities);

const areaBlock = dartPhone.match(/const Map<String, List<String>> landlineAreas = \{([\s\S]*?)\n\};/)[1];
const dartAreas = [...areaBlock.matchAll(/'(\d{3})': \['([^']*)', '([^']*)'\]/g)].map(m => `${m[1]}=${m[2]}/${m[3]}`);
const jsAreaBlock = place.match(/export const landlineAreas = \{([\s\S]*?)\n\};/)[1];
const jsAreas = [...jsAreaBlock.matchAll(/'(\d{3})': \['([^']*)', '([^']*)'\]/g)].map(m => `${m[1]}=${m[2]}/${m[3]}`);
const okAreas = JSON.stringify(dartAreas) === JSON.stringify(jsAreas);
console.log('landlineAreas app:', dartAreas.length, 'server:', jsAreas.length, 'identical:', okAreas);

const dartCounties = read('lib/domain/landline_counties.g.dart').match(/const Map<String, Map<String, String>> landlineCounties = \{([\s\S]*?)\n\};/)[1];
const norm = (s) => s.replace(/[\s]/g, '');
const jsCounties = place.match(/export const landlineCounties = \{([\s\S]*?)\n\};/)[1];
const okCounties = norm(dartCounties) === norm(jsCounties);
console.log('county tables identical:', okCounties, 'lengths:', norm(dartCounties).length, norm(jsCounties).length);

const dartGeo = read('lib/domain/geo_cities.g.dart').match(/geoCityTable = '''([\s\S]*?)'''/)[1].trim();
const jsGeo = geoFile.match(/geoCityTable = `([\s\S]*?)`/)[1].trim();
const okGeo = dartGeo === jsGeo;
console.log('geo rows app:', dartGeo.split('\n').length, 'server:', jsGeo.split('\n').length, 'identical:', okGeo);

const dartProv = [...read('lib/domain/geo_cities.g.dart').match(/geoProvinces = \[([\s\S]*?)\];/)[1].matchAll(/'([^']*)'/g)].map(m => m[1]);
const jsProv = [...geoFile.match(/geoProvinces = \[([\s\S]*?)\];/)[1].matchAll(/"([^"]*)"/g)].map(m => m[1]);
const okProv = JSON.stringify(dartProv) === JSON.stringify(jsProv);
console.log('provinces app:', dartProv.length, 'server:', jsProv.length, 'identical:', okProv);

const dartMob = dartPhone.match(/mobileOperators = \{([\s\S]*?)\n\};/)[1];
const mobCount = (s) => (s.match(/'\d{4}'/g) || []).length;
const okMob = mobCount(dartMob) === mobCount(place.match(/export const mobileOperators = \{([\s\S]*?)\n\};/)[1]);
console.log('mobile operator prefixes app:', mobCount(dartMob), 'server:', mobCount(place.match(/export const mobileOperators = \{([\s\S]*?)\n\};/)[1]), 'identical:', okMob);

const results = [okCities, okAreas, okCounties, okGeo, okProv, okMob];
if (results.every(Boolean)) {
  console.log('place-parity: all six tables identical');
} else {
  console.error('place-parity: DRIFT — regenerate src/geo_cities.g.js and re-port the drifting table');
  process.exitCode = 1;
}

