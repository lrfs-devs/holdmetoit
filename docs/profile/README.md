# Global Scholar Profile (`/@[username]`)

> **Module:** `apps/web/features/participant-stats/`  
> **Routes:** `/@[userHandle]`, `/profile`, `/profile/[userId]`  
> **Related Issues:** `#340`

---

## 1. Executive Summary & Scope

The Scholar Profile provides a unified career overview, challenge-by-challenge history inspector, and personal preferences cockpit for HoldMeToIt members:

- **Overview Tab (Default):** For authorized viewers (see §5), displays lifetime career statistics, a GitHub-style 53-week daily **Study Activity** heatmap with hover/focus/tap day inspection, and the scholar's latest challenge participation card.
- **Challenge History Tab:** Lets authorized viewers (self, accepted friends, admins/hosts) browse per-challenge `ChallengeSnapshot` performance views without stray leaderboard back-links (`View Full Challenge Cockpit` lives inside the snapshot header).
- **Settings Tab (Owner Only):** Exposes YPT integration, audio feedback, and Wrapped mascot preferences.

---

## 2. Domain & State Decisions (Law L7)

- **Default Tab Routing:**
   - Visiting `/@username` with no `tab` or `challengeId` query parameter always opens **Overview**, even while `initialChallengeSnapshot` is preloaded for instant Challenge History switching.
   - Explicit `?challengeId=<id>` (e.g., links from a challenge leaderboard/roster) or `?tab=history` opens **Challenge History**.
   - Switching tabs in `GlobalProfileView` updates URL query parameters via `window.history.replaceState` (`overview` clears `tab`, `challengeId`, and `view`).
- **Feature Flag Gating:**
   - Trophy rank badge is gated by `FEATURE_FLAG_KEYS.globalLeaderboard` (`global_leaderboard_v1`).
   - Pokédex Collection card is gated by `FEATURE_FLAG_KEYS.pokemon` (`pokemon_system_v1`).
- **Study Activity Heatmap (`domain/study-heatmap.ts`):**
   - Pure UTC 53-week calendar grid ending on `referenceDate`, aligned Sunday–Saturday.
   - Sums non-leave `DailyStudyLog.durationSeconds` per UTC `YYYY-MM-DD` date key across all non-deleted participations.
   - Intensity levels (`0..4`): `0s` → `0`, `< 2h` → `1`, `2h–<4h` → `2`, `4h–<6h` → `3`, `≥ 6h` → `4`.

---

## 3. Database Persistence Models

- `User`: Identity (`username`, `displayName`, `image`, `trophyBalance`, `yptId`, sick-mode flags).
- `ChallengeParticipant` + `DailyStudyLog`: Source of truth for `durationSeconds`, `logDate` (`@db.Date`), and `isLeave`.
- `Task` & `UserPokemon`: Aggregated counts for completed tasks and Pokédex collection.

---

## 4. Developer Usage

```tsx
// Server page: apps/web/app/[userHandle]/page.tsx
const [isGlobalLeaderboardEnabled, isPokemonEnabled] = await Promise.all([
   isFeatureEnabled(FEATURE_FLAG_KEYS.globalLeaderboard),
   isFeatureEnabled(FEATURE_FLAG_KEYS.pokemon),
]);
```

```tsx
// Client heatmap component: apps/web/features/participant-stats/presentation/study-activity-heatmap.tsx
<StudyActivityHeatmap studyActivity={profile.studyActivity} />
```

---

## 5. Security & Authorization Rules

- Authentication is required on `/@[userHandle]` and `/profile*` routes (`auth()`).
- `canViewFullProfileHistory` (self, accepted friends, `ADMIN`/`DEV`/`HOST`) guards career stats, the study heatmap, the Pokédex count and challenge history. Other viewers receive `toPublicProfile(...)` from the server, and link previews carry only public fields. See `docs/friends/README.md`.
- The **Settings** tab and username edit controls are strictly gated to `isOwnProfile`.

---

## 6. Feature Lifecycle

- **Overview, Heatmap & History:** Generally available (`GA`).
- **Trophy Rank & Pokédex Cards:** Runtime feature-flag controlled (`global_leaderboard_v1`, `pokemon_system_v1`).
