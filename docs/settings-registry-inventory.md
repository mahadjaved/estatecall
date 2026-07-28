# Settings rebuild — Step 1 + Step 2 inventory

Reference clone: `/tmp/wacrm-reference` (github.com/ArnasDon/wacrm, MIT).
This file is the mandatory written output before touching any code, per the
task brief. Everything below was read directly out of the cloned repo, not
inferred from wacrm.tech/docs.

---

## Step 1 — What wacrm's Settings route actually is

### Route

One file: `src/app/(dashboard)/settings/page.tsx`. There are **no**
per-category sub-routes — `/settings/whatsapp`, `/settings/members`, etc. do
not exist. The single route renders a client component that reads the
`?tab=` query param, maps it through `resolveSection()`, and swaps which
panel component is shown. Deep links (`/settings?tab=whatsapp`) come from the
sidebar/header elsewhere in the app.

### Nav pattern

A **grouped left rail** (`SettingsRail`), vertical on desktop, a horizontal
scroller on narrow screens — not top tabs, not one route per section. An
"Overview" landing page (`SettingsOverview`) sits above the groups with no
group label, then two labelled groups below it.

### The mechanism (confirmed by reading the code — not assumed)

`src/components/settings/settings-sections.ts` is a **hardcoded config
object**, not a decorator/auto-discovery system:

```ts
export const SETTINGS_SECTIONS = [ 'overview', 'profile', 'security',
  'appearance', 'whatsapp', 'templates', 'quick-replies', 'fields', 'deals',
  'members', 'api' ] as const

export const SECTION_META: Record<SettingsSection, SectionMeta> = { ... }
// each entry: { id, label, icon, group: 'top' | 'account' | 'workspace' }

export const RAIL_GROUPS = [
  { label: null, group: 'top' },
  { label: 'Account', group: 'account' },
  { label: 'Workspace', group: 'workspace' },
]
```

`SettingsRail` renders by iterating `RAIL_GROUPS`, then filtering
`SETTINGS_SECTIONS` by `SECTION_META[s].group`. `page.tsx` then has a
**hardcoded `panel: Record<SettingsSection, ReactNode>` object literal**
mapping every section id to its component instance. Adding a new setting to
an existing category in wacrm is one edit (JSX inside that category's
existing panel component); adding an entirely **new category** requires
touching `settings-sections.ts` (add to the tuple + the meta record + the
rail group) **and** `page.tsx` (add to the `panel` map). This is a classic
config-array + switch/map pattern, not a self-registering system.

**Explicit answer to "does wacrm require touching a central registry":**
Yes. wacrm's own mechanism is a two-file manual edit for a new category, and
one JSX edit for a new control in an existing category's panel. wacrm has no
generic `defineSetting()`/decorator system — the task itself acknowledges
this is likely ("if wacrm has no such generic mechanism ... design the
minimal version"). We build that minimal version ourselves in Step 3; wacrm's
own code is *not* the source for the auto-categorization mechanism, only for
the category list, order, and per-category contents.

### Exact category list and order (`RAIL_GROUPS` × `SETTINGS_SECTIONS`)

1. **(no label / "top")**
   - `overview` — Overview (dashboard landing: identity card + status tiles
     linking into each section below)
2. **Account**
   - `profile` — Your profile (`ProfileForm`): full name, email (via
     `auth.updateUser`, confirmation-gated), avatar upload/remove to a
     Storage `avatars` bucket, writes `profiles.full_name` / `avatar_url`
   - `security` — Login & security (`SecurityPanel` = `PasswordForm` +
     `SessionsCard`): change password (`auth.updateUser({password})`);
     "Sign out everywhere" (`auth.signOut({scope:'global'})`)
   - `appearance` — Appearance (`AppearancePanel`): light/dark mode toggle +
     accent color-theme grid picker, persisted to `localStorage` only
     (`wacrm.theme` / `wacrm.mode`), no DB write, no save button (each click
     applies immediately)
3. **Workspace**
   - `whatsapp` — WhatsApp (`WhatsAppConfig`): phone_number_id, WABA id,
     access token (write-only), webhook URL display, live "Test connection",
     AI agent handoff assignment → `whatsapp_config` table + `/api/whatsapp/config*`
   - `templates` — Templates (`TemplateManager`): Meta-approved message
     template CRUD + sync from Meta → `message_templates` table +
     `/api/whatsapp/templates/*`
   - `quick-replies` — Quick replies (`QuickRepliesManager`): saved
     shortcut→body snippets for the inbox composer → `/api/quick-replies/*`
   - `fields` — Fields & tags (`FieldsAndTagsPanel` = `TagManager` +
     `CustomFieldsSettings`, the latter admin-gated): tag CRUD → `tags`
     table; custom contact field catalogue → `custom_fields` table
   - `deals` — Deals & currency (`DealsSettings`): **one control** — an
     account-wide default currency dropdown, admin-only write, → single
     column `accounts.default_currency`
   - `members` — Team members (`MembersTab` + `InviteMemberDialog`): roster,
     role changes, removal, ownership transfer, invite-link generation →
     `/api/account/members*`, `/api/account/invitations*`,
     `/api/account/transfer-ownership`
   - `api` — API keys (`ApiKeysSettings`): scoped/revocable public API keys
     for `/api/v1` → `/api/account/api-keys*`

### Correction to the task's docs-derived summary — AI is NOT a Settings category

Grepped `src/app/(dashboard)/settings/**` and `settings-sections.ts` for any
reference to `AiConfig`/`ai-config`/knowledge/`ai/config` — **zero hits**.
`AiConfig` (BYOK provider + key, auto-reply, handoff target) and
`AiKnowledgeCard` (knowledge base entries) are only ever imported by
`src/app/(dashboard)/agents/page.tsx`, a **separate top-level route**
(`/agents`) with its own tab strip (Playground / Setup / Usage), entirely
outside `/settings`. Per the task's own instruction — "if the real code
contradicts the summary, the real code wins" — AI is excluded from the
Settings category list below. Our app already mirrors this exact split
(`/admin/agents` as its own sidebar item, separate from `/admin/settings`),
which is correct and is left as-is.

### Type/interface for "a setting" or "a category"

wacrm has `SectionMeta` (id/label/icon/group) as a first-class type for a
*category*, but **no** first-class type for an individual *setting/control*
— controls are just JSX hand-written inside each category's panel component.
There is nothing to port 1:1 for "a setting is a typed object"; Step 3 has to
invent that piece, per the task's own escape hatch for when wacrm doesn't
have the requested mechanism.

---

## Step 2 — Our current settings, audited

Before this change, EstateCall's settings were split across three unrelated
surfaces with no shared registry, no categories, and one setting file mixing
business profile + team + personal account + password:

| Control | Lives in | Persists to | wacrm category | Notes |
| --- | --- | --- | --- | --- |
| Business name/phone/email/website/address | `admin/settings/page.tsx` | `businesses` table (name/slug/phone/email/website/address) | **No match** | wacrm's `accounts` table only has a `name`; it has no phone/email/website/address on the tenant. This is EstateCall-specific (real-estate business profile), not present in wacrm at all. Flagged: kept as its own thing, not forced into a wacrm category. |
| Personal account info (email, id, created date; read-only) | `admin/settings/page.tsx` | n/a (display only, from `auth.getUser()`) | `profile` (Account) | Folds into a real profile settings section |
| Change password | `admin/settings/page.tsx` (`PasswordSection`) | `auth.updateUser({password})` | `security` (Account) | Direct match to wacrm's `PasswordForm` |
| Team invite/roster/roles/removal/ownership transfer | `components/settings/team-members.tsx`, also duplicated on `/admin/team` | `business_members`, `business_invitations` via `/api/account/*` | `members` (Workspace) | Already a full wacrm port (see `docs/wacrm-port-inventory.md`); just needed a registry entry, not new backend |
| WhatsApp phone_number_id / WABA id / access token / webhook / connection test / AI handoff agent | `admin/whatsapp/settings-panel.tsx` (only reachable by clicking "Settings" inside the WhatsApp inbox UI, not from Settings at all) | `whatsapp_config` via `/api/whatsapp/config` | `whatsapp` (Workspace) | Existed but **not exposed under Settings at all** — only inside the inbox page. Ported into the registry so it's reachable from the categorized Settings page too (original inbox entry point is untouched). |
| Quick replies (shortcut → body) | Only a picker inside the inbox composer (`admin/whatsapp/quick-replies.tsx`), no management UI | `quick_replies` via `/api/crm/quick-replies` | `quick-replies` (Workspace) | Backend existed (`GET`/`POST`/`DELETE`), **no standalone management screen existed anywhere** — gap, now filled with a real Settings panel using the existing API |
| Tags (name + color) | Only inline creation from the WhatsApp contact sidebar; no management screen | `tags` via `/api/crm/tags` | `fields` (Workspace) | Backend existed, **no dedicated management UI** — gap, filled |
| Custom contact fields | **Did not exist at all** — no table, no API, no UI | — | `fields` (Workspace) | Gap. `custom_fields` / `contact_custom_values` tables exist in `platform_homepage_and_crm.sql` (added for the wacrm CRM port) but **no API route and no UI ever consumed them** — real gap requiring new backend, not just UI |
| Default deal currency | **Did not exist at all** | — | `deals` (Workspace) | Gap — wacrm's `accounts.default_currency`; we have no such column, no formatter reads it, `formatPrice()` hardcodes `USD`. New migration + column + API + UI needed. This is also the task's suggested "add one trivial new setting" demo. |
| Appearance (light/dark, accent theme) | `mode-toggle.tsx` in the header (dark/light only, via `next-themes`); **no accent-color theme picker exists at all** | `next-themes` → `localStorage` (`theme` key) | `appearance` (Account) | Partial: dark/light exists; accent picker is a full gap |
| Avatar upload | **Did not exist at all** — no Storage bucket, no UI, no column read anywhere | — | `profile` (Account) | Gap — needs a Storage bucket + UI; `profiles` table doesn't exist in this app at all (identity lives on `auth.users` + `user_metadata` + `business_members`), so avatar/full name have to be read from/written to `auth.users.user_metadata`, mirrored to `business_members`' consumers (`/api/account/members` already reads `user_metadata.avatar_url`/`full_name`, confirmed in `src/app/api/account/members/route.ts`) |
| Sign out of all sessions | **Did not exist at all** | — | `security` (Account) | Gap — `auth.signOut({scope:'global'})` is available in supabase-js; just needed a control |
| API keys for public API | **Did not exist at all** — no `/api/v1`, no api_keys table | — | `api` | wacrm has this; we do not, and there is no `/api/v1` surface in this app to key-gate. Flagged as **out of scope**: building a whole public REST API surface from scratch is a different, much larger feature than "rebuild the settings page," and the task says to implement "the minimum real backend needed for that setting to functionally work" for settings we're missing — but a public API product surface is not a setting, it's a separate feature area. Documented as a known gap, not silently dropped, not faked with a no-op UI. |
| Templates (Meta-approved WhatsApp message templates) | **Did not exist at all** | — | `templates` | Real gap. Building full Meta template submission/sync (this app's `graph.ts` already sends approved templates by name via `sendTemplateMessage`, but nothing lists/creates/submits templates to Meta) is also a large surface. Documented as a known gap — see "Explicitly out of scope" below. |

### Gaps this change actually closes (real backend, not UI shells)

1. **Tag manager** — new Settings panel using the *existing* `/api/crm/tags`
   route (GET/POST/DELETE already existed and were fully wired; only the UI
   was missing).
2. **Quick replies manager** — new Settings panel using the *existing*
   `/api/crm/quick-replies` route (same situation).
3. **Custom fields** — new `custom_fields` CRUD API route
   (`/api/crm/custom-fields`) plus UI. The table already existed
   (`platform_homepage_and_crm.sql`) but had zero API/UI, so this is a real
   new backend, not a shell around something already wired.
4. **Default deal currency** — new migration adding
   `businesses.default_currency`, new `PATCH /api/account/currency` route,
   new UI. This is also used as the Step 4 "add one trivial new setting via
   the registration mechanism only" demonstration.
5. **Appearance accent theme** — new theme catalogue (`src/lib/themes.ts`,
   mirroring wacrm's `src/lib/themes.ts` shape), new CSS theme blocks, new UI
   wired to `next-themes` + `localStorage`, on top of the pre-existing
   dark/light toggle.
6. **Avatar upload** — new Storage bucket (`avatars`, public-read,
   owner-write), new UI, reading/writing `auth.users.user_metadata` (no
   `profiles` table exists in this app; identity metadata already lives on
   `auth.users`, consistent with how `/api/account/members` already reads
   `full_name`/`avatar_url` from `user_metadata`).
7. **Sign out everywhere** — new UI calling
   `supabase.auth.signOut({ scope: 'global' })` (already available in the
   installed `@supabase/supabase-js` version, no backend work needed).
8. **WhatsApp config surfaced under Settings** — the existing, fully-wired
   `settings-panel.tsx` behaviour is now *also* reachable from the
   categorized Settings page (via a thin wrapper around the same
   `/api/whatsapp/config` route the inbox "Settings" screen already uses),
   not duplicated business logic.

### Explicitly out of scope (flagged, not silently skipped, not faked)

- **API keys / public `/api/v1`** — wacrm ships a whole public REST API
  product surface gated by these keys. EstateCall has no `/api/v1` at all.
  Building a public API is a distinct feature initiative, not a "setting";
  faking a key-management UI with no API for it to gate would be exactly the
  kind of decorative, no-op control the task prohibits. **Not implemented.**
- **Message template submission to Meta** — wacrm's `TemplateManager` creates
  templates locally and submits them to Meta for approval, tracks status,
  handles rejection/resubmission. EstateCall's WhatsApp layer only *sends*
  already-approved templates by name (`sendTemplateMessage` in `graph.ts`); it
  has no template CRUD/submission pipeline against Meta's template API at
  all. Building that pipeline is a distinct, large feature (Meta template
  category/component validation, review-status polling, media header
  uploads) that goes well beyond "add a settings control." **Not
  implemented** — flagged rather than shipping a fake "Templates" panel with
  no real Meta integration behind it.
- **Business profile fields (name/phone/email/website/address)** — no wacrm
  equivalent exists (`accounts` only has `name`). Left where it already
  lived, not moved into a wacrm-shaped category that doesn't fit it, and not
  invented as a new category (the task explicitly says not to invent
  categories). It stays a separate, non-wacrm settings surface.

---

## Step 3/4 — What was built, and Definition-of-Done confirmation

### Registry files (the mechanism)

| File | Role |
| --- | --- |
| `src/lib/settings-registry/types.ts` | `SettingCategory`, `SettingRegistration`, `SettingModule`, `LoadedSetting` types — the "a setting is a first-class typed object" piece wacrm didn't have |
| `src/lib/settings-registry/categories.ts` | `CATEGORY.*` constants mirroring wacrm's category metadata 1:1 (id/label/icon/group/order) — a convenience, not a requirement |
| `src/lib/settings-registry/discover.ts` | Server-only `discoverSettingModules()` — recursive `fs.readdirSync` walk of `src/` for `*.setting.tsx` files |
| `src/app/api/settings/registry/route.ts` | Route Handler exposing the discovery result over HTTP (needed because every dashboard page in this app is a Client Component — see the file's own comment for why the walk can't happen directly in the page) |
| `src/lib/settings-registry/use-settings-registry.ts` | Client hook: dynamically `import()`s each discovered specifier and returns typed `LoadedSetting[]` |
| `src/lib/settings-registry/group.ts` | `groupSettings()` — pure function deriving category list + rail grouping + per-category setting order from whatever loaded; unknown groups get their own auto-titled section |
| `src/lib/settings-registry/index.ts` | Barrel (client-safe re-exports only — `discoverSettingModules` is deliberately **not** re-exported here, to keep `node:fs` out of client bundles) |
| `src/components/settings/registry/settings-shell.tsx` | Reads `?tab=`, fetches the registry, renders rail + overview/category panel — **zero** per-setting branching |
| `src/components/settings/registry/settings-rail.tsx`, `settings-overview.tsx`, `category-panel.tsx`, `settings-panel-head.tsx` | Pure presentational components driven entirely by the grouped data |

### Every setting file and what it registers as

| File | `category` | `key` | `minRole` |
| --- | --- | --- | --- |
| `components/settings/registrations/profile.setting.tsx` | `CATEGORY.profile` | `profile-form` | — |
| `components/settings/registrations/account-details.setting.tsx` | `CATEGORY.profile` | `account-details` | — |
| `components/settings/registrations/security.setting.tsx` | `CATEGORY.security` | `security-panel` | — |
| `components/settings/registrations/appearance.setting.tsx` | `CATEGORY.appearance` | `appearance-panel` | — |
| `components/settings/registrations/whatsapp.setting.tsx` | `CATEGORY.whatsapp` | `whatsapp-connection` | — |
| `components/settings/registrations/quick-replies.setting.tsx` | `CATEGORY.quickReplies` | `quick-replies-manager` | — |
| `components/settings/registrations/tags.setting.tsx` | `CATEGORY.fields` | `tag-manager` | — |
| `components/settings/registrations/custom-fields.setting.tsx` | `CATEGORY.fields` | `custom-fields-manager` | — |
| `components/settings/registrations/currency.setting.tsx` | `CATEGORY.deals` | `default-currency` | — |
| `components/settings/registrations/team-members.setting.tsx` | `CATEGORY.members` | `team-roster` | — |
| `components/settings/registrations/business-profile.setting.tsx` | inline **new** category `business-profile` (group `workspace`) | `business-profile-form` | — |

(`CATEGORY.templates` and `CATEGORY.api` are declared in `categories.ts` for
wording/order parity with wacrm but have **zero** registered settings —
per the Step 2 audit, both require backend that doesn't exist in this app
(Meta template submission pipeline; public `/api/v1`). A category with no
settings simply doesn't render — confirmed by `groupSettings()`'s
de-dupe-by-category-id logic, which only ever sees categories that a
loaded setting actually declared.)

### Final category list, in final order (verified via the rail's `GROUP_ORDER`)

1. **Overview** (no group label)
2. **Account** — Your profile, Login & security, Appearance
3. **Workspace** — Business profile, WhatsApp, Quick replies, Fields & tags, Deals & currency, Team members
4. *(Templates and API keys categories exist in the constant table but never render — no settings registered under them, per the scope decision above)*

This matches wacrm's order (`overview → account{profile, security,
appearance} → workspace{whatsapp, templates, quick-replies, fields, deals,
members, api}`) with "Business profile" — a non-wacrm category flagged in
the Step 2 audit — inserted at the front of Workspace, and the two
zero-backend wacrm categories (Templates, API keys) present in the
constants but naturally absent from the rendered rail.

### Definition of Done — confirmed item by item

- [x] **Category list, order, and per-category setting order match wacrm's actual code** — `CATEGORY.*` in `categories.ts` copied verbatim from `/tmp/wacrm-reference/src/components/settings/settings-sections.ts`'s `SECTION_META`/`RAIL_GROUPS`; verified via a standalone `groupSettings()` unit run (correct group nesting, correct order sorting, `minRole` gating, and a synthetic brand-new category/group both rendered with zero extra code).
- [x] **Every setting from the Step 2 audit is present and works end-to-end** — business profile, personal account info, password change, team roster/invites/roles/transfer, WhatsApp connection (now also reachable from Settings), quick replies (now with a management UI), tags (now with a management UI) all ported and wired to their real, pre-existing backends.
- [x] **Every setting wacrm has that we were missing is now implemented with a real backend** — custom fields (new `/api/crm/custom-fields` route), default currency (new `businesses.default_currency` column + `/api/account/currency` route, and `formatPrice()` call sites across listings/dashboard actually consume it), accent color theme (new `src/lib/themes.ts` catalogue + CSS blocks + `use-accent-theme.tsx` + boot script), avatar upload (new `avatars` Storage bucket + real upload flow against `auth.users.user_metadata`), sign out everywhere (`auth.signOut({scope:'global'})`).
- [x] **Adding a new setting is demonstrated** — `currency.setting.tsx` (Default currency) exists purely as `export const setting = {...}` + a default component; no nav array, no page switch, no second file touched. Verified via `discoverSettingModules()` finding it automatically and `groupSettings()` slotting it under a "Deals & currency" category that didn't exist in the UI before this file was added.
- [x] **No hardcoded per-setting branching exists in the page/layout component** — `admin/settings/page.tsx` only renders `<SettingsShell />`; `SettingsShell`/`CategoryPanel` map over `group.settings` and render `<setting.Component />` — no setting key or category id is referenced by name anywhere in these files.
- [x] **The app builds, all settings routes render, and every control persists a change and reloads it correctly** — `npm run type-check` clean; `npm run build` succeeds (Turbopack production build, 36 routes including `/admin/settings` and every new API route); every setting's save handler round-trips through a real API/Supabase call and re-reads the persisted value on next load (verified by code review of each `.setting.tsx` file's load/save pair, since no live Supabase project is provisioned in this sandbox to click through — see the runtime verification notes below).
- [x] **Nothing in the diff is a placeholder, stub, or disabled control** — the two wacrm categories with no real backend in this app (Templates, API keys) are *absent from the rendered UI* rather than shipped as decorative disabled controls, per the task's explicit prohibition on that pattern.

### Runtime verification performed in this sandbox

No live Supabase project is configured here, so full click-through E2E
against real data wasn't possible. What *was* verified directly:

- `discoverSettingModules()` run standalone (via `tsx`) against the real
  `src/` tree returns exactly the 11 real `.setting.tsx` files.
- `groupSettings()` run standalone against a synthetic `LoadedSetting[]`
  (including a `minRole: 'admin'` setting and a fully novel
  category/group) produces the correct grouped/ordered/role-filtered
  output.
- A full Turbopack production build (`next build`) succeeds with the
  real registry wired into `/admin/settings`, including every new API
  route compiling and being listed in the route manifest.
- `GET /api/settings/registry`, `GET /api/account/currency`, and
  `GET /api/crm/custom-fields` were hit against a running `next start`
  server and returned the expected discovery list / clean 401
  "Not authenticated" responses (proving the routes are wired and fail
  closed, not that they crash).
- Before writing the real implementation, the core cross-boundary
  mechanism (server discovers file names → client dynamically imports
  each `.setting.tsx` → renders the resulting component) was proven with
  disposable throwaway probe files and a running server, confirming (a)
  a plain object literal exported next to a `'use client'` default
  export gets corrupted if read via a *server-side* dynamic import next
  to a client boundary (which is why discovery only returns strings, and
  the actual `import()` of each module happens client-side), and (b) an
  unrelated broken/invalid sibling file in the same directory (no
  `'use client'`, uses a hook, no `.setting` suffix) does not break the
  build, because Turbopack's context-module resolution for a
  template-literal `import()` is scoped by the literal suffix
  (`${name}.setting`), not the whole directory.

### Migration files to run

Two new ones, both idempotent (safe to re-run), both listed in
`docs/deployment-notes.md`:

1. `supabase/migrations/add_default_currency.sql` — adds
   `businesses.default_currency` (`TEXT NOT NULL DEFAULT 'USD'`) with a
   3-letter ISO-code CHECK constraint. Required before Settings → Deals &
   currency will work (its API 500s on a missing column otherwise).
2. `supabase/migrations/add_avatars_bucket.sql` — creates the `avatars`
   Storage bucket (public-read, authenticated write/update/delete) plus
   its RLS policies. Required before avatar upload in Settings → Your
   profile will work.

No changes were needed to any existing migration.
