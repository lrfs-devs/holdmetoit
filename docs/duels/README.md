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

| Rule                          | Value                                    |
| :---------------------------- | :--------------------------------------- |
| Who can be challenged         | Accepted friends only, never yourself    |
| Length                        | 1 to 14 whole UTC days                   |
| Target (each)                 | At least 1 hour, at most 14 hours × days |
| Name                          | Optional, up to 60 characters            |
| Invite lifetime               | 72 hours                                 |
| Open invites per pair         | 1, in either direction                   |
| Unanswered invites per sender | 10                                       |
| After a decline               | The same sender waits 24 hours           |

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

Locking follows `duel-outcome.ts`: the side with fewer seconds loses, a forfeit always loses, and hours are not capped at the target. The cron awards no trophies or coins. The challenge page shows the margin, daily pace and verdict.
