# PR #299 — Review Comment Fix Report

- **PR:** [#299 — feat(platform-settings): DB-backed runtime settings, DevBoard Platform Settings tab, and dynamic ypt-bot/web overrides](https://github.com/lrfs-devs/holdmetoit/pull/299)
- **Branch:** `feat/ui-for-ypt-settings`
- **Base:** `dev`
- **Date:** 2026-12-04
- **Findings addressed:** 19/19 (2 CodeQL + 17 CodeRabbit: 13 inline + 4 outside-diff)
- **Commit policy:** No commits were created. The working tree contains every fix; per-comment staging commands are listed at the end.

## Validation

| Gate             | Command                 | Result                     |
| :--------------- | :---------------------- | :------------------------- |
| Prisma client    | `npm run db:generate`   | ✅ Generated v7.10.1       |
| Type safety      | `npm run typecheck:web` | ✅ 0 errors                |
| Unit/E2E tests   | `npm run test:web`      | ✅ 263 files / 2,801 tests |
| Production build | `npm run build:web`     | ✅ 20 routes compiled      |

New tests were added for the whole-hour target normalization and for fail-closed settlement settings reads.

---

## 1. CodeQL — Remote property injection (`ypt-settings.repository.ts:223`)

**Finding:** A database property name was written from `Object.entries(input)`, so a caller-supplied key could become an arbitrary column write.

**Fix:** Replaced the dynamic loop with explicit, statically-named assignments for all 15 `YptCronSettings` columns. `yptGroupIds === null` still maps to `Prisma.DbNull`.

**Files:** `apps/web/features/ypt-settings/data/ypt-settings.repository.ts`

---

## 2. CodeQL — Remote property injection (`ypt-settings.repository.ts:267`)

**Finding:** `resetYptSettingsField` built `{ [field]: null }` from a parameter.

**Fix:** Added `buildFieldResetPatch`, an exhaustive `switch` over the `YptSettingField` union that returns only literal-key patches. Unknown values throw instead of becoming dynamic writes.

**Files:** `apps/web/features/ypt-settings/data/ypt-settings.repository.ts`

---

## 3. CodeRabbit — Do not finalize results after a failed settings read (`challenge-admin.repository.ts:282`)

**Finding:** Settlement used the cached/catch-all `getEffectiveYptSettings()`. A failed read silently resolved to the default 14h cap and could commit lock decisions under the wrong limit.

**Fix:**

- Added `getEffectiveYptSettingsStrict(client)` which reads `YptCronSettings` through the supplied Prisma transaction client. A missing row still inherits env/defaults; a query failure propagates and rolls back the provisional lock.
- `lockChallengeResults` now calls the strict reader inside the transaction **before** the guarded `updateMany`.

**Files:**

- `apps/web/features/ypt-settings/data/ypt-settings.repository.ts`
- `apps/web/features/challenges/data/challenge-admin.repository.ts`
- `apps/web/features/challenges/data/challenge-admin.repository.test.ts` (added regression test)
- Mock updates: `challenge-economy-settlement.test.ts`, `quality-matrix-j1-j6.test.ts`, `solo-challenge-lifecycle.test.ts`

---

## 4. CodeRabbit — Saved weekly bounds can leave the enrollment modal with no valid target (`enrollment-modal.tsx:67`)

**Finding:** Bounds such as `5,400s .. 6,300s` yielded `minHoursInput = 2` and `maxHoursInput = 2`; 2h (7,200s) exceeded the configured max, so enrollment was impossible.

**Fix:**

- Added pure `ensureWholeHourTargetRange(min, max)`: if the range contains no whole hour, the upper bound widens to the next whole hour.
- Enrollment modal computes its min/max input attributes and validates submissions against the normalized bounds.
- The domain resolver normalizes effective bounds, so rows saved before this change are also safe.
- `updateYptCronSettings` persists the widened upper bound when required.

**Files:**

- `apps/web/features/challenges/domain/target-hours.validation.ts`
- `apps/web/features/challenges/domain/target-hours.validation.test.ts`
- `apps/web/features/challenges/presentation/enrollment-modal.tsx`
- `apps/web/features/ypt-settings/domain/ypt-settings.domain.ts`
- `apps/web/features/ypt-settings/domain/ypt-settings.domain.test.ts`
- `apps/web/features/ypt-settings/data/ypt-settings.repository.ts`

---

## 5. CodeRabbit — Preserve the scoring cap for locked challenges (`leaderboard-data.ts:702`)

**Finding:** Locked challenges were re-scored with the current global cap, so a later settings change could reverse a settled winner.

**Fix:**

- Added nullable `Challenge.lockedMaxCountedDailyStudySeconds` plus migration `20261202020000_add_locked_max_counted_to_challenge`.
- `lockChallengeResults` writes the cap read for settlement into the same guarded lock update.
- `unlockChallengeResults` clears the snapshot.
- `getChallengeScoreboard` uses the snapshot when `resultsLockedAt` is set, and effective settings otherwise.

**Files:**

- `packages/database/prisma/schema.prisma`
- `packages/database/prisma/migrations/20261202020000_add_locked_max_counted_to_challenge/migration.sql`
- `apps/web/features/challenges/data/challenge-admin.repository.ts`
- `apps/web/features/leaderboard/data/leaderboard-data.ts`
- Test fixtures updated for the new Prisma field (`app/challenges/page.test.tsx`, `challenges-list-view.test.tsx`, `challenge-admin.repository.test.ts`)

---

## 6. CodeRabbit — Preserve the all-joined scope when adding a group (`ypt-settings.actions.ts:418`)

**Finding:** An empty effective `yptGroupIds` means “poll every joined group”. Appending a new group converted it to `[newGroup]`, silently dropping previously joined groups.

**Fix:** `appendPolledYptGroupId` now returns the current view model without creating an override when the effective list is empty. It appends only when an explicit group scope already exists.

**Files:** `apps/web/features/ypt-settings/data/ypt-settings.repository.ts`

---

## 7. CodeRabbit — Reject operands on value-less switches (`challenge-participant.ts:262`)

**Finding:** `--withdraw=false` produced `withdraw = true` because the tokenizer returned `false` as `inlineValue` and the switch ignored it.

**Fix:** Added `FLAGS_WITH_VALUES` (every value-taking flag/alias). Any inline `=value` on a flag outside that set now throws a specific error. Bare switches remain valid.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 8. CodeRabbit — Reject invalid calendar dates before planning a log change (`challenge-participant.ts:409`)

**Finding:** `--date 2026-02-30` passed the regex, then `Date.UTC` normalized it to March 2 and the transaction could delete the wrong log.

**Fix:** Added `assertValidUtcDateKey`, which round-trips the parsed `Date.UTC` components and rejects normalized dates.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 9. CodeRabbit — Check capacity when a withdrawn participant rejoins a team (`challenge-participant.ts:1074`)

**Finding:** Reenrollment omitted capacity validation when `--team` was absent, and the matching-team exemption applied to withdrawn participants. A filled slot could be exceeded.

**Fix:**

- Validates the **effective destination team** for create/update/reenroll, whether or not `--team` is passed.
- Exempts a participant only when they already count as an active member (`!isWithdrawn && teamId === target`).
- `--team none` correctly skips capacity validation for the old team.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 10. CodeRabbit — Use the effective daily limit for ordinary CLI writes (`challenge-participant.ts:1170`)

**Finding:** Both cap checks used the fixed 20h `MAX_DAILY_LOG_SECONDS`, ignoring the DB override.

**Fix:** Added `resolveEffectiveMaxDailyStudySeconds(prisma)`, reading `YptCronSettings.maxDailyStudySeconds` for the selected `--db-url` and falling back to the code default. Both the planning check and the in-transaction check use it. `--allow-over-max` still raises the ceiling to 24h.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 11. CodeRabbit — Enforce the results lock at the write boundary (`challenge-participant.ts:1183`)

**Finding:** The preflight lock check could go stale before the transaction wrote a log.

**Fix:** The transaction now takes `SELECT ... FOR UPDATE` on the `Challenge` row, re-reads `resultsLockedAt`, and aborts unless `--allow-locked` is set. This coordinates with the web lock path, which takes the same row lock.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 12. CodeRabbit — Do not apply leave changes using the preflight participant row (`challenge-participant.ts:1285`)

**Finding:** `usedLeaveDays` came from the preflight snapshot, so concurrent leave writes could both pass the allowance check.

**Fix:** Inside the transaction the participant row is locked (`SELECT ... FOR UPDATE`) and re-read before any leave decision. The transaction runs at `Serializable` isolation, serializing allowance changes for the participant.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 13. CodeRabbit — Protect the capacity check and admission as one operation (`challenge-participant.ts:1288`)

**Finding:** Two runs could both see one free slot and both insert.

**Fix:** Admission now locks the challenge and destination `Team` rows, then re-counts active members inside the transaction before inserting. The capacity check and admission are atomic, and the same active-member exemption as comment 9 is applied.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 14. CodeRabbit — Keep the leave counter consistent with retained logs on reenrollment (`challenge-participant.ts:1313`)

**Finding:** Reenrollment reset `usedLeaveDays` to `0` even when retained leave logs existed.

**Fix:** Reenrollment now preserves the freshly-read `participant.usedLeaveDays` unless the operator explicitly passes `--used-leave-days`.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 15. CodeRabbit — Concurrent `--mode add` runs can lose hours (`challenge-participant.ts:1431`)

**Finding:** Under PostgreSQL `ReadCommitted`, two adds could read the same base and the second write would overwrite the first.

**Fix:** The write transaction now runs with `{ isolationLevel: "Serializable" }`, so a conflicting add fails rather than silently losing hours. The conditional cap check remains in place.

**Files:** `apps/web/scripts/challenge-participant.ts`

---

## 16. CodeRabbit (outside diff) — Prune the obsolete Session 210 next step (`HANDOFF.md:203`)

**Finding:** Session 210 still instructed the next agent to review and commit changes that are already part of PR #299.

**Fix:** Replaced that line with a pointer to the current Session 212 / PR #299 next step in §6, satisfying the handoff pruning rule.

**Files:** `HANDOFF.md`

---

## 17. CodeRabbit (outside diff) — Hours input blocks logging above 20 hours (`daily-hours-modal.tsx:860`)

**Finding:** `handleHoursChange` clamps to the configured `maxDailyLogSeconds`, but the input still had `max="20"`, so browser validation blocked 21–24h entries even when configured.

**Fix:** Derived the input maximum with `Math.floor(maxDailyLogSeconds / 3_600)`.

**Files:** `apps/web/features/study-logs/presentation/daily-hours-modal.tsx`

---

## 18. CodeRabbit (outside diff) — Hours input blocks corrections above 20 hours (`admin-hours-override-modal.tsx:692`)

**Finding:** The same fixed `max="20"` (and static label) blocked admin corrections allowed by a higher configured limit.

**Fix:** Derived both the label and `max` from `Math.floor(maxDailyLogSeconds / 3_600)`.

**Files:** `apps/web/features/study-logs/presentation/admin-hours-override-modal.tsx`

---

## 19. CodeRabbit (outside diff) — Use the configured rate in the progress explanation (`wallet-summary-card.tsx:193-194`)

**Finding:** The card showed the configured “1 coin / Ns” rate but the progress explanation still hardcoded 36 seconds.

**Fix:** Replaced `36` with the existing `safeRate` value.

**Files:** `apps/web/features/economy/presentation/wallet-summary-card.tsx`

---

## Per-comment staging and commit messages

> Several findings share a file. `git add <file>` stages **all** hunks in that file; to commit one finding in isolation, use `git add -p <file>` and select only the described hunk. The commands below assume you stage and commit one finding at a time from a clean index.

### 1 — CodeQL dynamic column write

```bash
git add -p apps/web/features/ypt-settings/data/ypt-settings.repository.ts
# select the explicit `data.<column> = input.<column>` hunk
git commit -m "fix(ypt-settings): write settings columns through an explicit allowlist"
```

### 2 — CodeQL field reset write

```bash
git add -p apps/web/features/ypt-settings/data/ypt-settings.repository.ts
# select the buildFieldResetPatch switch hunk
git commit -m "fix(ypt-settings): prevent remote property injection in field reset"
```

### 3 — Fail-closed settlement settings read

```bash
git add apps/web/features/challenges/data/challenge-economy-settlement.test.ts \
        apps/web/features/e2e/quality-matrix-j1-j6.test.ts \
        apps/web/features/e2e/solo-challenge-lifecycle.test.ts
git add -p apps/web/features/challenges/data/challenge-admin.repository.ts
# select the getEffectiveYptSettingsStrict + tx settings read hunks
git add -p apps/web/features/challenges/data/challenge-admin.repository.test.ts
# select the fail-closed settings-read regression test hunk
git add -p apps/web/features/ypt-settings/data/ypt-settings.repository.ts
# select the getEffectiveYptSettingsStrict hunk
git commit -m "fix(challenges): fail closed when settlement settings cannot be read"
```

### 4 — Whole-hour enrollment target

```bash
git add apps/web/features/challenges/domain/target-hours.validation.ts \
        apps/web/features/challenges/domain/target-hours.validation.test.ts \
        apps/web/features/challenges/presentation/enrollment-modal.tsx \
        apps/web/features/ypt-settings/domain/ypt-settings.domain.ts \
        apps/web/features/ypt-settings/domain/ypt-settings.domain.test.ts
git add -p apps/web/features/ypt-settings/data/ypt-settings.repository.ts
# select the normalizedTargetBounds hunk
git commit -m "fix(challenges): guarantee a whole-hour target within saved enrollment bounds"
```

### 5 — Persist the locked scoring cap

```bash
git add packages/database/prisma/schema.prisma \
        packages/database/prisma/migrations/20261202020000_add_locked_max_counted_to_challenge/migration.sql \
        apps/web/features/leaderboard/data/leaderboard-data.ts \
        apps/web/app/challenges/page.test.tsx \
        apps/web/features/challenges/presentation/challenges-list-view.test.tsx
git add -p apps/web/features/challenges/data/challenge-admin.repository.ts
# select the lockedMaxCountedDailyStudySeconds hunks (lock + unlock)
git commit -m "feat(challenges): persist the scoring cap used at lock time"
```

### 6 — Preserve all-joined group scope

```bash
git add -p apps/web/features/ypt-settings/data/ypt-settings.repository.ts
# select the appendPolledYptGroupId empty-scope hunk
git commit -m "fix(ypt-settings): preserve all-joined scope when adding a polled group"
```

### 7 — Reject operands on value-less switches

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select the FLAGS_WITH_VALUES + inline-value guard hunks
git commit -m "fix(cli): reject inline values on value-less switches"
```

### 8 — Validate UTC calendar dates

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select assertValidUtcDateKey + --date call hunks
git commit -m "fix(cli): reject normalized invalid calendar dates"
```

### 9 — Reenroll capacity

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select the effectiveTeamId preflight block and in-transaction capacity hunk
git commit -m "fix(cli): validate reenrollment capacity for the effective team"
```

### 10 — Effective daily limit

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select resolveEffectiveMaxDailyStudySeconds and maxSingleDaySeconds hunks
git commit -m "fix(cli): apply the effective daily study limit to log writes"
```

### 11 — Results lock at write boundary

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select the challenge FOR UPDATE + resultsLockedAt recheck hunk
git commit -m "fix(cli): recheck results lock inside the write transaction"
```

### 12 — Leave allowance inside the transaction

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select the participant FOR UPDATE + re-read hunk
git commit -m "fix(cli): read leave allowance inside the transaction"
```

### 13 — Serialize admission

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select the destination Team FOR UPDATE + re-count hunk
git commit -m "fix(cli): serialize team capacity checks with admission"
```

### 14 — Preserve leave counter

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select the reenroll usedLeaveDays hunk
git commit -m "fix(cli): preserve used leave days on reenrollment"
```

### 15 — Concurrent add isolation

```bash
git add -p apps/web/scripts/challenge-participant.ts
# select the { isolationLevel: "Serializable" } hunk
git commit -m "fix(cli): prevent lost updates for concurrent add-mode runs"
```

### 16 — Prune obsolete handoff instruction

```bash
git add HANDOFF.md
git commit -m "docs(handoff): prune superseded Session 210 next step"
```

### 17 — Effective daily max in the log modal

```bash
git add apps/web/features/study-logs/presentation/daily-hours-modal.tsx
git commit -m "fix(study-logs): derive the log-hours input max from the configured limit"
```

### 18 — Effective daily max in the admin override modal

```bash
git add apps/web/features/study-logs/presentation/admin-hours-override-modal.tsx
git commit -m "fix(study-logs): derive the admin override hour max from the configured limit"
```

### 19 — Configured coin rate in the wallet explanation

```bash
git add apps/web/features/economy/presentation/wallet-summary-card.tsx
git commit -m "fix(wallet): use the configured coin rate in the progress explanation"
```

### Recommended grouped alternative

If per-hunk staging is too granular, these two commits preserve a clean history:

```bash
# Parse/validation + limit fixes
git add apps/web/scripts/challenge-participant.ts
git commit -m "fix(cli): harden argument, date, and daily-limit handling"

# Write-boundary concurrency fixes
git add apps/web/scripts/challenge-participant.ts
git commit -m "fix(cli): make admission, leave, and add writes concurrency-safe"
```

---

## Notes

- `apps/web/next-env.d.ts` was already modified before this session and is unrelated; do not include it unless intended.
- Untracked `.next-e2e/`, `e2e/`, `playwright-report/`, and `test-results/` directories pre-existed and are unrelated.
- Apply the new migration before deploying:
  `packages/database/prisma/migrations/20261202020000_add_locked_max_counted_to_challenge`
