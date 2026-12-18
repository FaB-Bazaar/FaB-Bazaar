-- 0145: repair game_results rows stored with an empty dedupe key.
--
-- From 2026-11-29 Talishar sends gameGUID "" on every game and carries the
-- per-game identifier (a 64-char hash) in gameID. The "" was stored in
-- talishar_game_guid, so the unique index on (deck_id, talishar_game_guid)
-- kept one game per deck and dropped every later one. The service now keys on
-- gameID when gameGUID is empty; this brings the rows saved in between to the
-- same shape, so a redelivery of one of those games is still recognised.
--
-- Safe: at most one "" row can exist per deck (the index enforced it), so
-- neither statement can collide. Idempotent.

UPDATE game_results
SET talishar_game_guid = talishar_game_id
WHERE talishar_game_guid = ''
  AND talishar_game_id IS NOT NULL
  AND talishar_game_id <> '';

-- No usable id at all: NULL is outside the partial unique index.
UPDATE game_results
SET talishar_game_guid = NULL
WHERE talishar_game_guid = '';
