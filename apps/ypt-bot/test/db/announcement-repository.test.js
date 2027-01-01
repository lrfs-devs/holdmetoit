import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
   announceChallengeEvent,
   buildAnnouncementPayload,
   buildTemplateVars,
   dedupeKeyFor,
   enqueueAnnouncement,
   isCreatedDue,
   isEndedDue,
   isEnrollmentReminderDue,
   isStartedDue,
   isTeamFormationDone,
   resolveTemplate,
   runAnnouncementTick,
} from "../../src/db/announcement-repository.js";

function createLoggerStub() {
   const records = [];
   return {
      records,
      info: (message, meta) => records.push({ level: "info", message, meta }),
      warn: (message, meta) => records.push({ level: "warn", message, meta }),
      error: (message, meta) => records.push({ level: "error", message, meta }),
      child() {
         return this;
      },
   };
}

function createDb({
   templates = [],
   candidates = [],
   participants = [],
   users = [],
} = {}) {
   const state = { enqueued: [] };

   return {
      state,
      announcementTemplate: {
         async findMany() {
            return templates;
         },
      },
      announcementSchedule: {
         async findUnique() {
            return null;
         },
      },
      announcementOutbox: {
         async findMany(args) {
            const keys = args?.where?.dedupeKey?.in ?? [];
            return state.enqueued
               .filter((row) => keys.includes(row.dedupeKey))
               .map((row) => ({ dedupeKey: row.dedupeKey }));
         },
         async createMany(args) {
            const fresh = args.data.filter(
               (row) =>
                  !state.enqueued.some((e) => e.dedupeKey === row.dedupeKey)
            );
            state.enqueued.push(...fresh);
            return { count: fresh.length };
         },
      },
      challenge: {
         async findMany() {
            return candidates;
         },
         async findUnique({ where }) {
            return candidates.find((c) => c.id === where.id) ?? null;
         },
      },
      challengeParticipant: {
         async findMany() {
            return participants;
         },
      },
      user: {
         async findMany() {
            return users;
         },
      },
   };
}

const template = (kind, overrides = {}) => ({
   id: `tpl_${kind}`,
   kind,
   challengeId: null,
   enabled: true,
   channelId: "123456789012345678",
   title: `{challengeTitle} ${kind}`,
   body: "From {startAt} to {endAt}",
   color: "#5865F2",
   ...overrides,
});

describe("announcement payload helpers", () => {
   it("renders template placeholders and keeps unknown ones", () => {
      const payload = buildAnnouncementPayload(template("CHALLENGE_STARTED"), {
         challengeTitle: "Winter Grind",
         startAt: "2026-12-01T00:00:00.000Z",
         endAt: "2026-12-08T00:00:00.000Z",
         typo: undefined,
      });

      assert.equal(payload.version, 1);
      assert.equal(payload.kind, "CHALLENGE_STARTED");
      assert.equal(payload.title, "Winter Grind CHALLENGE_STARTED");
      assert.equal(
         payload.description,
         "From 2026-12-01T00:00:00.000Z to 2026-12-08T00:00:00.000Z"
      );
      assert.deepEqual(Object.keys(payload).sort(), [
         "description",
         "kind",
         "title",
         "version",
      ]);
   });

   it("leaves unknown placeholders untouched", () => {
      const payload = buildAnnouncementPayload(
         {
            kind: "CHALLENGE_STARTED",
            title: "{missing}",
            body: "{alsoMissing}",
         },
         {}
      );
      assert.equal(payload.title, "{missing}");
      assert.equal(payload.description, "{alsoMissing}");
   });

   it("builds vars with TBD fallbacks", () => {
      const vars = buildTemplateVars({ title: "Sprint" });
      assert.equal(vars.challengeTitle, "Sprint");
      assert.equal(vars.startAt, "TBD");
      assert.equal(vars.endAt, "TBD");
      assert.equal(vars.challengeFormat, "CHALLENGE");
   });

   it("maps challenge formats to short announcement labels", () => {
      assert.equal(
         buildTemplateVars({ format: "DUOS" }).challengeFormat,
         "DUO"
      );
      assert.equal(
         buildTemplateVars({ format: "SOLOS" }).challengeFormat,
         "SOLO"
      );
      assert.equal(
         buildTemplateVars({ format: "TEAM_VS_TEAM" }).challengeFormat,
         "TEAM"
      );
   });

   it("uses stable dedupe prefixes", () => {
      assert.equal(dedupeKeyFor("CHALLENGE_CREATED", "c1"), "created:c1");
      assert.equal(dedupeKeyFor("TEAM_FORMATION_DONE", "c1"), "teamformed:c1");
      assert.equal(dedupeKeyFor("CHALLENGE_STARTED", "c1"), "started:c1");
      assert.equal(dedupeKeyFor("CHALLENGE_ENDED", "c1"), "ended:c1");
      assert.equal(dedupeKeyFor("ENROLLMENT_REMINDER", "c1"), "enrollment:c1");
   });
});

describe("enrollment reminder due checks", () => {
   const challenge = {
      id: "c1",
      startAt: new Date("2026-12-09T10:00:00.000Z"),
   };

   it("fires within the configured lead window before start", () => {
      const settings = { enrollmentReminderLeadHours: 12 };
      assert.equal(
         isEnrollmentReminderDue(
            challenge,
            settings,
            new Date("2026-12-08T21:59:59.000Z")
         ),
         false
      );
      assert.equal(
         isEnrollmentReminderDue(
            challenge,
            settings,
            new Date("2026-12-08T22:00:00.000Z")
         ),
         true
      );
      assert.equal(
         isEnrollmentReminderDue(
            challenge,
            settings,
            new Date("2026-12-09T09:59:59.000Z")
         ),
         true
      );
      assert.equal(
         isEnrollmentReminderDue(
            challenge,
            settings,
            new Date("2026-12-09T10:00:00.000Z")
         ),
         false
      );
   });

   it("honors custom lead hours and ignores locked challenges", () => {
      assert.equal(
         isEnrollmentReminderDue(
            challenge,
            { enrollmentReminderLeadHours: 2 },
            new Date("2026-12-09T07:00:00.000Z")
         ),
         false
      );
      assert.equal(
         isEnrollmentReminderDue(
            challenge,
            { enrollmentReminderLeadHours: 2 },
            new Date("2026-12-09T08:30:00.000Z")
         ),
         true
      );
      assert.equal(
         isEnrollmentReminderDue(
            {
               ...challenge,
               resultsLockedAt: new Date("2026-12-09T07:00:00.000Z"),
            },
            { enrollmentReminderLeadHours: 12 },
            new Date("2026-12-09T01:00:00.000Z")
         ),
         false
      );
   });
});

describe("due checks", () => {
   const now = new Date("2026-12-09T12:00:00.000Z");
   const challenge = {
      id: "c1",
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      startAt: new Date("2026-12-09T10:00:00.000Z"),
      endAt: new Date("2026-12-16T10:00:00.000Z"),
   };

   it("starts due when startAt has passed", () => {
      assert.equal(isStartedDue(challenge, null, now), true);
      assert.equal(
         isStartedDue(challenge, null, new Date("2026-12-09T09:59:59.000Z")),
         false
      );
   });

   it("honors the started offset (early reminder)", () => {
      const schedule = { startedOffsetSec: -3600 };
      assert.equal(
         isStartedDue(
            challenge,
            schedule,
            new Date("2026-12-09T09:30:00.000Z")
         ),
         true
      );
   });

   it("ends due only after endAt", () => {
      assert.equal(isEndedDue(challenge, null, now), false);
      assert.equal(
         isEndedDue(challenge, null, new Date("2026-12-16T10:00:01.000Z")),
         true
      );
   });

   it("created due immediately unless a lead delay is set", () => {
      assert.equal(isCreatedDue(challenge, null, now), true);
      assert.equal(
         isCreatedDue(
            challenge,
            { createdLeadSec: 3600 },
            new Date("2026-12-01T00:30:00.000Z")
         ),
         false
      );
   });
});

describe("isTeamFormationDone", () => {
   it("is false for solos", () => {
      assert.equal(
         isTeamFormationDone({ format: "SOLOS" }, [{ teamId: "t1" }]),
         false
      );
   });

   it("requires every active participant to have a team", () => {
      const challenge = { format: "TEAM_VS_TEAM" };
      assert.equal(
         isTeamFormationDone(challenge, [
            { teamId: "t1", isWithdrawn: false },
            { teamId: null, isWithdrawn: false },
         ]),
         false
      );
      assert.equal(
         isTeamFormationDone(challenge, [
            { teamId: "t1", isWithdrawn: false },
            { teamId: "t2", isWithdrawn: true },
         ]),
         true
      );
   });

   it("never fires for an empty roster", () => {
      assert.equal(isTeamFormationDone({ format: "DUOS" }, []), false);
   });
});

describe("resolveTemplate", () => {
   it("prefers the challenge override over the global default", async () => {
      const db = createDb({
         templates: [
            template("CHALLENGE_STARTED", { id: "global" }),
            template("CHALLENGE_STARTED", {
               id: "override",
               challengeId: "c1",
            }),
         ],
      });

      const row = await resolveTemplate("CHALLENGE_STARTED", "c1", { db });
      assert.equal(row.id, "override");
   });

   it("returns null when the template is disabled", async () => {
      const db = createDb({
         templates: [template("CHALLENGE_STARTED", { enabled: false })],
      });
      assert.equal(
         await resolveTemplate("CHALLENGE_STARTED", "c1", { db }),
         null
      );
   });

   it("falls back to built-in default copy when no template row exists", async () => {
      const db = createDb({ templates: [] });
      const row = await resolveTemplate("CHALLENGE_STARTED", "c1", { db });
      assert.ok(row);
      assert.equal(row.kind, "CHALLENGE_STARTED");
      assert.equal(row.title, "{CHALLENGE_NAME} Is Live");
      assert.ok(row.body.includes("Key rules"));
   });

   it("prefers a format-specific template over the shared one", async () => {
      const db = createDb({
         templates: [
            template("CHALLENGE_CREATED", { id: "shared" }),
            template("CHALLENGE_CREATED", { id: "duo", format: "DUOS" }),
         ],
      });

      const duo = await resolveTemplate("CHALLENGE_CREATED", null, {
         db,
         format: "DUOS",
      });
      const solo = await resolveTemplate("CHALLENGE_CREATED", null, {
         db,
         format: "SOLOS",
      });
      const team = await resolveTemplate("CHALLENGE_CREATED", null, {
         db,
         format: "TEAM_VS_TEAM",
      });

      assert.equal(duo.id, "duo");
      assert.equal(solo.id, "shared");
      assert.equal(team.id, "shared");
   });

   it("treats enrollment reminders as format-independent", async () => {
      const db = createDb({
         templates: [
            template("ENROLLMENT_REMINDER", { id: "shared" }),
            template("ENROLLMENT_REMINDER", {
               id: "solos",
               format: "SOLOS",
            }),
         ],
      });

      const row = await resolveTemplate("ENROLLMENT_REMINDER", null, {
         db,
         format: "SOLOS",
      });
      assert.equal(row.id, "shared");
   });
});

describe("announceChallengeEvent channel precedence", () => {
   it("prefers the template channel override over the provided default channel", async () => {
      const db = createDb({
         templates: [
            template("CHALLENGE_ENDED", {
               channelId: "999999999999999999",
            }),
         ],
      });

      const count = await announceChallengeEvent(
         {
            kind: "CHALLENGE_ENDED",
            challenge: { id: "c1", format: "SOLOS" },
            vars: { challengeTitle: "Winter Grind" },
            dedupeKey: "ended:c1",
            channelId: "111111111111111111",
         },
         { db, log: createLoggerStub() }
      );

      assert.equal(count, 1);
      assert.equal(db.state.enqueued[0].channelId, "999999999999999999");
   });
});

describe("enqueueAnnouncement", () => {
   it("is idempotent on dedupeKey", async () => {
      const db = createDb();
      const log = createLoggerStub();
      const entry = {
         kind: "CHALLENGE_STARTED",
         challengeId: "c1",
         channelId: "123",
         payload: {
            version: 1,
            kind: "CHALLENGE_STARTED",
            title: "t",
            description: "d",
         },
         dedupeKey: "started:c1",
      };

      assert.equal(await enqueueAnnouncement(entry, { db, log }), 1);
      assert.equal(await enqueueAnnouncement(entry, { db, log }), 0);
      assert.equal(db.state.enqueued.length, 1);
   });

   it("skips without a channel and logs", async () => {
      const db = createDb();
      const log = createLoggerStub();
      const count = await enqueueAnnouncement(
         {
            kind: "CHALLENGE_STARTED",
            channelId: null,
            payload: {},
            dedupeKey: "k",
         },
         { db, log }
      );
      assert.equal(count, 0);
      assert.ok(log.records.some((r) => r.message === "announcement_skipped"));
   });

   it("never throws when the outbox write fails", async () => {
      const db = createDb();
      db.announcementOutbox.createMany = async () => {
         throw new Error("db down");
      };
      const log = createLoggerStub();
      const count = await enqueueAnnouncement(
         {
            kind: "CHALLENGE_STARTED",
            channelId: "1",
            payload: {},
            dedupeKey: "k",
         },
         { db, log }
      );
      assert.equal(count, 0);
      assert.ok(
         log.records.some((r) => r.message === "announcement_enqueue_failed")
      );
   });
});

describe("runAnnouncementTick", () => {
   const now = new Date("2026-12-09T12:00:00.000Z");
   const challenge = {
      id: "c1",
      title: "Winter Grind",
      format: "TEAM_VS_TEAM",
      createdAt: new Date("2026-12-01T00:00:00.000Z"),
      startAt: new Date("2026-12-09T10:00:00.000Z"),
      endAt: new Date("2026-12-16T10:00:00.000Z"),
   };

   it("enqueues each due kind once and skips repeats", async () => {
      const db = createDb({
         templates: [
            template("CHALLENGE_CREATED"),
            template("CHALLENGE_STARTED"),
            template("CHALLENGE_ENDED"),
            template("TEAM_FORMATION_DONE"),
         ],
         candidates: [challenge],
         participants: [{ teamId: "t1", isWithdrawn: false }],
      });
      const log = createLoggerStub();
      const settings = {
         announcementsEnabled: true,
         announcementChannelId: "123",
      };

      const first = await runAnnouncementTick({
         now,
         settings,
         deps: { db, log },
      });
      assert.equal(first.enqueued, 3); // created, started, team formation (not ended)

      const second = await runAnnouncementTick({
         now,
         settings,
         deps: { db, log },
      });
      assert.equal(second.enqueued, 0);
   });

   it("skips entirely when announcements are disabled", async () => {
      const db = createDb({ candidates: [challenge] });
      const log = createLoggerStub();
      const result = await runAnnouncementTick({
         now,
         settings: { announcementsEnabled: false },
         deps: { db, log },
      });
      assert.deepEqual(result, {
         skipped: true,
         reason: "disabled",
         enqueued: 0,
      });
      assert.equal(db.state.enqueued.length, 0);
   });

   it("enqueues the missing-enrollment reminder with user mentions", async () => {
      const reminderNow = new Date("2026-12-09T07:00:00.000Z");
      const upcoming = {
         id: "c2",
         title: "Upcoming Sprint",
         format: "SOLOS",
         createdAt: new Date("2026-12-09T09:00:00.000Z"), // not created-due yet
         startAt: new Date("2026-12-09T10:00:00.000Z"),
         endAt: new Date("2026-12-16T10:00:00.000Z"),
      };
      const db = createDb({
         candidates: [upcoming],
         participants: [{ userId: "u1", teamId: null, isWithdrawn: false }],
         users: [
            { discordId: "111111111111111111", displayName: "Alice" },
            { discordId: "222222222222222222", displayName: "Bob" },
         ],
      });
      const log = createLoggerStub();
      const settings = {
         announcementsEnabled: true,
         announcementChannelId: "123",
         enrollmentReminderLeadHours: 12,
      };

      const result = await runAnnouncementTick({
         now: reminderNow,
         settings,
         deps: { db, log },
      });

      assert.equal(result.enqueued, 1);
      const row = db.state.enqueued.find(
         (entry) => entry.kind === "ENROLLMENT_REMINDER"
      );
      assert.ok(row);
      assert.equal(row.dedupeKey, "enrollment:c2");
      assert.ok(row.payload.title.includes("<@111111111111111111>"));
      assert.ok(row.payload.title.includes("<@222222222222222222>"));
      assert.ok(
         row.payload.description.includes(
            "You aren't enrolled on HoldMeToIt yet"
         )
      );
   });

   it("prefers the template channel override over the default channel", async () => {
      const db = createDb({
         templates: [
            template("CHALLENGE_CREATED", {
               channelId: "999999999999999999",
            }),
         ],
         candidates: [challenge],
      });
      const log = createLoggerStub();

      await runAnnouncementTick({
         now,
         settings: {
            announcementsEnabled: true,
            announcementChannelId: "111111111111111111",
         },
         deps: { db, log },
      });

      const created = db.state.enqueued.find(
         (entry) => entry.kind === "CHALLENGE_CREATED"
      );
      assert.ok(created);
      assert.equal(created.channelId, "999999999999999999");
   });

   it("skips the enrollment reminder when everyone is enrolled", async () => {
      const reminderNow = new Date("2026-12-09T07:00:00.000Z");
      const upcoming = {
         id: "c3",
         title: "Upcoming Sprint",
         format: "SOLOS",
         createdAt: new Date("2026-12-09T09:00:00.000Z"),
         startAt: new Date("2026-12-09T10:00:00.000Z"),
         endAt: new Date("2026-12-16T10:00:00.000Z"),
      };
      const db = createDb({
         candidates: [upcoming],
         participants: [{ userId: "u1", teamId: null, isWithdrawn: false }],
         users: [],
      });
      const log = createLoggerStub();

      const result = await runAnnouncementTick({
         now: reminderNow,
         settings: {
            announcementsEnabled: true,
            announcementChannelId: "123",
            enrollmentReminderLeadHours: 12,
         },
         deps: { db, log },
      });

      assert.equal(result.enqueued, 0);
      assert.equal(db.state.enqueued.length, 0);
   });
});
