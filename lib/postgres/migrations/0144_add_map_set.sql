-- 0144: register MAP (Archive Pack - Part the Mistveil), the Japanese-only
-- sibling of RAP (0064). It has no English printings of its own; its cards are
-- anchored to English printings in other sets.
--
-- Ordering values are appended at the end (MAX+1) so they can't collide with
-- the existing unique release_order / display_order. Idempotent via ON CONFLICT.

INSERT INTO sets (
  code, display_code, name, release_date,
  release_order, display_order,
  category, tier, is_core, has_first_edition, unlimited_before_first
) VALUES (
  'map', 'MAP', 'Archive Pack - Part the Mistveil', NULL,
  (SELECT COALESCE(MAX(release_order), 0) + 1 FROM sets),
  (SELECT COALESCE(MAX(display_order), 0) + 1 FROM sets),
  'non-standard', 5, false, false, false
) ON CONFLICT (code) DO NOTHING;
