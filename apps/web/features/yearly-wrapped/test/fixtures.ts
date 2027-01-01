import type {
   EventInput,
   ParticipantInput,
   StudyLog,
} from "../domain/annual.types";
import { edition2026 } from "../domain/edition";

export const HOUR = 3600;
export const config = edition2026("2026-01-01", 14 * HOUR);
export const ownerProfile = {
   displayName: "दीया · 光 " + "Long name ".repeat(12),
   image: null,
};

export function log(date: string, seconds: number, isLeave = false): StudyLog {
   const createdAt = date + "T10:00:00.000Z";
   return { date, seconds, isLeave, createdAt, updatedAt: createdAt };
}
export function participant(
   memberRef: string,
   logs: StudyLog[] = [],
   fields: Partial<ParticipantInput> = {}
): ParticipantInput {
   return {
      memberRef,
      enrolledAt: "2026-12-08T00:00:00.000Z",
      teamId: null,
      targetSeconds: 0,
      isWithdrawn: false,
      withdrawalAt: null,
      excused: false,
      punishment: null,
      tasksAtLock: null,
      logs,
      ...fields,
   };
}
export function event(
   key: string,
   participants: ParticipantInput[],
   fields: Partial<EventInput> = {}
): EventInput {
   return {
      key,
      title: "Study · पढ़ाई · " + key,
      format: "SOLOS",
      startAt: "2026-12-08T00:00:00.000Z",
      endAt: "2026-12-11T15:00:00.000Z",
      isDeleted: false,
      rosterVerifiedAtLock: true,
      teamIds: [],
      lockedAt: null,
      lockedDailyCap: null,
      capAtTarget: null,
      participants,
      ...fields,
   };
}
export const settled = {
   lockedAt: "2026-12-11T16:00:00.000Z",
   lockedDailyCap: 14 * HOUR,
   capAtTarget: true,
};

export function overlap() {
   return [
      event("smaller", [participant("A", [log("2026-12-08", 3 * HOUR)])]),
      event("larger", [
         participant("A", [
            log("2026-12-08", 5 * HOUR),
            log("2026-12-09", 16 * HOUR),
            log("2026-12-10", 0, true),
            log("2026-12-11", 1),
         ]),
         participant("B", [log("2026-12-09", 2 * HOUR)]),
         participant("C", [log("2026-12-10", HOUR)]),
      ]),
   ];
}
export function comeback(lastHours = 5) {
   return event(
      "recovery",
      [
         participant(
            "A",
            [1, 2, 4, lastHours].map((h, i) =>
               log("2026-12-" + String(8 + i).padStart(2, "0"), h * HOUR)
            ),
            { targetSeconds: 12 * HOUR }
         ),
      ],
      settled
   );
}
export const empty = () => event("empty", [participant("A")]);
export const oneDay = () =>
   event("short", [
      participant("A", [log("2026-12-11", 1020)], {
         enrolledAt: "2026-12-11T00:00:00.000Z",
      }),
   ]);

export function tiedTeams(key = "teams") {
   return event(
      key,
      [
         participant("A", [log("2026-12-08", 7 * HOUR)], {
            teamId: "red",
            targetSeconds: 6 * HOUR,
            punishment: { pardoned: true },
         }),
         participant("B", [log("2026-12-08", 4 * HOUR)], { teamId: "red" }),
         participant("C", [log("2026-12-08", 10 * HOUR)], { teamId: "blue" }),
         participant("D", [], { teamId: null }),
      ],
      { ...settled, format: "TEAM_VS_TEAM", teamIds: ["red", "blue"] }
   );
}
export function repeatedPartners() {
   return [tiedTeams("two"), tiedTeams("one")];
}
export function longHistory() {
   return Array.from({ length: 6 }, (_, i) => {
      const date = "2026-" + String(i + 1).padStart(2, "0");
      const startAt = date + "-01T00:00:00.000Z";
      const endAt = date + "-03T00:00:00.000Z";
      return event(
         "event-" + i,
         [
            participant("A", [log(date + "-01", (i < 3 ? 6 : 8) * HOUR)], {
               enrolledAt: startAt,
            }),
         ],
         { ...settled, startAt, endAt, lockedAt: endAt }
      );
   });
}
