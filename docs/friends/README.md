# Friends (`#145`)

## 1. Executive Summary & Scope

Members can send, accept, decline, cancel, remove, block and unblock. Friendship unlocks another member's private profile details.

**Journeys**

- Profile (`/@username`): **Add Friend**, or the matching control for the current relationship.
- `/friends` (also in the header): incoming requests, friends, sent requests, blocked. Friend-request DMs link here.
- Discord DM on a new or re-sent request, and on acceptance.

**Guardrails:** one row per pair; no friend-specific rate-limit infrastructure, queue or client state library.

**Visibility**

| Data                                                           | Everyone signed in | Self, friends, `ADMIN` / `DEV` / `HOST` |
| :------------------------------------------------------------- | :----------------: | :-------------------------------------: |
| Name, avatar, join date, sick badge                            |        Yes         |                   Yes                   |
| Trophy rank and total, challenges completed                    |        Yes         |                   Yes                   |
| Lifetime time, streaks, active days, tasks, challenges entered |         No         |                   Yes                   |
| Study graph, Pokémon count, challenge history and snapshots    |         No         |                   Yes                   |
| Sick-mode note                                                 |         No         |                   Yes                   |

Link previews (readable while signed out) show only challenges completed.

**Out of scope:** challenge pages and leaderboards stay public to spectators (Law L4), including per-challenge participant hours. 1v1 quick-invite (`#159`) and a friends-only leaderboard filter are not built.

## 2. Domain State Machine & Decisions

```mermaid
stateDiagram-v2
    [*] --> PENDING: send
    PENDING --> ACCEPTED: accept, or both send
    PENDING --> DECLINED: decline
    PENDING --> [*]: cancel
    DECLINED --> PENDING: send again
    ACCEPTED --> [*]: remove
    PENDING --> BLOCKED: block
    ACCEPTED --> BLOCKED: block
    DECLINED --> BLOCKED: block
    [*] --> BLOCKED: block
    BLOCKED --> [*]: unblock (blocker only)
    BLOCKED --> DECLINED: unblock while a decline cooldown is still running
```

Invariants, all in pure functions under `features/friends/domain/` (Law L7):

- A declined requester waits 7 days; the person who declined can ask at any time. The wait survives block and unblock: blocking keeps the decline time, and unblocking while it runs returns the row to `DECLINED` instead of deleting it.
- At most 25 outgoing pending requests. The count is read inside the same serializable transaction as the write, on every retry, so simultaneous sends cannot exceed the cap.
- Each user's block is stored independently. If both users block each other, unblocking removes only the acting user's block.
- A block is never revealed to the blocked person.
- Declines, cancels, removals and blocks send no notification.

## 3. Database Persistence Models

`Friendship` (migrations `20261216000000_add_friendship` and `20261216010000_friendship_block_and_cooldown`): `id`, `senderId`, `receiverId`, `status` (`PENDING` | `ACCEPTED` | `DECLINED` | `BLOCKED`), `declinedAt`, `declinedRequesterId`, `reciprocalBlock`, `createdAt`, `updatedAt`.

- `senderId` is the requester, or the first blocker on `BLOCKED` rows. `reciprocalBlock` is true when `receiverId` has blocked `senderId` too.
- `declinedAt` and `declinedRequesterId` hold the decline cooldown and who it binds. They are kept through a block, because a block rewrites `senderId`.
- Both foreign keys cascade on user delete.
- Unique `(senderId, receiverId)`; indexes `(receiverId, status)` and `(senderId, status)`.
- SQL-only: a unique index on the unordered pair, a no-self-friend `CHECK`, and `CHECK`s that `declinedRequesterId` is one of the pair and `reciprocalBlock` is only set on `BLOCKED` rows. Prisma cannot express either, so `prisma db push` will not create them.

## 4. Developer & Operator Usage Guide

Gate data in a Server Component, and redact **before** passing it to a Client Component:

```tsx
const isFriendsEnabled = await isFeatureEnabled(FEATURE_FLAG_KEYS.friends);

// Flag off: no Friendship lookup and no friends-only redaction (legacy profile).
const isAcceptedFriend = isFriendsEnabled
   ? await checkAreAcceptedFriends(session.user.id, targetId)
   : false;
const canViewFull = canViewFullProfileHistory({
   viewerId: session.user.id,
   viewerRole: session.user.role,
   targetUserId: targetId,
   isAcceptedFriend,
});
const visible =
   canViewFull || !isFriendsEnabled ? profile : toPublicProfile(profile);
```

Show the control in a Client Component:

```tsx
<FriendButton key={user.id} userId={user.id} name={user.displayName} />
```

Call an action (only the other person's id is ever passed):

```ts
const result = await sendFriendRequestAction({ userId });
if (!result.ok) toast.error(result.message);
```

Lists on `/friends` load 100 rows at a time (newest first). `getFriendsOverviewAction` returns the first page of each list with a `nextCursor`, and `loadMoreFriendsAction({ list, cursor })` returns the next one. The cursor is a keyset on `(updatedAt, id)`, so it stays valid if a row is deleted between pages.

The feature adds no Route Handlers. A new one must call the same server-side privacy check. DMs need `DISCORD_BOT_TOKEN`; `AUTH_URL` supplies the link. A missing token or closed DMs never fails the action.

## 5. Security & Authorization Rules

- The actor always comes from the session; input is validated with Zod.
- Mutations run in a serializable transaction with retry.
- `canViewFullProfileHistory` allows self, `hasAdminPrivileges` (`ADMIN` / `DEV`), `HOST` and accepted friends.
- `toPublicProfile` is an allow-list: a new profile field stays private until it is added there. It applies the 7-day sick-mode auto-expiry before it drops the private timestamp, so non-friends never see an expired badge.
- `getChallengeSnapshotAction` repeats the check on the server.
- `/friends` requires sign-in.

## 6. Feature Lifecycle & Decommissioning

Gated by the `friends_system_v1` feature flag (`FEATURE_FLAG_KEYS.friends`), seeded **DISABLED** by `npm run db:seed:flags`. A missing or disabled flag evaluates `false`, so the feature is dormant until an operator enables it in the DevBoard. Follow the standard lifecycle: dormant deploy → `TARGETED` beta → `GLOBAL`. Setting it back to `DISABLED` is the kill switch.

**What the flag gates** (flag OFF means the app behaves as it did before this feature):

| Surface                                                                                           | Flag OFF                                                                               |
| :------------------------------------------------------------------------------------------------ | :------------------------------------------------------------------------------------- |
| Header `Friends` link                                                                             | Hidden                                                                                 |
| `/friends`                                                                                        | Locked state; no data loaded                                                           |
| Friend actions (send, accept, decline, cancel, remove, block, unblock, lists, relationship state) | Return `FEATURE_DISABLED`; nothing is written and no DM is sent                        |
| Add Friend button, own-profile `Friends` link                                                     | Hidden                                                                                 |
| Profile privacy (`toPublicProfile`, overview lock)                                                | Off. The profile renders as before; the history tab keeps its self / admin / host gate |
| `checkAreAcceptedFriends` (profile page, challenge snapshot action)                               | Not called; a stored friendship grants nothing                                         |

The privacy rules are tied to the flag on purpose: with friending disabled, hiding stats behind a friendship nobody can create would lock them for everyone. **Link previews stay public-fields-only regardless of the flag**, because they are readable while signed out.

**Targeted rollout:** the flag is evaluated per viewer, and `sendFriendRequestAction` also evaluates it for the **recipient**. A request to someone the feature is not enabled for is refused with the neutral `REQUEST_UNAVAILABLE` message, so no DM linking to a locked page is sent.

**Dev preview:** flag evaluation uses the real session, not Participant Preview (Ctrl/Cmd+Shift+U). A DEV or ADMIN is not automatically enabled. Add yourself as a tester (`TARGETED`) to see the feature while it is off for everyone else.

**Before enabling:** apply both migrations and run `npm run db:seed:flags` in that environment. With the flag off, no friends code path queries the `Friendship` table.

To decommission the **flag** (after GA, keeping the feature), delete the gating:

- Remove the `isFeatureEnabled(FEATURE_FLAG_KEYS.friends)` checks in `friendship.actions.ts` (including the recipient check in `sendFriendRequestAction`), `app/friends/page.tsx`, `app/[userHandle]/page.tsx` and `getChallengeSnapshotAction` in `global-profile.actions.ts`.
- Remove the batched lookup in `apps/web/app/layout.tsx`: the `FEATURE_FLAG_KEYS.friends` entry in the `getFeatureFlags` list and the `showFriendsNav` prop passed to `AppHeader`. Leaving it behind fails typechecking once the key is deleted.
- Remove the `showFriendsNav` prop from `components/ui/header.tsx` and the `isFriendsEnabled` prop (with the `showFriendsLock` / `showFullOverview` branches) from `global-profile-view.tsx`, so the Friends link, Add Friend button and friends-only lock are always on.
- Delete the `friends` key from `feature-flag-keys.ts`, its entry in `seed-feature-flags.ts`, its row in `docs/feature-flags/README.md` §9, and the flag in the DevBoard.
- Update the tests that reference the flag: the kill-switch and targeted-rollout cases in `friendship.actions.test.ts`, and the flag mocks and cases in `global-profile.actions.test.ts`, `app/[userHandle]/page.test.tsx`, `app/friends/page.test.tsx` (locked state), `global-profile-view.test.tsx` and `header.test.tsx` (`showFriendsNav`).

To remove the feature entirely: remove `/friends`, the header link, the own-profile `Friends` link in `global-profile-view.tsx` (rendered when `isOwnProfile`) and `FriendButton`; decide what `checkAreAcceptedFriends` should return (returning `false` keeps profiles private); then drop the table and enum in a new migration.
