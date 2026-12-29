-- 0147: the six common "Runechant of …" auras (IAR152–157) are Silver Age and
-- Commoner legal.
--
-- They were spoiled a set early: the Marvel full-art versions were rare pulls in
-- Omens packs, already carrying their IAR collector numbers (printings created
-- 2026-05-25, rarity v), plus a GEM promo. apply_provisional_legality()
-- (0112 / 0130 / 0137) flagged them then, from those Marvel / promo printings: CC,
-- Blitz and Living Legend only. The common IAR printings arrived in July, but the function
-- only touches rows with every flag false, so Silver Age and Commoner stayed false
-- and a winning Silver Age list (Skirmish Season 16, Viserai) could not hold them.
--
-- Checked against CardVault's card_legality (2026-12-29): Envy, Gluttony, Lust,
-- Pride, Sloth and Wrath are Silver Age + Commoner legal; the majestic Runechant
-- of Greed (IAR145) is legal in neither and is left alone.
--
-- Legality columns are admin-owned (pipeline 005 never writes them), so this
-- sticks. Keyed by name, not card_unique_id, because locally-ingested sets have
-- different ids. Idempotent.

UPDATE cards SET silver_age_legal = true, commoner_legal = true, updated_at = NOW()
WHERE NOT (silver_age_legal AND commoner_legal)
  AND lower(name) IN ('runechant of envy', 'runechant of gluttony', 'runechant of lust',
                      'runechant of pride', 'runechant of sloth', 'runechant of wrath');
