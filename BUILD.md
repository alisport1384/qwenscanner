# راهنمای ساخت، راه‌اندازی و استقرار — سرور هوش جستجوگر ۲ (`qwenscanner v2.0`)

این راهنما نحوهٔ راه‌اندازی، بازنشانی دیتابیس D1، تست و استقرار سرور آنلاین **هوش جستجوگر ۲ (Searcher-2)** برای اپلیکیشن **IronPin** را شرح می‌دهد.

> از نسخهٔ **۲.۰.۰** به بعد، این سرویس **منحصراً هوش جستجوگر ۲** (کشف و راستی‌آزمایی منابع فروش مقاطع فولادی) را اجرا می‌کند و هیچ‌گونه استخراج قیمت (`ironpin_quotes` / Searcher-1 / OCR / AI) روی سرور انجام نمی‌دهد.

---

## ۰. پیش‌نیازها

| مورد | توضیح |
|------|-------|
| حساب Cloudflare | پلن رایگان (`Workers Free` + `D1 Free`) کافی است |
| Node.js | نسخهٔ ۲۰ یا بالاتر (`node -v`) |
| npm | همراه Node.js |
| Wrangler | نسخهٔ ۴ (`npx wrangler --version`) |

---

## ۱. تنظیم متغیرهای احراز هویت Cloudflare

```bash
export CLOUDFLARE_API_TOKEN="YOUR_CLOUDFLARE_API_TOKEN"
export CLOUDFLARE_ACCOUNT_ID="YOUR_CLOUDFLARE_ACCOUNT_ID"
```

برای نمایش آمار مصرف Cloudflare در پنل وب (`src/usage.js`)، سه Secret زیر روی Worker لازم است:

```bash
npx wrangler secret put CF_API_TOKEN
npx wrangler secret put CF_ACCOUNT_ID
npx wrangler secret put CF_D1_ID
```

---

## ۲. ساختار پروژه و فایل‌ها

| فایل | نقش |
|------|-----|
| `wrangler.toml` | پیکربندی Worker، اتصال D1 (`DB`)، دارایی‌های ایستا (`public/`)، کرون `*/5 * * * *` و متغیرهای محدودکننده |
| `wipe.sql` | حذف کامل جداول قدیمی و جدید برای شروع تمیز |
| `schema.sql` | ایجاد ۴ جدول بهینه و ایندکس‌گذاری‌شده (`meta`, `custom_products`, `sources`, `search_tasks`) |
| `src/index.js` | نقطهٔ ورود Worker (`fetch` برای API/پنل و `scheduled` برای اجرای کرون) |
| `src/api.js` | روتر REST API (`/api/sources`, `/api/status`, `/api/scan/trigger`, `/api/config`, `/api/products`, `/api/usage/refresh`, `/api/reset`, `/api/backup/export`, `/api/backup/import`) |
| `src/classify.js` | طبقه‌بندی لینک‌ها (`classifyLink`، `webAddressOf` برای `tg://`/`et://`، تفکیک ۳ لیست، پیش‌نمایش `/s/`) |
| `src/banks.js` | واژگان محصولات فولادی، تشخیص اقلام غیرفلزی (`isNonMetal`)، `tradeEvidence` / `sellsGoods`، بانک پرس‌وجوهای `FinderPlan`، پرس‌وجوهای محصولات سفارشی، شهر و خطوط تماس |
| `src/engines.js` | اتصال به **دو موتور اولویت‌دار** (`ihack` روی `search.ihack.uk`، `edgesearch` روی `edgesearch.alisportrst.workers.dev`، هر دو با `/api/v1/search?q=` و پاسخ JSON)، **۶ موتور پشتیبان** (`ddg`, `ddg-lite`, `bing`, `naver`, `bing-html`, `gerdoo`) و **۴ دایرکتوری کانال ایرانی**؛ پنج موتوری که در ~۶۰۰۰ جستجوی زنده هیچ نتیجه‌ای نداده بودند (`yahoo`, `yahoo-ca`, `zarebin`, `dir:canaljoo.ir`, `dir:canalha.ir`) حذف شدند |
| `src/place.js` | شناسایی شهر منبع — پورت موتور مکان IronPin: پیش‌شمارهٔ ثابت و رقم شهرستان، تلفن همراه فقط اپراتور، لینک نقشه و مختصات (GeoNames)، آدرس نوشته‌شده، شهر/کشور خارج از ایران، شاهد و مبنای هر تشخیص |
| `src/geo_cities.g.js` | جدول تولیدشدهٔ ۸۳۲ شهر ایران (۳۱ استان) از همان `geo_cities.g.dart` اپلیکیشن — تولیدشده، دستی ویرایش نشود |
| `migrations/002_place.sql` | ستون‌های تازهٔ شهر/استان/کشور برای دیتابیس موجود (`ensureSchema` هم خودکار همان‌ها را می‌افزاید) |
| `src/verifier.js` | تحلیلگر سبک HTML بدون ساخت درخت DOM سنگین (زیر سقف ۱۰ میلی‌ثانیه CPU) و راستی‌آزمایی صفحهٔ عمومی |
| `src/finder.js` | موتور چرخشی هوش جستجوگر ۲، مدیریت `cooldown` موتورها و دامنه‌ها، پیمایش عمق ۲، چرخه ۲۴ ساعته قابل تنظیم و صف محصولات سفارشی |
| `src/usage.js` | پایش مصرف و سقف‌های پلن رایگان Cloudflare Workers و D1 |
| `public/index.html` | پنل اصلی سبک (وضعیت چرخه، نگهبان لیمیت‌های کلادفلر، پاک‌سازی ۶ماهه/دستی و مدیریت محصولات) |
| `public/sources.html` | صفحه اختصاصی و صفحه‌بندی‌شدهٔ فهرست منابع (`/sources`) برای سبک ماندن بارگذاری پنل اصلی |
| `src/backup.js` | اکسپورت/ایمپورت کل دیتابیس (بخش ۶ را ببینید) |
| `test/*.test.js` | ۷ سوئیت آزمون مستقل (`classify`, `banks`, `place`, `engines`, `verifier`, `finder`, `backup`) |

---

## ۳. راه‌اندازی و پاک‌سازی دیتابیس D1

اگر دیتابیس قبلی وجود دارد و می‌خواهید کامل پاک و از نو ساخته شود:

```bash
npm run db:wipe
npm run db:apply
```

یا برای توسعهٔ محلی:

```bash
npm run db:apply:local
```

بررسی جداول ساخته‌شده:

```bash
npx wrangler d1 execute qwen_scanner --command="SELECT name FROM sqlite_master WHERE type='table'" --remote
```

جداول مورد انتظار: `meta`, `custom_products`, `sources`, `search_tasks`.

---

## ۴. اجرای آزمون‌ها و استقرار

```bash
npm install
npm test
npm run deploy
```

آدرس تولید فعال: `https://qwen-scanner.qwen-rag.workers.dev/`

### مهاجرت دیتابیس موجود (نسخهٔ ۲.۰.۰ → ۲.۱.۰)

ستون‌های `province`, `country`, `place_scope`, `city_basis`, `city_evidence`, `serp_text`
در اولین تیک خودکار Worker اضافه می‌شوند (`ensureSchema`). اگر اجرای دستی را ترجیح می‌دهید:

```bash
npx wrangler d1 execute qwen_scanner --file=./migrations/002_place.sql --remote
```

سپس یک بار `POST /api/places/backfill` را بزنید تا شهر ردیف‌های قدیمی از روی
`contact`/`title`/`site_name`/`serp_text` بازسازی شود.

### اجرای کامل روی runtime واقعی، بدون هیچ حساب Cloudflare

`wrangler dev` همان `workerd` تولید را اجرا می‌کند و D1 را محلی می‌سازد؛ برای سنجش
«چقدر از شهرها واقعاً پیدا می‌شود» لازم نیست چیزی deploy شود:

```bash
npx wrangler d1 execute qwen_scanner --local --file=./schema.sql
# ردیف‌های واقعی: یک دامپ از API زنده را به INSERT تبدیل کنید
curl -s https://qwen-scanner.qwen-rag.workers.dev/api/sources > /tmp/live.json
XDG_CONFIG_HOME=/tmp/xdg npx wrangler dev --port 8799 --ip 0.0.0.0 --local
curl -s -X POST -H 'content-type: application/json' -d '{"limit":400}' \
  http://127.0.0.1:8799/api/places/backfill
curl -s http://127.0.0.1:8799/api/places
```

> اگر `~/.config` یک فایل باشد (نه پوشه)، `XDG_CONFIG_HOME` را به یک مسیر نوشتنی بدهید،
> وگرنه wrangler با `ENOTDIR` بالا نمی‌آید.

### دو ابزار سنجش

```bash
node tool/place-bench.mjs /tmp/live.json   # پوشش شهر روی دادهٔ واقعی، در برابر واژگان ۲.۰.۰
node tool/engine-probe.mjs                 # مقایسهٔ موتورها روی کوئری‌های شهری
```

`place-bench` اگر موتور مکان از واژگان قدیمی بدتر شود با کد خروج ۱ تمام می‌شود، پس می‌تواند
به CI هم وصل شود. `engine-probe` همان پارسر خود Worker را به کار می‌برد تا عددها با آنچه
اسکنر می‌بیند یکی باشد.

---

## ۵. تنظیمات پلن رایگان Cloudflare (در `wrangler.toml`)

```toml
[triggers]
crons = ["*/5 * * * *"]

[vars]
DEFAULT_REFRESH_HOURS = "24"
SEARCH_QUERIES_PER_TICK = "3"
VERIFIES_PER_TICK = "8"
MAX_SUBREQUESTS_PER_TICK = "28"
FETCH_TIMEOUT_MS = "9000"
```

* سقف‌های Cloudflare Free: **۱۰ میلی‌ثانیه CPU** و **۵۰ درخواست خروجی (`subrequests`)** در هر اجرا، **۵ میلیون ردیف خواندن** و **۱۰۰ هزار نوشتن** روزانه در D1، **۵۰۰ مگابایت** فضای D1، و **۱۰۰ هزار درخواست** روزانهٔ Worker.
* در زمان بیکاری چرخه، هر تیک کرون `*/5 * * * *` تنها ۲–۴ ردیف ایندکس‌شده می‌خواند و در کمتر از ۱ میلی‌ثانیه متوقف می‌شود.

---

## ۶. مرجع API

| متد | مسیر | توضیح |
|-----|------|-------|
| `GET` | `/api/health` | بررسی سلامت، نسخه (`2.1.0`)، ترتیب موتورها و حالت اجرا (`searcher2-only`) |
| `GET` | `/api/sources` | خروجی رسمی `ironpin-sources-v1` برای اپلیکیشن IronPin (پشتیبانی از `?readable=1`, `?part=0\|1\|2`, `?product=...`, `?city=...`, `?province=...`, `?scope=iran\|abroad\|unknown`) |
| `GET` | `/api/places` | توزیع منابع تاییدشده بر اساس شهر/استان و دامنهٔ داخل یا خارج ایران |
| `POST` | `/api/places/backfill` | بازسازی `city`/`province`/`city_basis` ردیف‌های قدیمی از متن ذخیره‌شده روی همان ردیف (`{ limit }`) |
| `GET` | `/api/status` | وضعیت کامل چرخه، شمارش ۳ لیست، وضعیت موتورها (۲ اولویت‌دار + ۶ پشتیبان + ۴ دایرکتوری)، پوشش شهر (`ok_city_known`/`ok_city_unknown`/`ok_abroad`)، محصولات سفارشی و مصرف Cloudflare |
| `POST` | `/api/scan/trigger` | اجرای فوری یک برش اسکن (یا شروع چرخه جدید در صورت بیکار بودن) |
| `POST` | `/api/config` | تغییر بازه اسکن خودکار (`refresh_hours`: ۱ تا ۱۶۸) و بازه نگهداری منابع (`retention_months`: ۱ تا ۳۶، پیش‌فرض ۶) |
| `POST` | `/api/sources/purge` | پاک‌سازی دستی منابع (`{ mode: "older", months }` یا `{ mode: "all" }` برای حذف همهٔ منابع) |
| `GET` | `/api/products` | فهرست محصولات سفارشی افزوده‌شده |
| `POST` | `/api/products` | افزودن محصول سفارشی `{ name }` و صف‌کردن فوری پرس‌وجوهای کشف منبع |
| `DELETE` | `/api/products?id=<id>` | حذف محصول سفارشی و پرس‌وجوهای در انتظار آن |
| `POST` | `/api/usage/refresh` | بروزرسانی مستقیم آمار مصرف از API کلودفلر |
| `POST` | `/api/reset` | پاک‌سازی داده‌های کشف‌شده و بازنشانی شمارنده‌ها |
---

## ۶. اکسپورت و ایمپورت دیتابیس روی کلودفلر (از نسخهٔ ۲.۲.۰)

بکاپ کامل D1 به همان سبک فایل بکاپ محلی اپ (`*.ironpin.jsonl.gz`) — تنها با یک فراخوانی HTTP، و بدون هیچ تغییری در کد اپ:

```bash
# خروجی (خواندن فقط): دانلود بکاپ فشرده
curl -H "Authorization: Bearer $BACKUP_ADMIN_TOKEN" \
     -o IronPin-d1-backup.ironpin.jsonl.gz \
     https://qwen-scanner.qwen-rag.workers.dev/api/backup/export

# اعتبارسنجی بکاپ بدون هرگونه نوشتن (dry run)
curl -X POST -H "Authorization: Bearer $BACKUP_ADMIN_TOKEN" \
     --data-binary @IronPin-d1-backup.ironpin.jsonl.gz \
     -H 'Content-Type: application/gzip' \
     'https://qwen-scanner.qwen-rag.workers.dev/api/backup/import?dry_run=1&include_meta=1'

# بازیابی واقعی (ادغام؛ هرگز حذفی انجام نمی‌شود) — اول dry_run را اجرا کنید
curl -X POST -H "Authorization: Bearer $BACKUP_ADMIN_TOKEN" \
     --data-binary @IronPin-d1-backup.ironpin.jsonl.gz \
     -H 'Content-Type: application/gzip' \
     'https://qwen-scanner.qwen-rag.workers.dev/api/backup/import?include_meta=1'
```

نکات ایمنی:

- هر دو endpoint نیازمند Secret `BACKUP_ADMIN_TOKEN` هستند؛ اگر تنظیم نشده باشد endpointها `503` برمی‌گردانند و توکن اشتباه `401` می‌دهد. بقیهٔ endpointها هنوز عمومی هستند (مثل قبل).
- فرمت: NDJSON — خط اول `header` با `format: ironpin-d1-backup-v1`، سپس یک سطر به ازای هر ردیف، خط آخر `end` با شمارش‌های هر جدول و `checksum` (FNV-1a/32 روی همهٔ بایت‌های قبل از خط پایان). فایل ناقص یا دستکاری‌شده **به‌صورت کل رد می‌شود** و هیچ ردیفی نوشته نمی‌شود.
- **بازیابی فقط ادغامی است**: `sources` با `key` و فقط اگر `updated_at` فایل جدیدتر باشد؛ `search_tasks` و `custom_products` با کلید طبیعی و `DO NOTHING` (ردیف‌های موجود حفظ می‌شوند)؛ جدول `meta` فقط با `include_meta=1` و باز هم اگر تازه‌تر باشد. هیچ‌وقت چیزی حذف نمی‌شود. برای بازسازی کامل پس از خرابی، ابتدا `dry_run=1` را اجرا کنید.
- دیتابیس زنده رقابتی است (کرون هر ۵ دقیقه) — گرفتن بکاپ در حین اجرا امن است (هر جدول با یک `SELECT` یکپارچه خوانده می‌شود).
- حجم همین نسخه (دسامبر ۲۰۲۶): حدود ۲۵۰KB gzip؛ سقف ایمپورت ۳۰ مگابایت.
- تنظیم Secret (یک بار): `npx wrangler secret put BACKUP_ADMIN_TOKEN` سپس deploy. **توکن را در ریپو ذخیره نکنید.**
