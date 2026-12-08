# Changelog & Unread Indicator Architecture

> **Feature Slice:** `apps/web/features/changelog/` + `apps/web/app/changelog/`  
> **Source of Truth:** Root `CHANGELOG.md`

---

## 1. Overview

HoldMeToIt publishes product and internal engineering updates from the root [`CHANGELOG.md`](../../CHANGELOG.md) file at `/changelog`, with an automatic client-side unread indicator on the global **Changelog** header link.

---

## 2. Markdown Format & Audience Filtering

- Date sections use `## YYYY-MM-DD` headings (sorted newest-first by `selectVisibleGroups`).
- Entries use `### Title [user]` for public updates or `### Title` / `### Title [internal]` for admin/dev-only entries.
- Non-admins (guests, participants, and admins in Participant Preview mode) see `[user]` entries only.
- Admins outside Participant Preview see both audiences with interactive filter pills (`All Updates`, `User Facing`, `Admin & Dev`).

---

## 3. Revision & `localStorage` Unread Architecture

### 3.1 Pure Domain Revisions (`domain/changelog.ts`)

- `computeChangelogRevision(groups, isAdmin)` computes `<latestDate>:<visibleEntryCount>:<fnv1aHex>` over visible entries using a pure-TypeScript FNV-1a 32-bit digest (Law L7: zero Node/browser/ORM imports).
- `getChangelogRevisions(groups)` produces separate revisions for `"user"` and `"all"` scopes so internal-only entries do not trigger unread dots for non-admin users.
- `RootLayout` (`apps/web/app/layout.tsx`) passes `{ user, all: isActualAdmin ? revisions.all : null }` to `AppHeader` so non-admin RSC payloads never include the internal revision hash.

### 3.2 Client Storage & Reactivity (`data/changelog-storage.ts`, `presentation/use-changelog-unread.ts`)

- Persists `{ user: string | null, all: string | null }` under `localStorage` key `holdmetoit:changelog_seen_revisions` with an in-memory fallback for restricted browsers.
- `useChangelogUnread` uses `useSyncExternalStore` with a `false` server snapshot (no SSR hydration mismatch or flash), subscribing to both `holdmetoit:changelog-seen-updated` (same-tab) and `window` `"storage"` (cross-tab) events.
- Mounting `ChangelogView` on `/changelog` marks the viewer's active revision(s) as seen (`{ user }` for participants; `{ user, all }` for admins so toggling Participant Preview does not create a false unread state).

---

## 4. Serverless Bundle Tracing

Because `RootLayout` reads `CHANGELOG.md` across all routes, `apps/web/next.config.mjs` sets:

```js
outputFileTracingIncludes: {
   "/**": ["../../CHANGELOG.md"],
}
```

`changelog.repository.ts` caches the parsed snapshot in memory keyed by `(filePath, mtimeMs)` to avoid redundant filesystem reads and markdown parsing on repeated requests.
