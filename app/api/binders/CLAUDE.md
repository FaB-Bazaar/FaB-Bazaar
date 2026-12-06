# Binder API

Card collection management. All routes use `binderService` from `@/lib/services`.

## Endpoint Summary

| Route | Methods | Key Service Calls |
|-------|---------|-------------------|
| `/api/binders` | GET, POST | `listUserBinders()`, `createBinder()` |
| `/api/binders/[binderId]` | GET, PUT, DELETE | `getBinder()`, `updateBinder()`, `deleteBinder()` |
| `/api/binders/[binderId]/cards` | GET, POST | `getBinder()`, `addCardToBinder()` |
| `/api/binders/[binderId]/cards/[cardId]` | GET, PUT, DELETE | `getBinderCard()`, `updateBinderCard()`, `deleteBinderCard()`; PUT `{action:'removeCopies',count}` → `removeCopies()` (atomic decrement, row deleted at 0 — /scan Undo) |
| `/api/binders/[binderId]/bulk-update` | PATCH | `bulkUpdateCards()` |
| `/api/binders/[binderId]/copy` | POST | `getBinder()`, `copyBinder()` |
| `/api/binders/[binderId]/export` | GET | `getBinder()`, `getBinderCardsForExport()` |
| `/api/binders/[binderId]/wanted` | GET | `getWantedItemsInBinder()` — "Add my wants": the signed-in viewer's wanted for-trade items, `requestQuantity` = min(wanted, in binder); `?match=loose` = any printing (`lib/trade/allocate-wants.ts`, shared with `getUserTradeMatches`) |
| `/api/binders/transfer` | POST | Transfer cards between binders |
| `/api/users/[userId]/binders` | GET | `getUserBindersWithStats()` — public profile endpoint |

## ID-Only Lookups (Web API)

All web API routes accept **binder IDs only**, never slugs. Slug-based lookup (`findBinderByIdOrSlug`) is reserved for Discord and MCP integrations, which always scope by userId. This prevents cross-user collisions since slugs are not globally unique.

## Stats Architecture

- **Dirty flag pattern**: Card changes mark binder with `statsNeedUpdate: true`
- **Cron job** (`/api/cron/update-binder-stats`): Processes 100 dirty binders per run
- **Immediate recalc**: High-value cards (M/L/F/V rarity) trigger instant stats update
- Routes should never calculate stats — let the service + cron handle it

## User Binders Endpoint (`/api/users/[userId]/binders`)

Public-facing endpoint for profile pages. Query params:
- `includeStats=true` — full binder statistics (quantities, values, rarity counts)
- `includeShowcase=true` — featured cards for profile display

Rate limited (30 req/min per IP). Responses cached 5 minutes. Only returns public binders.

## Hidden Binder Value (migration 0099)

- **`hideValue` stripping is route-layer, not service** — the service only persists/surfaces the flag. `[binderId]/cards` GET deletes `totalValue`/`valueForTrade`/`valueNotForTrade` from `metadata.stats` for non-owners; `/api/users/[userId]/binders` strips them unconditionally (endpoint is anonymous + cached — no viewer identity exists); `/api/discord/binder` list mode nulls `totalValue` for non-owner viewers (bot omits the 💰 dropdown line on null). Owners always get full values. A new surface that exposes binder totals must add its own check.
- **`defaultSort` is validated in the service** against `BINDER_SORT_OPTIONS` (`contracts/IBinderService.ts`); `null` clears. Keep that list in sync with the binder page's sort dropdown.
- **Client `BinderService.updateSettings` whitelists payload fields** — a new binder setting must be added to its explicit payload object or it's silently dropped before reaching the PUT route (hit with hideValue/defaultSort).

## Visibility (migration 0141)

- **`visibility.level` is the single source of truth** (`public` / `unlisted` / `private`). `is_public` is a database GENERATED column derived from it (true for public and unlisted) — never write it; an insert or update that sets it fails. Callers that still send a legacy `isPublic` are translated to a level in the service (`levelForCreate` / `levelForUpdate`).
- **One rule set, two twins**: `lib/binder/visibility.ts` (`canAccessBinder(binder, purpose, viewerId)`, pure — routes, Discord handlers and components import it) and `lib/services/postgres/binder/visibility-sql.ts` (`binderOpenToSql(purpose)` for queries). Purposes: `view`, `whoHas`, `matching`, `discord` (Discord needs a viewable level plus its flag — a private binder is shown through Discord to its owner only). A new surface that shows one person's binder to another picks a purpose and calls these — don't hand-write flag checks.
- **Pass the requester to `getBinder`** — it enforces `view` access; calling it without a user id denies even the owner of a private binder.
- **Matching deliberately ignores the level**: a private binder with `allowInMatching` still produces trade matches, shown without a link (`binderViewable`).
- `allowInSearch` and `allowApiExport` are stored and shown in settings but nothing enforces them. The `friends` level is treated as private.
- Test fixtures that need a private binder insert `visibilityLevel: 'private'`.

## Copy Behavior

`copyBinder()` enforces privacy: all copied cards set to `forTrade: false`. Generates unique slug with `copy-` prefix.

## Slug Usage

Slugs exist as binder metadata for display (e.g., navbar, profile URLs). They are **not** used as identifiers in web API routes. Discord/MCP use `findBinderByIdOrSlug(slug, userId)` and `getOrCreateBinderBySlug(userId, slug)` — always scoped to a specific user.
