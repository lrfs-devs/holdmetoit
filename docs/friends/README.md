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
```

Invariants, all in pure functions under `features/friends/domain/` (Law L7):

- A declined requester waits 7 days; the person who declined can ask at any time.
- At most 25 outgoing pending requests.
- A block is never revealed to the blocked person.
- Declines, cancels, removals and blocks send no notification.

## 3. Database Persistence Models

`Friendship` (migration `20261216000000_add_friendship`): `id`, `senderId`, `receiverId`, `status` (`PENDING` | `ACCEPTED` | `DECLINED` | `BLOCKED`), `declinedAt`, `createdAt`, `updatedAt`.

- `senderId` is the requester, or the blocker on `BLOCKED` rows.
- Both foreign keys cascade on user delete.
- Unique `(senderId, receiverId)`; indexes `(receiverId, status)` and `(senderId, status)`.
- SQL-only: a unique index on the unordered pair and a no-self-friend `CHECK`. Prisma cannot express either, so `prisma db push` will not create them.

## 4. Developer & Operator Usage Guide

Gate data in a Server Component, and redact **before** passing it to a Client Component:

```tsx
const isAcceptedFriend = await checkAreAcceptedFriends(
   session.user.id,
   targetId
);
const canViewFull = canViewFullProfileHistory({
   viewerId: session.user.id,
   viewerRole: session.user.role,
   targetUserId: targetId,
   isAcceptedFriend,
});
const visible = canViewFull ? profile : toPublicProfile(profile);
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

The feature adds no Route Handlers. A new one must call the same server-side privacy check. DMs need `DISCORD_BOT_TOKEN`; `AUTH_URL` supplies the link. A missing token or closed DMs never fails the action.

## 5. Security & Authorization Rules

- The actor always comes from the session; input is validated with Zod.
- Mutations run in a serializable transaction with retry.
- `canViewFullProfileHistory` allows self, `hasAdminPrivileges` (`ADMIN` / `DEV`), `HOST` and accepted friends.
- `toPublicProfile` is an allow-list: a new profile field stays private until it is added there.
- `getChallengeSnapshotAction` repeats the check on the server.
- `/friends` requires sign-in.

## 6. Feature Lifecycle & Decommissioning

Ships directly to **Global GA**, with no feature flag, so there is no Dormant Deploy or Targeted Beta stage. Apply the migration before deploying the code.

To decommission: remove `/friends`, the header link and `FriendButton`; decide what `checkAreAcceptedFriends` should return (returning `false` keeps profiles private); then drop the table and enum in a new migration.
