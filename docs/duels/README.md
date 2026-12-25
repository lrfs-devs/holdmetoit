# 1v1 Duels (#159, KAN-26)

A duel is a head-to-head study challenge between two friends. Both get the same target.

## Flow

```text
Challenge (/friends)
   │
   ▼
PENDING ──accept──► ACCEPTED ──► arena at /challenge/<id>
   ├────decline───► DECLINED
   ├────cancel────► CANCELLED
   └────72 h──────► EXPIRED
```

## Invite rules

| Rule                          | Value                                     |
| :---------------------------- | :---------------------------------------- |
| Who can be challenged         | Accepted friends only, never yourself     |
| Length                        | 1 to 14 whole UTC days                    |
| Target (each)                 | At least 1 hour, at most daily cap × days |
| Name                          | Optional, up to 60 characters             |
| Invite lifetime               | 72 hours                                  |
| Open invites per pair         | 1, in either direction                    |
| Unanswered invites per sender | 10                                        |
| After a decline or cancel     | The same sender waits 24 hours            |

The daily cap is the configured counted limit (14 hours by default). It is checked when the invite is sent, so a pending invite keeps its target if the cap is lowered later.

Only the challenged person can accept or decline. Only the sender can cancel.

Accepting is refused if the invite has expired, the two are no longer friends, or either person is in a challenge that shares a UTC day with the duel.

## The arena

Accepting creates, in one Serializable transaction:

- A hostless `TEAM_VS_TEAM` challenge with no betting and no coin reward.
- Two teams of one person each, enrolled with the duel target.
- A `CHALLENGE_CREATED` audit event.

The duel starts at the next UTC midnight after acceptance. Hours above the target still count towards the head-to-head.

## Discord DMs

| Event           | Recipient         |
| :-------------- | :---------------- |
| Invite sent     | Challenged person |
| Invite accepted | Sender            |

Declines and cancellations send nothing. DMs need `DISCORD_BOT_TOKEN`; `AUTH_URL` supplies the link. A failed or slow DM does not fail the action.

## Feature flag

`duels_v1` is seeded `DISABLED`. It gates the `/duels` page, the Challenge button, every duel action and the DMs. In a `TARGETED` rollout, both sender and recipient need the flag.

Enable `friends_system_v1` first.

## Setup

1. Apply migration `20261220000000_add_duels`.
2. Run `npm run db:seed:flags`.
3. Enable the flags in DevBoard.

For a fresh local database built with `prisma db push`, note that the migration's `CHECK` constraints and one-pending-invite-per-pair index are not created by the push.

An arena keeps its two teams and never takes bets. Team names and colours can still be edited.

## Database persistence models

| Model / enum | Purpose                                                                  |
| :----------- | :----------------------------------------------------------------------- |
| `Duel`       | One invite: both players, terms, status, expiry and the arena it created |
| `DuelStatus` | `PENDING`, `ACCEPTED`, `DECLINED`, `CANCELLED`, `EXPIRED`                |

The arena reuses `Challenge`, `Team` and `ChallengeParticipant`. `Duel.challengeId` is unique and becomes null if the challenge row is removed.

## Developer and operator usage

Server actions live in `features/duels/api/duel.actions.ts` and return a result rather than throwing:

```ts
const result = await sendDuelInviteAction({
   userId: friendId,
   durationDays: 3,
   targetSeconds: 6 * 3600,
   title: "Finals sprint",
});
if (!result.ok) toast.error(result.message);
```

Anything that moves a challenge onto new days must call `assertNoDuelScheduleConflict` inside its Serializable transaction. Anything that enrolls a user must call `assertNoDuelReservation`.

## Feature lifecycle and decommissioning

`duels_v1` moves from `DISABLED` to `TARGETED` to fully enabled. To retire duels, disable the flag, wait until every accepted duel is locked, and only then remove the invite, action and cron code. While old arenas must show their results, keep the `Duel` table and the code that reads and renders it: `getDuelArena`, `DuelPanel`, the domain modules they import, and the duel handling on the leaderboard and in Wrapped.

## Code map

| Path (under `apps/web`)        | Contents                                                  |
| :----------------------------- | :-------------------------------------------------------- |
| `features/duels/domain/`       | Pure rules: terms, invites, messages, scoreboard, outcome |
| `features/duels/data/`         | Repository, service and DM notifier                       |
| `features/duels/api/`          | Server actions                                            |
| `features/duels/presentation/` | Challenge button and invite list                          |
| `app/duels/page.tsx`           | Invite page                                               |
| `core/db/transaction-retry.ts` | Shared Serializable retry (6 attempts)                    |

## Ending a duel

`GET /api/cron/duels` (bearer `CRON_SECRET`) expires unanswered invites and locks ended duels. Scheduling is deployment config, for example in `vercel.json`:

```json
{ "crons": [{ "path": "/api/cron/duels", "schedule": "15 0 * * *" }] }
```

Set `CRON_SECRET` in the deployment environment **before** deploying the schedule, or the route answers 503 and does nothing.

Locking follows `duel-outcome.ts`. The checks run in this order:

1. If both duelists are punished, it is a dual failure with no winner. A duelist is punished for forfeiting, missing their hours target, leaving weekly tasks incomplete or having fewer seconds. Excused duelists are never punished.
2. Otherwise, if exactly one duelist forfeited, the other wins, however many seconds were logged.
3. Otherwise the side with fewer seconds loses. Equal seconds is a draw. Hours are not capped at the target.

A winner by forfeit can still be punished for missing their own hours or tasks, unless excused.

If an admin unlocks a duel, the job leaves it alone and the admin must lock it again. Admins cannot reset, reassign or remove duel players.

The audit entry for an automatic lock has no user (`actorId` is null, shown as `system`). Duels award no trophies or coins, whether the job or an admin locks them. A locked duel must be unlocked before its dates or hours can change. Unlocking, kickoff and date edits are refused if they would overlap an unsettled duel. Each run also refreshes the pages of duels locked in the last three days. The challenge page shows the margin, daily pace and verdict.

An unsettled duel reserves its UTC days: neither duelist can join, or be added to, a challenge that shares one.

## Rolling back

Once a duel has been accepted, do not roll back the web app on its own. Older code treats the arena as an ordinary challenge: a third person could join, and locking would cap hours. Disabling `duels_v1` stops new duels but does not protect existing ones, so fix forward.
