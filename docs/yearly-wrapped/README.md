# Yearly Wrapped 2026

## Scope

Phase 1 builds a private, reproducible report for each evidenced member and a separate anonymous community total. All data dates and instants use UTC. The edition includes January 1 through December 11, 2026, limited to reliable platform coverage. Both December 12 study days and backdated entries created from December 12 onward are excluded.

The report runs offline. There is no migration, public endpoint, scheduled write, story player or change to Challenge Wrapped. The proposed December 24 launch and January 7 promotion expiry remain separate from the data cutoff.

## Decisions and invariants

| Evidence                                                                          | Effect                                                                                                                                        |
| --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| Missing or writable restore, wrong source marker, invalid dates or mismatched cap | Reject the run. Never substitute the application database.                                                                                    |
| A pre-cutoff log edited after the cutoff                                          | Stop. Recover the earlier value from verified history before generating an edition.                                                           |
| Positive eligible time in overlapping events                                      | Take the maximum per UTC member-date after the captured daily cap. Annual credit has no target cap.                                           |
| Leave or no credit                                                                | A positive log in another event wins. Otherwise retain leave or no-log. Both break a study run.                                               |
| Open challenge or incomplete scoring evidence                                     | Preserve eligible activity. Omit competitive claims.                                                                                          |
| Withdrawal                                                                        | Keep logs created through withdrawal for annual time and the team's settled total. Exclude the former member from outcomes and partner lists. |
| Verified final results                                                            | Use the locked daily cap, target cap switch, valid teams and shared first place. Solo and unassigned members have no team outcome.            |
| Missing linked weekly history or a task changed after lock                        | Keep task counts unknown. Only verified sets contribute to the task summary.                                                                  |
| Punishment                                                                        | Require an actual record for the participant and challenge. Ignore pardons and excuses. Never infer a verdict from hours or placement.        |
| No credited activity                                                              | No story. Below three contributors suppress community figures for playback.                                                                   |

The day series starts at the first evidenced membership or activity within coverage. Unlogged dates indicate no **recorded** effort. Peaks use the earliest maximum day and rolling seven calendar dates. A comeback requires a reached target and a positive gap before the finish. For eligible day i of n the gap is the positive part of `floor(targetSeconds * i / n) - cumulativeScoredSeconds`. Recorded leave removes a day from the denominator. Late enrollment and inconsistent day sequences suppress the comparison. The largest gap wins, then earliest finish and stable event key.

Growth compares the earliest finishing three with the latest starting three non-overlapping events of the same format and scoring settings. Use total scored seconds divided by total eligible days, floored once per cohort. Prefer the most recent qualifying group before testing for improvement. Suppress a zero baseline and non-increases.

Positive seconds on a leave row make competitive results uncertain for the entire event. Annual effort still excludes that row. Later participant or event changes can invalidate the roster, so team placement and partner claims require evidence that the roster was unchanged since lock.

Exclude new signups after the cutoff only when they have no earlier logs in the edition. Re-enrollment can replace the enrollment timestamp while keeping earlier logs. Preserve those memberships in the source export and stop verification until the original membership evidence is recovered. Check that every exported log has its participant.

An update after lock can replace a participant’s target. Without a verified lock-time value, omit that member’s target result, comeback and growth comparisons. Keep annual time and independently verified task counts. Other participants with unchanged targets remain eligible for personal target results. This conservative check can also omit a target after an unrelated participant update.

## Inputs and persistence

`apps/web/features/yearly-wrapped/data/annual-source.repository.ts` scans complete challenges ordered by ID in one read-only, repeatable-read transaction. The default page size is 25. Prisma reads existing tables only.

- `Challenge` supplies the interval, lock timestamp and locked scoring settings. `Team` supplies active team IDs. `ChallengeParticipant` is unique on challenge and user and supplies the roster, target, excuse and withdrawal.
- `DailyStudyLog` has an indexed date and a unique participant/date pair. Its stored duration already includes the final override. No audit delta is added. The date and creation timestamp must both precede the exclusive cutoff.
- Linked weekly `Task` rows supply status and deletion evidence, subject to the history checks above. `PunishmentRecord` is unique per challenge and participant. `YptCronSettings` supplies the source cap check against the operator record.
- Source metadata contains the edition ID, export name, actual capture time, UTC cutoff, history assertion and selected row counts. Counts describe input rows before scoring. The config records reliable coverage, cap and versions. The extractor returns a server-only map and aggregate together, without persisting either.

## Operator verification

1. Use the private `holdmetoit-wrapped-2026-12-11.sql` export and its companion `.sql.json` manifest. This is a scoped snapshot of the available records through December 11 UTC, captured after the cutoff. The regular December 11 midnight backup predates that day's activity. The export retains only the fields needed for verification and cannot establish whether earlier records were hard-deleted.
2. Compare the file's SHA-256 with the retained manifest. Load the plain SQL into a new, empty, isolated PostgreSQL database with `psql -X -v ON_ERROR_STOP=1 -f holdmetoit-wrapped-2026-12-11.sql` using the restore connection. Restrict access to authorized operators. Use a SELECT-only role for verification. Set these defaults on the **disposable restore only**, replacing the example database name. Reconnect afterward.

```sql
ALTER DATABASE wrapped_2026_restore SET holdmetoit.wrapped_source_id TO 'holdmetoit-wrapped-2026-12-11.sql';
ALTER DATABASE wrapped_2026_restore SET default_transaction_read_only TO on;
```

3. Supply the dedicated restore URL through `WRAPPED_SNAPSHOT_URL` in a private process environment. Set `WRAPPED_BACKUP_STARTED_AT` to the manifest’s `capturedAt` ISO instant, `WRAPPED_COVERAGE_START` to the earliest reliable YYYY-MM-DD within 2026, and `WRAPPED_DAILY_CAP_SECONDS` to the verified integer cap. Leave `WRAPPED_VERIFIED_TASKS` unset unless historical task membership and status at lock are independently verifiable. A current list cannot prove a task was never removed or unlinked.
4. From the repository root with dependencies installed, run the following checks.

```powershell
npm run build -w @holdmetoit/database
npm run test -w @holdmetoit/web -- features/yearly-wrapped
Push-Location apps/web
npx tsx scripts/verify-yearly-wrapped.ts
Pop-Location
```

5. Compare the reported counts, cap, coverage and aggregate with independent source controls. Repeat with another batch size if needed. A successful run verifies arithmetic and visible evidence. It cannot certify the absence of hard deletions or prove the provenance of a mislabeled snapshot. Keep publication blocked on any discrepancy.

## Developer contract and access

Use synthetic input in tests. The interface in `domain/annual.types.ts` distinguishes unavailable evidence (`null`) from measured zero. Member references and shared event keys stay on the server.

```ts
import { buildAnnualReport } from "@/features/yearly-wrapped/domain/annual-facts";
import { visibleCommunity } from "@/features/yearly-wrapped/domain/community-facts";
import { config, overlap } from "@/features/yearly-wrapped/test/fixtures";

const report = buildAnnualReport(config, overlap());
const example = report.members.get("A"); // 68,401 seconds
const community = visibleCommunity(report.community); // 79,201 seconds, 3 members
```

The CLI prints aggregate diagnostics only. Never put backups, connection strings, task text, private reports or user identifiers in Git, telemetry or handoffs. The restore marker protects against accidental connection mistakes. Database grants and operator authorization control access. No application role, including ADMIN or DEV, receives access through a page, action or route in this phase.

## Lifecycle

Deploy this code dormant. Phase 2 must store the verified reports and aggregate atomically, enforce authenticated ownership and check current roster visibility before exposing any teammate. A later player should use `visibleCommunity`, remove internal keys, format seconds at the display boundary and skip empty stories. Gate preview and release independently. To stop generation, stop invoking the verifier and remove restore access. Retire temporary restores under the backup policy after the approved edition is safely preserved. Never extend this edition to later data.
