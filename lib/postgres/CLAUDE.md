# PostgreSQL Schema Reference

Fully normalized PostgreSQL schema with Drizzle ORM. All related data fetched via JOINs (2-5ms on 40k+ rows). All PKs are text nanoids, not auto-increment integers.

- **Schema**: `lib/postgres/schema.ts` (source of truth for all columns/indexes)
- **Config**: `drizzle.config.ts`
- **Connection**: `lib/postgres/db.ts` (node-postgres pool, max 20 clients)
- **Migrations**: `lib/postgres/migrations/` (0000 through the current latest — check `ls lib/postgres/migrations/ | sort | tail` to find the next number). Auto-apply on deploy via `scripts/run-migrations.sh` (idempotent; tracks applied names in `_applied_migrations`). Apply locally with `docker exec -i fabbazaar-postgres psql -U fabbazaar -d fabbazaar < <file>` — `psql` is not on the host PATH.

## Enums

| Enum | Values |
|------|--------|
| `visibility_level` | `public`, `private`, `friends`, `unlisted` |
| `condition` | `NM`, `LP`, `MP`, `HP`, `DMG` |
| `priority` | `low`, `medium`, `high`, `urgent` |
| `deck_category` | `hero`, `equipment`, `maindeck`, `sideboard`, `inventory` |

## Tables

| Table | Purpose | Owner FK |
|-------|---------|----------|
| `users` | Accounts, auth, profiles, roles | — |
| `cards` | Card-level data (one per logical card). 40+ boolean type/class flags, 13 talent flags, format legality. **`essences text[]`** is hero-only — the essence card pools a hero grants access to (Terra → `{earth}`, Oldhim → `{earth,ice}`); empty `{}` for every non-hero card. Populated by pipeline 003 from the `"essence of X"` keyword. | — |
| `printings` | Physical printings (set + edition + foiling). Pricing, images, rarity/foiling flags | `cards.cardUniqueId` |
| `binders` | Named collections. Visibility, feature flags (allowWhoHas, allowInSearch, etc.) | `users.id` CASCADE |
| `inventory_items` | Card holdings per (binder, printing, condition, language). forTrade/forSale flags | `users.id` + `binders.id` CASCADE |
| `wants_items` | Want list entries. One per (user, printing) | `users.id` CASCADE |
| `decks` | Decks with `publicId` (nanoid for URLs), `metadata` (JSONB for matchups etc.), `folder` (free-form user label for /decks grouping; NULL = unfiled, service trims + caps at `DECK_FOLDER_MAX_LENGTH`; migration 0103) | `users.id` CASCADE |
| `deck_cards` | Join table: deck + printing + category + quantity | `decks.id` CASCADE |
| `deck_versions` | Immutable copies of a deck's list, saved on request and numbered per deck (`snapshot` JSONB: cards with printing, zone, quantity, name, pitch; `content_hash` skips a save identical to the latest). `deck_cards` stays the working copy. Migration 0133. `decks.talishar_version` (0134) names the version the Talishar export serves; NULL = the live deck | `decks.id` CASCADE, `users.id` SET NULL (`created_by`) |
| `deck_partner_shares` | Which connected apps (OAuth clients — partner game clients such as Cintari) a deck is sent to; one row = sent. Toggled in deck Settings → "Send to"; the partner play API (`/api/partner/v1/play`) lists and serves only these. Migration 0135 | `decks.id` CASCADE, `oauth_clients.client_id` CASCADE |
| `articles` | CMS content. `contentType`: hero/article/guide/news/strategy/tournament. `sections` is JSONB | `users.id` CASCADE |
| `oauth_clients` | Registered OAuth 2.1 clients | `users.id` CASCADE (nullable) |
| `oauth_allowlist` | Which OAuth apps may connect at all: `redirect_host` (exact host, any port — AI assistants) or `client_id` (one app, e.g. Cintari), each for `full` / `partner` / `all` access. Managed at `/admin/oauth-apps`; rules in `lib/oauth/allowlist.ts`. Migration 0136 (seeded with claude.ai, chatgpt.com, agent.meta.ai, callback.mistral.ai, localhost, 127.0.0.1) | `users.id` SET NULL (`created_by`) |
| `oauth_authorization_codes` | Short-lived auth codes with PKCE support | — |
| `oauth_access_tokens` | Bearer + refresh tokens | — |
| `tier_lists` | A player's named hero rankings for My Results. `format` (cc / silver_age / blitz / living_legend / commoner), `tiers` JSONB `[{ label, color, heroes: [talishar hero id] }]` top tier first; checked by `lib/tier-lists/tier-list.ts`. Migration 0151 | `users.id` CASCADE |
| `site_settings` | Key-value store (key text PK, value JSONB) | — |
| `sets` | Set metadata reference data — SOURCE OF TRUTH for set names, release dates, `release_order` (global chronological, spaced by 10), `display_order` (curated printing-carousel ranking used by `sortPrintings`; migration 0062), category/tier, `is_core`. Seeded by migration 0061. `lib/fab-constants/sets-data.generated.ts` is a generated snapshot — never edit it by hand; run `scripts/generate-set-constants.ts` after changing rows (sync pinned by `lib/fab-constants/sets-sync.test.ts`) | — |
| `daily_movers` | Daily price-signal sink (gainers, decliners, breakouts, steady risers). 1-year retention. PK `(as_of_date, signal_type, printing_id)` | `printings.printingId` (logical) |
| `card_facet_tag_votes` | Community facet votes, 1 per (card, tag, user). ≥2 distinct voters projects into `cards.facet_tags`. Migration 0080 | `cards`, `users` CASCADE |
| `facet_tag_suggestions` | New-facet-term review queue (curator approve mints a `facet_tag_definitions` row) | `users` |
| `facet_tag_audit` | Append-only facet add/remove log. **NO FKs by design** — survives user/card deletion (accountability) | — |
| `collectibles` | Global admin-curated non-card catalog (playmats first; `kind` enum is extensible). NOT binder inventory — deliberately no printing/condition/pricing. Unique `(kind, name, year)`. Migration 0085 | `users.id` SET NULL (`created_by`) |
| `user_collectible_marks` | One have/want mark per (user, collectible) — `status` enum, upserted. Powers /playmats toggles + counts | `users.id`, `collectibles.id` CASCADE |
| `collectible_submissions` | Crowdsourced catalog suggestions: `collectible_id` NULL = new-entry proposal, set = edit suggestion (proposed fields nullable = "no change"). Superadmin approve applies to catalog; reviewed rows kept for audit. Migration 0087 | `users.id` CASCADE, `collectibles.id` CASCADE |
| `printing_image_hashes` | RETIRED (2026-10): perceptual hashes for the old artwork-matching card scanner; nothing reads or writes it since `/scan` reads card names in the browser (`lib/scan/banner`). Kept until a migration drops it. |
| `feed_overrides` | Manual corrections to the fab-cube feed (whitelisted `tcgplayer_*` fields), applied by pipeline step 02 BEFORE price lookup. Match key: collector_number + optional edition/foiling + language. Managed at `/admin/feed-overrides`. Migration 0095 | `users.id` SET NULL (`created_by`) |
| `market_feed_listings` | Curated anonymous daily buy/sell prices from Facebook groups (`/feed`). Written only by the superadmin `submit_market_feed` MCP tool → `POST /api/feed`, which REPLACES a whole `feed_date`. No poster names by design; `post_url` (0116) links the Facebook post — https Facebook hosts only, tracking params stripped by the service. `card_unique_id` NULL = unmatched or ambiguous name. `side` 'trade' = wanted in exchange (price NULL allowed only there) and `variant` (Marvel / Extended Art / …) added in 0117. `region` ('na'/'eu'/'apac', 0118): a submission replaces one (feed_date, region). Migrations 0115–0118 | `cards` SET NULL, `users.id` SET NULL (`created_by`) |

## Relationship Map

```
users
 ├── binders
 │    └── inventory_items → printings → cards
 ├── wants_items → printings → cards
 ├── decks
 │    └── deck_cards → printings → cards
 ├── articles
 └── oauth_clients
      └── oauth_authorization_codes, oauth_access_tokens

cards ──< printings (one card, many printings)

daily_movers ──> printings (one row per (date, signal, printing); populated by pipeline)
```

All user-owned tables cascade-delete when the user is deleted.

## Key Design Notes

- Card stats (pitch, power, etc.) live on `cards`, not `deck_cards` — JOIN through `printings`
- `inventory_items` uniqueness: `(binderId, printingId, condition, language)`
- `decks.metadata` (JSONB) stores matchup sideboard configs
- `printings` has denormalized price category booleans (`isBudget`, `isUnder5`, etc.) for fast filtering
- Emails are AES-encrypted; `emailHash` column used for lookups
- `daily_movers` is populated by the pipeline (DuckDB → Postgres reverse-ETL), never from app code. Not in `schema.ts` yet — add a Drizzle definition before any service-layer access.
- Drizzle `timestamp` columns are **date-mode** (expect a JS `Date`). JSON route bodies deliver ISO **strings** — coerce with `new Date(...)` at the API route before passing to a service, or the insert throws (hit on `events.startDate/endDate`).
- After a prod-data refresh, the `PostgresSetsService` orphan-code test fails when printings reference sets newer than the seeded `sets` rows — data drift, not code. Add the missing `sets` rows, then regenerate constants.
- Strict name search is **accent-insensitive** (migration 0066): `immutable_unaccent(name) ILIKE immutable_unaccent(query)`, served by `cards_name_unaccent_trgm_idx` so it stays index-fast. `unaccent()` is only STABLE, so the `IMMUTABLE` wrapper (`unaccent('unaccent', $1)` — dictionary pinned) is required to build a functional index on it. Without the wrapper+index, wrapping the column in `unaccent` falls back to a seq scan.
- Source anchors (0088): `printings.fab_cube_printing_id/lss_print_id/lss_print_code`, `cards.fab_cube_card_id`. Anchors are upstream references — internal PKs NEVER change; reconciliation stamps anchors in place (pipeline 005 `_reconcile_anchors` is the only writer on existing rows). `fab_cube_* IS NULL` = provisional.
