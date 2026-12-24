-- 0146: an article's slug is unique per author, not across the whole site.
--
-- Articles are read at /articles/<author>/<slug>, so two authors may use the
-- same slug; one author still may not use it twice.
--
-- Safe: every existing slug is unique site-wide (the constraint being dropped
-- enforced it), so the per-author index cannot collide. Idempotent.

ALTER TABLE articles DROP CONSTRAINT IF EXISTS articles_slug_unique;

CREATE UNIQUE INDEX IF NOT EXISTS articles_author_slug_unique
  ON articles (author_id, slug);
