# Platform Feedback

## 1. Executive Summary & Scope

Platform Feedback is an admin-authored survey system for the HoldMeToIt web app, powering both **Platform** surveys and post-event **Challenge** surveys (`PlatformFeedbackKind`: `PLATFORM` | `CHALLENGE`). Hosts create forms with written questions, single-choice polls, and 1–5 rating questions, publish them, and participants see them in a session-aware modal. Hosts review written answers together with the respondent's platform username and display name; poll and rating results are shown as aggregates.

- Admin builder: `/admin/feedback` (top-level **Challenge Feedback** card with versioning + Platform Feedback list: create, edit, delete, publish, close).
- Participant prompt: mounted globally from `app/layout.tsx` through `PlatformFeedbackGate` (platform forms first, then post-wrapped challenge feedback), and triggered on Slide 4 of `ChallengeWrappedModal`.
- Question types: `TEXT` (written answer), `CHOICE` (single choice from an ordered list), and `RATING` (1–5 scale).
- Poll privacy boundary: the admin API returns percentages and answered counts only, never respondent-to-choice rows.
- In-progress answers are mirrored to `localStorage`; final answers are persisted in PostgreSQL (`scopeKey` = `"PLATFORM"` or `challengeId`).
- Strict forms (`isStrict`) cannot be dismissed; the popup closes only after a successful submission (replacing the legacy `mandatory_feedback_v1` feature flag for Challenge Feedback).

> **Guardrail:** the entire slice is behind the `platform_form` feature flag. When the flag is off, the admin route redirects, the nav entry is hidden, the popup is never queried, and all server actions return `FEATURE_DISABLED`.

## 2. Feature Flag

| Item         | Value                                                                          |
| ------------ | ------------------------------------------------------------------------------ |
| Key          | `platform_form`                                                                |
| Constant     | `FEATURE_FLAG_KEYS.platformForm`                                               |
| Seed         | `SYSTEM_FEATURE_FLAGS` in `packages/database/prisma/seed-feature-flags.ts`     |
| Provisioning | `npm run db:seed:flags` (idempotent; new flags start `DISABLED`)               |
| Evaluation   | `isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm)` / batched `getFeatureFlags` |

The flag is created **DISABLED** on first insert; rerunning the seed preserves operator rollout settings. `db:seed:flags` provisions `pokemon_system_v1`, `betting_system_v1`, `global_leaderboard_v1`, `logrocket_v1`, and `platform_form`—it does not enable any flag. Enable `platform_form` for the intended audience from the DevBoard (`/devboard` → Feature Flags) as `TARGETED` or `GLOBAL`. Wherever Challenge feedback is mandatory, set the active Challenge form to strict before collection resumes.

### Gating matrix

| Surface             | Behavior when disabled                             |
| ------------------- | -------------------------------------------------- |
| `/admin/feedback`   | `redirect("/admin")`                               |
| Admin console chip  | Not rendered (`showPlatformFeedback` prop)         |
| Global popup        | `PlatformFeedbackGate` returns before auth/DB work |
| Admin actions       | `{ ok: false, code: "FEATURE_DISABLED" }`          |
| Participant actions | `{ ok: false, code: "FEATURE_DISABLED" }`          |

## 3. Domain State Machine

```
DRAFT ──publish──▶ ACTIVE ──close──▶ CLOSED
  ▲                   │                 │
  └──────revert───────┘◀────reopen──────┘
```

- `DRAFT`: editable, never shown to participants.
- `ACTIVE`: shown to logged-in users who have not submitted it and have not dismissed it in the current browser session.
- `CLOSED`: hidden from participants; responses retained.

Question structure (add/remove/reorder/prompt) is locked once the first **submitted** response exists (dismissals do not lock it). Metadata (title, description, strict flag) and status remain editable. Deletion cascades questions, answers, and responses.

### Participant lifecycle

| Event                  | Persistence                                                                                              | Effect                                                                         |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Typing                 | `localStorage` key `hmt_pf_draft_<userId>_<formId>` (`v: 3`, 400 ms debounce, 30-day expiry)             | Restored after reload if the question/option signature still matches           |
| Submit                 | `PlatformFeedbackResponse.submittedAt` + `PlatformFeedbackAnswer[]`                                      | Draft cleared; form never shown again                                          |
| Dismiss (non-strict)   | `PlatformFeedbackResponse.dismissedAt` (analytics) + httpOnly session cookie `hmt_pf_dismissed_<formId>` | Hidden for the current browser session, including new tabs; draft is preserved |
| Strict dismiss attempt | None                                                                                                     | Radix close, Escape, and outside click are prevented; server also rejects      |

The popup picks the oldest `ACTIVE` form the user has not submitted and whose id is not in the current session’s dismissal cookies. Multiple forms queue across page loads.

“Next session” means **browser session**, not authenticated login session. Session cookies normally disappear when the browser closes, but browsers with session restore can keep them longer; treat dismissal as best-effort browser-session state, never as authorization. If the product ever needs “show again on next login”, the dismissed state must be keyed to the Auth.js session id instead (deferred; requires a schema column).

### Dismissal, concurrency, and the submission invariant

- Dismissal and submission use atomic conditional writes: `updateMany({ where: { ..., submittedAt: null } })`.
- A dismissal never writes `dismissedAt` on a submitted row; **submission always wins**.
- Concurrent submissions race on `submittedAt`; exactly one claim wins. Losers receive `ALREADY_SUBMITTED` and never replace answers, so answer replacement has a single writer.
- A database `CHECK` constraint enforces `submittedAt IS NULL OR dismissedAt IS NULL` (`PlatformFeedbackResponse_submitted_clears_dismissed`).
- Hard invariant: **a submitted form never becomes pending again**, regardless of cookies, concurrency, or browser sessions.

### Metrics

| Metric    | Meaning                        | Caveat                                                    |
| --------- | ------------------------------ | --------------------------------------------------------- |
| Assigned  | Users eligible to see the form | Inferred at query time; not a historical assignment count |
| Presented | Form was displayed             | Not tracked in v1                                         |
| Dismissed | Latest dismissal               | `dismissedAt` is the most recent dismissal, not a count   |
| Submitted | Completed                      | `submittedAt`, permanent                                  |
| Pending   | Eligible and not submitted     | Derived                                                   |

Answers to “how many were eligible when published / received it / never opened the platform” require explicit assignment or impression tracking, which is out of scope for v1.

## 4. Database Models

Defined in `packages/database/prisma/schema.prisma`:

- `PlatformFeedbackForm` — title, description, `kind` (`PLATFORM`/`CHALLENGE`), `isStrict`, `status`, author, timestamps.
- `PlatformFeedbackQuestion` — `prompt`, `type` (`TEXT`/`CHOICE`/`RATING`, default `TEXT`), `sortOrder`, `isRequired`.
- `PlatformFeedbackOption` — ordered option labels, unique per question.
- `PlatformFeedbackResponse` — unique `(formId, userId, scopeKey)`, nullable `challengeId`, `dismissedAt`, `submittedAt`.
- `PlatformFeedbackAnswer` — unique `(responseId, questionId)`, nullable `value`, nullable `optionId`; a database `CHECK` enforces exactly one.

Migrations:

- `packages/database/prisma/migrations/20261203000000_add_platform_feedback/migration.sql`
- `packages/database/prisma/migrations/20261203010000_platform_feedback_submission_invariant/migration.sql` (the `CHECK` invariant; hand-written because Prisma cannot express `CHECK`)
- `packages/database/prisma/migrations/20261203020000_fix_platform_feedback_fk_actions/migration.sql` (reconciles the six foreign keys with the datamodel: `CASCADE` for form/question/response/user children, `SET NULL` for authors)
- `packages/database/prisma/migrations/20261203030000_add_poll_questions/migration.sql` (question type, ordered options, nullable answer value/optionId, `CHECK (optionId IS NULL) <> (value IS NULL)`)
- `packages/database/prisma/migrations/20261208010000_streamline_feedback_schema/migration.sql` (`PlatformFeedbackKind`, `RATING` enum value, `challengeId` + `scopeKey`, `scopeKey` CHECK constraint, and soft-delete of `mandatory_feedback_v1`)
- `packages/database/prisma/migrations/20261208020000_seed_default_challenge_feedback_form/migration.sql` (seeds the default `ACTIVE` `CHALLENGE` form if none exists)

Apply the migrations:

```bash
npm run db:migrate -w @holdmetoit/database
```

There is no supported manual `prisma db push` fallback for this feature. A schema push omits the required response/answer `CHECK` constraints, the `PlatformFeedbackResponse_scopeKey_check`, retirement of `mandatory_feedback_v1`, and the default active Challenge form seed. Use the migration-managed procedure above; do not enable `platform_form` on a push-only database.

## 5. Developer & Operator Usage

### Admin page (Server Component)

```tsx
const enabled = await isFeatureEnabled(FEATURE_FLAG_KEYS.platformForm);
if (!enabled) redirect("/admin");

await requireAdminUser();
const forms = await listPlatformFeedbackForAdmin();
return <AdminFeedbackView initialForms={forms} />;
```

### Server actions

All actions are in `features/platform-feedback/api/` and return a discriminated result:

```ts
const result = await createPlatformFeedbackAction({
   title: "Study routine",
   description: "Help us improve the cockpit.",
   isStrict: false,
   questions: [
      { prompt: "How do you study?", isRequired: true, type: "TEXT" },
      {
         prompt: "When do you study most?",
         isRequired: true,
         type: "CHOICE",
         options: [{ label: "Morning" }, { label: "Evening" }],
      },
   ],
});

if (!result.ok) toast.error(result.message);
```

| Action                                 | Guard                       | Notes                                                                                                                   |
| -------------------------------------- | --------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| `createPlatformFeedbackAction`         | flag + `requireAdminUser`   | Creates `DRAFT`                                                                                                         |
| `updatePlatformFeedbackAction`         | flag + `requireAdminUser`   | `STRUCTURE_LOCKED` when questions are sent after responses exist                                                        |
| `deletePlatformFeedbackAction`         | flag + `requireAdminUser`   | Cascades                                                                                                                |
| `setPlatformFeedbackStatusAction`      | flag + `requireAdminUser`   | Uses `isValidStatusTransition`                                                                                          |
| `getPlatformFeedbackResponsesAction`   | flag + `requireAdminUser`   | Returns `{ submittedCount, textResponses, pollResults }`; poll results are aggregate-only                               |
| `submitPlatformFeedbackResponseAction` | flag + `requireSessionUser` | Validates required answers server-side                                                                                  |
| `dismissPlatformFeedbackAction`        | flag + `requireSessionUser` | Rejected for strict forms and submitted rows; writes a session cookie and prunes the oldest dismissal cookie at the cap |

### Participant popup

`PlatformFeedbackGate` (Server Component) is mounted once in `app/layout.tsx` inside `<Suspense fallback={null}>`. `PlatformFeedbackPopup` (Client Component):

- hides the X and blocks Escape/outside click when `isStrict`;
- restores the user- and form-scoped draft on mount, discarding it if the question/option signature changed or it is older than 30 days;
- renders `CHOICE` questions as a real `RadioGroup` with full-row labels, `aria-required`, described errors, and first-invalid focus;
- skips rendering on `/admin/*` and `/devboard/*` so hosts can manage forms;
- closes other open tabs through `BroadcastChannel` after submit/dismiss;
- calls `router.refresh()` after submit/dismiss so the next queued form can render.

### Layout model

- **Admin:** a command bar (title, form count, New feedback) above one bordered record list. On `lg`, rows align form, status, questions, responses, updated, and actions; below `lg`, they stack with a compact meta line. No per-form cards.
- **Editor:** `max-w-panel-xl`, fixed header and footer, form fields in the left column, live participant preview in the right column on `lg`. Questions are one bordered list with dividers, not a stack of cards.
- **Responses:** `max-w-panel-lg`, fixed header, a poll-results section with labelled percentage bars, then a search toolbar and scrolling divided list for written answers. No chart library, no colour-coded winner, no respondent names in poll results.
- **Participant popup:** `max-w-panel-md` with a fixed title/strict header, a scrolling question body, and a fixed action footer. The decorative eyebrow is gone; the form title is the heading.

### Pure domain

`features/platform-feedback/domain/platform-feedback.rules.ts` contains zero framework imports:

- `normalizeQuestions`
- `validateSubmission` (text and choice)
- `calculatePollPercentage` / `formatPollPercentage`
- `isValidStatusTransition`
- `extractDismissedFeedbackFormIds` / `selectDismissedCookiesToEvict`

## 6. Security & Authorization

- Every mutation calls `requireAdminUser()` (ADMIN/DEV) or `requireSessionUser()` **after** the flag check.
- Responses are keyed by the authenticated `session.user.id`; clients never supply a user id.
- Only question ids belonging to the form are persisted; unknown ids are dropped.
- Required answers are re-validated on the server, not just the client.
- Poll answers must reference an option belonging to that question.
- Read access to responses is admin-only.
- The results query separates written answers from poll aggregates; poll results never include a user id, response id, or per-respondent choice.
- Free-text values are length-capped (4,000 chars) and trimmed.
- Dismissal is impossible for strict forms at both the Radix and server layers.
- Cookies are presentation hints only: a forged dismissal cookie cannot suppress a strict form, and it cannot suppress a submitted form (the query filters submitted responses independently).
- The `PlatformFeedbackResponse_submitted_clears_dismissed` `CHECK` constraint is the final backstop for the submission invariant.

## 6.1 Accessibility contract

- Every control has an accessible name. Icon-only buttons use `aria-label`; decorative Lucide icons use `aria-hidden="true"`.
- Editor question textareas are named by their “Question N” heading via `aria-labelledby`; the placeholder is an example, never the label.
- Popup questions expose `aria-required`; poll questions use a `RadioGroup` named by the question prompt; validation errors have ids and are tied to the field with `aria-describedby`; a failed submit focuses the first invalid field (first radio for polls).
- The Required checkbox and Strict switch are named by visible labels, so their text is part of the hit area.
- Focus indicators use `ring-border-focus` (2px, 16.67:1 on `surface-primary`); inputs add a focus-visible ring instead of relying on a 1px border change.
- Form controls are 16px below 640px to prevent iOS viewport zoom.
- Input, checkbox, radio, and switch boundaries use `text-tertiary` (#868686) so they meet the 3:1 non-text contrast floor.
- Admin forms and responses render as lists; deleting a form moves focus to the page heading before the row disappears.
- Keyboard and screen-reader paths, 200% zoom, and 320px reflow are verified in the review report’s accessibility pass.

## 7. Feature Lifecycle & Decommissioning

| Stage          | Action                                                                                                                                                  |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Dormant deploy | Flag seeded `DISABLED`; no route, nav, popup, or action work                                                                                            |
| Targeted beta  | Set the flag to `TARGETED` and assign testers in the DevBoard                                                                                           |
| Global GA      | Set the flag to `GLOBAL`                                                                                                                                |
| Decommission   | Set the flag to `DISABLED` (data is retained); remove the nav entry, gate, actions, and finally the Prisma models + migration in a dedicated cleanup PR |

## 8. Verification

```bash
npm run db:generate
npm run db:migrate            # applies submission-invariant and poll migrations
npm run db:seed:flags            # provisions system flags; does not enable them
npm run typecheck:web
npm run test:web
npm run build:web
```

Unit coverage lives beside the code:

- `domain/platform-feedback.rules.test.ts`
- `domain/platform-feedback-cookies.test.ts`
- `data/platform-feedback.repository.test.ts`
- `data/platform-feedback-draft.test.ts`
- `api/platform-feedback-response.actions.test.ts`
- `presentation/platform-feedback-channel.test.ts`
- `presentation/platform-feedback-popup.test.tsx`
- `presentation/feedback-form-editor-dialog.test.tsx`
- `presentation/admin-feedback-view.test.tsx`

## 9. End-to-end tests

The feature has a Playwright suite that exercises the real admin and participant flows in Chromium. It is **local-only** for now; the GitHub Actions workflow is unchanged.

```bash
# One-time browser install
npx playwright install chromium

# Full run: builds shared packages, creates/migrates/seeds the E2E DB,
# starts Next on :3100 with .next-e2e, runs Playwright, restores next-env.d.ts
npm run test:e2e:web

# Focused runs
npm run test:e2e -w @holdmetoit/web -- e2e/platform-feedback/admin.spec.ts
npm run test:e2e -w @holdmetoit/web -- e2e/platform-feedback/journey.spec.ts
npm run test:e2e -w @holdmetoit/web -- e2e/platform-feedback/visual.spec.ts
```

### Harness

- `apps/web/playwright.config.ts` — one Chromium project, one worker, serial shared state, 30s expect timeout.
- `apps/web/e2e/prepare.ts` — creates the disposable `holdmetoit_e2e` database, applies the Prisma schema with `db push --force-reset`, re-adds the two manual `CHECK` constraints, seeds four users (one admin and three participants), database-backed Auth.js sessions, and the `platform_form` flag as `GLOBAL`.
- `apps/web/e2e/global-teardown.ts` — restores `apps/web/next-env.d.ts` from the committed HEAD version.
- `apps/web/e2e/support/` — destructive-DB guard, seed/reset helpers, admin UI helpers, and storage-state paths.

The E2E server runs on `127.0.0.1:3100` with `NEXT_DIST_DIR=.next-e2e`, so it can run alongside the normal `:3000` dev server. It never touches the developer database; every destructive helper refuses to run unless the database name contains `e2e`.

### Coverage

- Admin: empty state, mixed text/poll creation, preview, publish/close/reopen, structure lock after responses, delete/focus return, flag-off redirect and hidden chip.
- Participant: required validation, draft restore, submit, permanent suppression, non-strict dismissal + browser-session return, strict forms blocking X/Escape/outside click and ignoring forged dismissal cookies, flag-off popup suppression.
- Cross-role: admin creates, two participants submit, poll percentages are 50/50, written answers are attributed, poll-only respondents are absent from the written list.
- Responsive: 320px participant popup and admin editor, 16px inputs, 44px poll rows, 200% text zoom.

### Screenshots

`apps/web/e2e/platform-feedback/visual.spec.ts` writes PR-ready screenshots to `test-results/web-e2e/screenshots/`:

- `admin-list.png`
- `admin-editor.png`
- `admin-results.png`
- `participant-popup.png`
- `participant-mobile.png`
- `participant-strict.png`

The PR-description task can copy selected files into `docs/platform-feedback/screenshots/` or upload them to the pull request.
