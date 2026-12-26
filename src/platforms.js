/**
 * The «داخلی / خارجی» axis of the scanner is about the *platform*, not about the
 * seller's country.
 *
 * The scanner feeds IronPin with advertisements written by sellers **inside Iran**,
 * and it reads them from two families of networks:
 *
 *   ایرانی : بله، روبیکا، ایتا، سروش پلاس، آی‌گپ، گپ، ویراستی
 *   خارجی : تلگرام، واتساپ، اینستاگرام
 *
 * plus ordinary websites. A seller in Tehran can advertise on Telegram; a channel on
 * Bale is not "inside Iran" because of its audience but because of its platform. This
 * module is the single place that names the axis, so no page or document has to guess
 * it — and `platform_scope` must never be confused with `place_scope`, which is about
 * where the *seller* is («این فروشنده در شهر x و در ایران فعالیت دارد»).
 */

/** `kind` → how the source is published. */
export const PLATFORMS = {
  site: { name: 'وب‌سایت', scope: 'web', part: 0 },
  telegram: { name: 'تلگرام', scope: 'foreign', part: 1 },
  instagram: { name: 'اینستاگرام', scope: 'foreign', part: 1 },
  whatsapp: { name: 'واتساپ', scope: 'foreign', part: 1 },
  eitaa: { name: 'ایتا', scope: 'iran', part: 2 },
  bale: { name: 'بله', scope: 'iran', part: 2 },
  rubika: { name: 'روبیکا', scope: 'iran', part: 2 },
  soroush: { name: 'سروش پلاس', scope: 'iran', part: 2 },
  igap: { name: 'آی‌گپ', scope: 'iran', part: 2 },
  gap: { name: 'گپ', scope: 'iran', part: 2 },
  virasty: { name: 'ویراستی', scope: 'iran', part: 2 },
};

export const PLATFORM_SCOPE_NAMES = {
  iran: 'پیام‌رسان ایرانی',
  foreign: 'پیام‌رسان خارجی',
  web: 'وب‌سایت',
};

export const PLATFORM_SCOPE_LIST = ['iran', 'foreign', 'web'];

/** Which platforms belong to each side of the axis, as the API reports it. */
export function platformGroups() {
  const out = { iran: [], foreign: [], web: [] };
  for (const [kind, info] of Object.entries(PLATFORMS)) out[info.scope].push(info.name);
  return out;
}

export function platformOf(kind) {
  return PLATFORMS[kind]?.name || '';
}

export function platformScopeOf(kind) {
  return PLATFORMS[kind]?.scope || 'web';
}

/** The `part` a kind belongs to (0 sites, 1 foreign messengers, 2 Iranian messengers). */
export function partOf(kind) {
  return PLATFORMS[kind]?.part ?? 0;
}

/** True when a source of this kind matches `?platform=iran|foreign|web`. */
export function platformMatches(kind, scope) {
  const wanted = String(scope || '').trim().toLowerCase();
  if (!wanted || !PLATFORM_SCOPE_LIST.includes(wanted)) return true;
  return platformScopeOf(kind) === wanted;
}
