-- 002 — place intelligence (city / province / country of a source)
--
-- The live v2.0.0 database has 1010 accepted sources and 55% of them carried
-- `city = 'نامشخص'`, because the server only matched 44 hard-coded names against
-- a page title. This migration adds the columns the place engine needs; the
-- Worker adds them by itself on its first tick (`ensureSchema`), so running this
-- file is optional and idempotent only in the sense that a column that already
-- exists must be skipped — run it only if you prefer the explicit route.
--
--   npx wrangler d1 execute qwen_scanner --file=./migrations/002_place.sql --remote

ALTER TABLE sources ADD COLUMN province TEXT NOT NULL DEFAULT '';
ALTER TABLE sources ADD COLUMN country TEXT NOT NULL DEFAULT '';
ALTER TABLE sources ADD COLUMN place_scope TEXT NOT NULL DEFAULT 'unknown';
ALTER TABLE sources ADD COLUMN city_basis TEXT NOT NULL DEFAULT '';
ALTER TABLE sources ADD COLUMN city_evidence TEXT NOT NULL DEFAULT '';
ALTER TABLE sources ADD COLUMN serp_text TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_sources_city ON sources(city, part, state);
CREATE INDEX IF NOT EXISTS idx_sources_scope ON sources(place_scope, state);
