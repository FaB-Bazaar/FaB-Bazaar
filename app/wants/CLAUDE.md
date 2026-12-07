# CLAUDE.md - app/wants

Wants list pages: a user's "cards I'm looking for" feature, with an owner view and a public/shared view.

## Routes

| Path | File | Who | Shows |
|------|------|-----|-------|
| `/wants` | `page.tsx` | Signed-in user | Their Main list, editable (`OwnerWantsView`) |
| `/wants/list/[listId]` | `list/[listId]/page.tsx` | Anyone | ONE address per list, like `/binder/[binderId]`: the owner gets the editable `OwnerWantsView`, anyone else the read-only `SharedWantsView`; a private list shows "This wants list is private"; an unknown ID "not found" |
| `/wants/[userId]` | `[userId]/page.tsx` | Anyone | That person's wants by user ID: every list the viewer may see, added up (`SharedWantsView`). The pre-lists share link — still works |

The pages are thin wrappers; the two views live in `components/wants/OwnerWantsView.tsx` and `components/wants/SharedWantsView.tsx`. All are `"use client"` and fetch on mount. There is no SSR for these routes.

**A list is addressed by its ID in every URL — never by name or slug**, which are only unique per user (the slug stays as metadata for Discord/MCP lookups scoped to a user). `lib/wants/active-list.ts`: `wantsListShareHref` (the address anyone can open, Main included) and `wantsPageHref` (where the owner goes when they pick a list — Main keeps `/wants`). `/wants/list/[listId]` asks `GET /api/wants/lists/[listId]`, which answers for whoever is asking and says whether they own the list.

## Data flow

```
page.tsx ──► wantsClient.* ──► /api/wants/* ──► wantsService (PostgresWantsService)
```

- Owner page uses **`@/lib/client/wants-client`** for all CRUD — never `fetch()` directly.
- Shared page reads via raw `fetch('/api/wants/user/[userId]')` (read-only; no client wrapper needed) and `fetch('/api/users/find?userId=...')` for the display name.
- Shared page is allowed to render even when the viewer is unauthenticated; `useSession()` only drives `isOwnWantsList` for the title.

## Wants lists (migration 0142)

Wants live in named lists: `users → wants_lists → wants_items`, the way inventory lives in binders. The database, service, API and the OWNER page are list-aware; the shared page still shows one combined list.

- **`OwnerWantsView` works on one list** (`listId` prop; omitted = Main). `components/wants/WantsListSwitcher` is the row of tabs (selected = check + top border): pick, "New list", and rename / delete for the selected list (no delete on Main). Picking a list is a navigation to its address. Every item call passes the active list id; cards from `GET /api/wants` carry `wantsListId`, which `WantsCard` (printing swap) and the acquire sheet pass through. With a single list the title stays "My Wants List"; with several it is the list's name. Share copies the list's own address. If the lists fail to load, the view falls back to the combined one.

- **Main list.** Every user has exactly one default list ("Main"; partial unique index). A wants item written WITHOUT a list lands there — the service resolves it, and a database trigger does the same for any direct insert. Main cannot be deleted or archived.
- **One printing per LIST**, not per user (`unique_wants_list_printing`). An item's list must belong to the item's user (composite foreign key); deleting a list deletes its items.
- **Lists add up.** A printing on several of a user's lists is ONE want with the summed quantity and the highest priority. Queries that show someone's wants to another person, or match them against inventory, read `wantsRollup()` (`lib/services/postgres/wants/wants-rollup.ts`) instead of `wants_items` directly — who-wants and both store-match queries do; trade matching and "my wants in this binder" sum in code. A new cross-user wants query starts from the rollup. Priority order lives there too (`PRIORITIES_BY_RANK`: urgent, high, medium, low).
- **Naming a list is always optional.** Every item endpoint and service method takes an optional list (`wantsListId` in a body, `?listId=` in a query). Without one:
  - add → Main (even if the card is on another list)
  - get / update / remove / mark-as-acquired → the card's only copy, or Main's copy when it is on several lists, else highest priority then oldest (`resolveWantRowId`)
  - read (`getUserWants`, so `/api/wants`, `/api/wants/get`, the shared page) → the combined view: one item per printing, lists added up; `wantsListId` is set only when the card is on exactly one list
- **List endpoints**: `/api/wants/lists` (GET, POST), `/api/wants/lists/[listId]` (PATCH, DELETE), `/api/wants/lists/[listId]/move` (POST). Renaming keeps the slug so shared links keep working; moving merges into a card already on the target list.
- **Binder auto-decrement spills across lists**: copies added to a binder come off the highest-priority want first, then the oldest, then the next list; `wantsRemoved[].fromLists` names the lists.
- **List visibility: a private list counts only for its owner.** Rules live in `lib/wants/list-visibility.ts` (`canAccessWantsList(list, purpose, viewerId)`; purposes `view`, `whoWants`, `matching`, `discord`; presets; request validation) with a SQL twin in `lib/services/postgres/wants/wants-list-visibility-sql.ts`. Unlike binders, EVERY use by someone else needs a viewable level (public/unlisted) AND that use's flag. There is no `is_public` twin and no cross-field fixing: a private list is closed whatever its switches say.
- **Say who is looking.** Reads take the viewer: `getUserWants(userId, { viewerId, purpose })`, `getTotalWantsQuantity(userId, viewerId)`, `countUserWants(userId, viewerId)`, `getAllWantsForUser(userId, viewerId)`, and `wantsRollup({ openTo })`. The default is the STRICT one — no viewer means "someone else": only lists open to the purpose count. A caller reading the signed-in user's own wants must pass their id as `viewerId`, or their private lists are hidden from them. `/api/wants/user/[userId]` reads the session for this (the owner sees all their lists on the shared page); the Discord bot calls it with `?purpose=discord`.
- **Setting visibility**: `POST /api/wants/lists` and `PATCH /api/wants/lists/[listId]` accept `visibility: { level, allowInMatching, allowWhoWants, allowDiscordCommands }` and `hideValue`. Main can be made private.
- **Settings UI**: the switcher's "…" menu → Settings opens `WantsListSettingsDialog` (level + the three per-use switches, shown off and locked while private). "New list" offers two presets, Public and Private buy list (`WANTS_LIST_PRESETS`). A private list's tab carries a lock. Sharing a private list still copies the link and shows a toast saying only the owner can open it, with a button to the settings (`wantsListShareNotice`).
- **Link previews**: `list/[listId]/layout.tsx` (text from `lib/wants/list-preview.ts`). The lookup is made as a signed-out visitor, so a private or missing list falls back to the generic preview and reveals nothing — not its name, owner or cards.
- **`hideValue` has no UI on purpose**: it is stored and the API accepts it (nothing sets it today), but no page or preview shows a list's TOTAL to other people, so there is nothing to hide yet. Per-card prices are public market data. If a total is ever shown to visitors, strip it there for lists with `hideValue`, like binders.
- **Adding from elsewhere**: add-to-wants actions outside the wants page (binder tile hearts, search and browse "To Wants", deck tiles / missing-cards comparison / upgrade page, printing page, card display) land on ONE remembered "adding to" list — Main by default — not a chooser per button. `useWantsAddTarget()` (`hooks/`) gives `targetListId` for the add call and `addedMessage` / `targetName` for the confirmation; `components/wants/WantsAddTargetPicker` ("Adding to: X ▾") changes it and renders NOTHING for someone with a single list, so it can sit next to any add button. The rules live in `web-components/src/utils/wants-add-target.ts` because the article buylist block (a web component) shares them; app code imports them through `lib/wants/add-target.ts` and, for non-React code (Volzar quick actions), `lib/wants/add-target-client.ts` (`currentWantsAddTarget()`). A deleted target falls back to Main. A new add surface: call the hook, pass `targetListId`, name the list in the toast, and place the picker nearby. Also wired: Volzar's new-card adds, the Fabrary CSV import (picker in the dialog) and the buylist block — after editing `web-components/src`, rebuild and copy the bundle (root CLAUDE.md). Volzar's edits to a wants table it is showing (±1 copy, printing swap) name no list: they act on the card's only copy, or Main's.
- **Moving cards between lists**: the selection panel / sheet on `OwnerWantsView` has "Move to list" (`MoveToListControl` in `AcquireSelectedCardsSheet.tsx`) for someone with more than one list. It moves the whole card (all copies — the per-card stepper is only for marking as acquired) via `POST /api/wants/lists/[listId]/move`; a card already on the target merges.
- **A wants list from a deck**: collector mode on the deck page has "Wants list from missing" (`components/deck/editor/DeckMissingToWantsButton`): one click creates a list named after the deck with every missing copy (`missingWantsFromSections` — tokens and the bench are left out). If a list with that name already exists it is pointed at and nothing is added (`planDeckWantsList`).
- **MCP**: `list_wants_lists`, `create_wants_list`; `add_to_wants` / `remove_from_wants` / `get_wants` take optional `listName` / `listId` (`app/api/mcp/tool/wantsLists.ts`, matching in `lib/wants/match-list.ts` — exact name only, an unknown name is refused with the user's list names). No list named = no lookup and the same calls as before.
- **Discord bot**: "add to wants" asks which list (a select menu) only when the user has several; one list adds straight away. `/wants` and the who-wants views read the lists open to Discord, added up.
- **Buy lists (migration 0143): a list has a KIND, `wants` or `buylist`**, chosen in the new-list dialog and never changed afterwards (Main is always `wants`). A buy list is public by default and opened at its own address, but for other people it is kept out of everything "wants": who-wants, trade matching, the Discord wants views, the combined `/wants/<user>` page and the profile count. The rule is in `canAccessWantsList` / `inCombinedWants` (`lib/wants/list-visibility.ts`) with SQL twins `wantsListOpenToSql` / `wantsListInCombinedSql` — a read ACROSS a user's lists (rollup, counts) uses the "combined" twin; a read of one named list uses the plain one. Its settings dialog shows no per-use switches (the stored flags are ignored for a buy list).
- **Offers: a buy-list card can carry the price the owner pays** — fixed dollars (`wants_items.max_price`) or a percent of TCG low (`price_percent`), never both (check constraint). Maths and validation: `lib/wants/offer-price.ts` (`normalizeOffer`, `computeOfferPrice`, `describeOffer`); a percent is worked out from `tcg_low` at read time, so it follows the market. API: `PATCH /api/wants/[id]` `{ offer: { mode: 'fixed' | 'percent', value } | null, wantsListId }` (omitted = untouched; refused with 400 on a wants list); card payloads carry `offer` + `offerPrice`. UI: `components/wants/OfferControl.tsx` (owner popover on `WantsCard`, `OfferLine` on `SharedWantsCard`, and the shared `OfferFields`). A price starts at **85% of TCG Low** (`DEFAULT_OFFER_PERCENT`, owner call) wherever it is first set. The add-card dialog on a buy-list page asks for it while adding (`CardSearchDialog` `renderExtraFields`; `POST /api/wants/add` takes `offer`, per request or per batch item); adds from other surfaces (binder hearts, search, decks) carry no price. MCP `add_to_wants` to a buy list prices NEW cards at 85% (`offerIfNew` — never replaces the price of a card already on the list) unless the call gives `price` / `percentOfTcgLow` (whole call or per printing); `get_wants` reports each card's price.
- **The Discord "updated their wants list" post only covers lists open to Discord**: `POST /api/wants/add` announces a card only when its list passes `canAccessWantsList(list, 'discord')` — never a private list, one with Discord switched off, or a buy list (`announceable` in the route). Local dev posts to the REAL channel when `DISCORD_WEBHOOK_WANTS_UPDATES` is set in `.env.local` — e2e runs that add wants spam it. Moving a card to a wants list drops its offer; a printing swap keeps it. The combined rollup has no offer (it lives on one list's row). Offers are dollars only — no € path yet.
- **Navbar**: a **Wants** dropdown (desktop) / group (mobile menu) lists the user's lists; `OwnerWantsView` dispatches `wantsListsUpdated` after create / rename / delete so it stays current, and opens its create dialog when the nav's "New list" asks (`lib/wants/new-list-request.ts`: a sessionStorage flag for a page not mounted yet, a window event for one that is). Which lists it shows is `navWantsLists` (`lib/wants/nav-lists.ts`): every list (capped at 8) until one is pinned, then Main plus the pinned ones — pin / unpin from a list's "…" menu.

## Card model (UI shape)

Cards in state look like:

```ts
{
  id: string,                    // printingId — also used as React key + API target
  cardId: string,                // card_unique_id
  name: string,
  quantity: number,
  priority: 'high' | 'medium' | 'low',
  printingDetails: { /* full printing row from search_printings */ }
}
```

`printingDetails.tcg_low` is the canonical price source; the estimated-value calc falls back through `tcg_market → tcg_mid → tcg_high → 0`.

## Shared components

Both pages compose:

- `components/wants/WantsHeader` — title, stats, action buttons (owner only)
- `components/wants/WantsFilterSidebar` — desktop left rail (priority/rarity/foiling/set chips)
- `components/wants/WantsCard` — owner card (editable: qty, priority, printing swap, remove)
- `components/wants/SharedWantsCard` — shared card (selectable up to owner's available qty)
- `components/wants/AcquireSelectedCardsSheet` — owner page bottom drawer: selected cards + binder picker + acquire (see below)
- `components/wants/MarkAcquiredDialog` — shared-page dialog variant of the same flow
- `lib/fab-constants` — `SET_MAP`, `FOILING_MAP`, `RARITY_MAP` for chip labels and exports

The mobile filter UI is **inlined** in each page (not extracted into the sidebar component). It duplicates the desktop sidebar's chip logic — keep the two in sync when adding a filter axis.

## Owner vs Shared: what's different

| Concern | `/wants` (owner) | `/wants/[userId]` (shared) |
|---------|------------------|----------------------------|
| Default sort | `default` | `price-high` |
| Card actions | qty / priority / printing swap / remove; image tap = acquire-select | click-to-select with max = owner's qty |
| Right rail | none | "Selected Cards" cart with copy-as-text; owners also get "Mark as Acquired" |
| Add to list | `CardSearchDialog` | not available |
| Stats header | yes (`WantsHeader`) | inline page header with profile link |
| Export | `Nx Name (SET, Rarity, Foiling)` to clipboard | `Copy List` of selected cart contents |

## Mark as Acquired

Available on both pages, deliberately mirroring the binder page's selection UX:

- **Owner page (`/wants`)**: tapping the card IMAGE toggles the card in/out of the acquire
  selection (blue ring + centered "N Selected" overlay, binder-card style; selected qty
  starts at 1). The selection surface splits by viewport (`useIsMobile`, binder-page
  pattern — a modal sheet on desktop forced a close+click per extra card): DESKTOP renders
  `AcquireSelectedCardsPanel`, a docked non-modal right rail (content shifts left via
  `md:max-w-[calc(100%-18rem)]`); MOBILE auto-opens `AcquireSelectedCardsSheet` (bottom
  drawer) with a round floating count button (bottom-right, z-[60]) to reopen it. Both
  share `AcquireControls` (binder dropdown + acquire request) in the same file: per-card
  qty steppers "(of wanted)", X to remove, green "Mark as Acquired", Clear All.
  `WantsCard`'s selection props (`onAcquireToggle`, `isSelected`, `selectedQty`) are
  optional — omitted, the image is inert as before.
- **Shared page (`/wants/[userId]`) when `isOwnWantsList`**: the selection cart gains a
  "Mark as Acquired" button opening `MarkAcquiredDialog` (modeled on
  `components/binder/TransferCardsDialog`).

Both call the same backend: `wantsClient.acquireWantsItems` → `POST /api/wants/acquire` →
`wantsService.acquireWantsToBinder`, which runs in ONE transaction per request: each card is
added to the binder (merged into an existing NM/EN row for the same printing when present,
otherwise inserted with NM/EN defaults + `acquisitionDate`) and the wants row is reduced or
removed. Quantities are clamped server-side to the wanted quantity. On success the page's
`handleAcquireComplete` drops fully-acquired cards from local state, reduces partials, and
clears the acquired cards from the cart — no refetch.

## Filter / sort model

Same on both pages:

- `activeFilters: { priority, rarity, foiling, set }` — chip click toggles; second click clears
- Plus `searchQuery` (matches `name`; shared page also matches `notes`)
- `activeFilterCount` counts non-null filter axes plus a non-empty search
- Sort options: `default`, `priority`, `price-high`, `price-low`, `name`
- Grid columns adapt to `filterSidebarVisible` — wider grid when the sidebar is hidden

## Known gotchas

- **Printing swap persistence lives in the child, not the parent.** `page.tsx#handlePrintingSwap` only rewrites local state. Persistence happens inside `WantsCard.tsx`'s `PrintingSwapDialog.onSwap`, which does `wantsClient.removeWantsItem(old, skipConfirm=true)` then `wantsClient.addWantsItem(new, qty, priority)`. `onSwapComplete` then fires the parent handler for instant UI feedback. If you ever refactor the parent handler to be the single source of truth, remember to move both API calls up — don't just delete it.
- **`handleEdit` is a stub** — logs to console. Wire to a real edit dialog or remove the prop from `WantsCard`.
- **Shared page used to shadow `getSetName`** — the imported version from `@/lib/card-metadata` is `async` and routes through the deprecated `metadataService`; the local sync version uses `SET_MAP` from `@/lib/fab-constants` (the project-policy path per root CLAUDE.md). The dead import was removed; keep using the local sync helper.
- **Stale "FIX #1" comment** in `[userId]/page.tsx` references a collapsible header that no longer exists. Safe to delete.
- **`WantsFilterSidebar` renders `<img src="">` for sets with no logo** (`getSetImageOrFallback` returns `''` for most promo/product sets) — a console error and a broken-image tile on both views. Render text-only tiles instead, as `/opt`'s `SetGridButton` does.
- **Mobile filter markup is duplicated** in both pages and not factored into `WantsFilterSidebar`. When you add a filter axis (e.g. set edition), you must edit three places: the sidebar, owner mobile, shared mobile.
- **Optimistic updates without rollback** for `handleQuantityChange` / `handlePriorityChange` (owner) — UI shows the new value before the API confirms, but on failure only an error is logged. `handleRemove` does roll back. Decide consciously per action.
- **`wantsListId` on share** — `handleShare` uses `wantsListData.userId || wantsListData._id`. Prefer `userId` since the route is `/wants/[userId]`; the `_id` fallback dates from MongoDB and should not match the public route shape.
- **Empty list vs no matches** — a list with no cards shows "This list is empty" with an "Add a card" button; "No cards found / Clear filters" is only for filters that match nothing.

## Adding a new field to wants items

1. Migration in `lib/postgres/migrations/` (hand-written SQL — never `drizzle-kit generate`; see root CLAUDE.md).
2. Update `PostgresWantsService` read/write methods + `WantsItemDTO`.
3. Add to `lib/client/wants-client.ts` (`updateWantsItem` body + types).
4. Surface in `WantsCard` (owner) and optionally `SharedWantsCard`.
5. If filterable, add an axis in `WantsFilterSidebar` **and** the mobile filter blocks in both pages.
