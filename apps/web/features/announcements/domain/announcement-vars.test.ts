import { describe, expect, it } from "vitest";
import {
   buildAnnouncementAllowedMentions,
   buildAnnouncementMessages,
   buildAnnouncementVars,
   isKnownAnnouncementPlaceholder,
   isTeamFormationDone,
   renderAnnouncementTemplate,
   splitAnnouncementContent,
   type AnnouncementKind,
} from "@holdmetoit/discord/announcement";
import {
   ANNOUNCEMENT_FORMATS,
   ANNOUNCEMENT_KIND_META,
   getDefaultAnnouncementTemplate,
} from "./announcement-templates";

function extractPlaceholders(text: string): string[] {
   return [...text.matchAll(/\{(\w+)\}/g)].map((match) => match[1]!);
}

const baseChallenge = {
   id: "chal_1",
   title: "Winter Grind",
   startAt: new Date("2026-11-16T05:00:00.000Z"),
   endAt: new Date("2026-11-22T05:00:00.000Z"),
   hostId: "host_1",
};

const settings = { maxSessionHours: 4, maxDailyHours: 14, minWeeklyHours: 21 };

const teamParticipants = [
   {
      userId: "u1",
      discordId: "100000000000000001",
      displayName: "Alice",
      teamId: "t1",
      targetSeconds: 35 * 3600,
      scoredSeconds: 40 * 3600,
      status: "NORMAL",
   },
   {
      userId: "u2",
      discordId: "100000000000000002",
      displayName: "Bob",
      teamId: "t1",
      targetSeconds: 35 * 3600,
      scoredSeconds: 30 * 3600,
      status: "PUNISHED",
   },
   {
      userId: "u3",
      discordId: "100000000000000003",
      displayName: "Cara",
      teamId: "t2",
      targetSeconds: 35 * 3600,
      scoredSeconds: 32 * 3600,
      status: "PUNISHED",
   },
];

const teams = [
   {
      id: "t1",
      name: "Team Elves",
      iconEmoji: "🎄",
      discordRoleId: "111111111111111111",
      sortOrder: 0,
   },
   {
      id: "t2",
      name: "Team Reindeers",
      iconEmoji: "🦌",
      discordRoleId: "222222222222222222",
      sortOrder: 1,
   },
];

describe("announcement placeholder catalog", () => {
   it("registers every placeholder used by every default template", () => {
      const formats = [
         null,
         ...ANNOUNCEMENT_FORMATS.map((format) => format.value),
      ];

      for (const { kind } of ANNOUNCEMENT_KIND_META) {
         for (const format of formats) {
            const template = getDefaultAnnouncementTemplate(
               kind,
               format as (typeof ANNOUNCEMENT_FORMATS)[number]["value"] | null
            );
            const tokens = [
               ...extractPlaceholders(template.title),
               ...extractPlaceholders(template.body),
            ];
            for (const token of tokens) {
               expect(
                  isKnownAnnouncementPlaceholder(token),
                  `${kind}/${format ?? "ALL"}: {%${token}}`
               ).toBe(true);
            }
         }
      }
   });

   it("renders every default template with no unresolved placeholders", () => {
      const kinds: AnnouncementKind[] = [
         "CHALLENGE_CREATED",
         "TEAM_FORMATION_DONE",
         "CHALLENGE_STARTED",
         "CHALLENGE_ENDED",
      ];
      const formats = [
         null,
         ...ANNOUNCEMENT_FORMATS.map((format) => format.value),
      ];

      for (const kind of kinds) {
         for (const format of formats) {
            const challengeFormat = format ?? "TEAM_VS_TEAM";
            const vars = buildAnnouncementVars({
               kind,
               challenge: { ...baseChallenge, format: challengeFormat },
               teams,
               participants: teamParticipants,
               settings,
            });
            const template = getDefaultAnnouncementTemplate(
               kind,
               format as (typeof ANNOUNCEMENT_FORMATS)[number]["value"] | null
            );
            const rendered = `${renderAnnouncementTemplate(template.title, vars)}\n${renderAnnouncementTemplate(template.body, vars)}`;
            const leftovers = extractPlaceholders(rendered);
            expect(
               leftovers,
               `${kind}/${format ?? "ALL"} left unresolved`
            ).toEqual([]);
         }
      }
   });

   it("does not include removed role placeholders in default templates", () => {
      const removedTokens = [
         "{PING_ROLE}",
         "{PARTICIPANT_ROLE}",
         "{REWARD_ROLE}",
         "{WINNER_ROLE}",
         "{LOSER_ROLE}",
      ];
      for (const { kind } of ANNOUNCEMENT_KIND_META) {
         for (const format of [
            null,
            ...ANNOUNCEMENT_FORMATS.map((item) => item.value),
         ]) {
            const template = getDefaultAnnouncementTemplate(
               kind,
               format as (typeof ANNOUNCEMENT_FORMATS)[number]["value"] | null
            );
            for (const token of removedTokens) {
               expect(template.title).not.toContain(token);
               expect(template.body).not.toContain(token);
            }
         }
      }
   });

   it("hardcodes the YPT group link in default templates instead of a placeholder", () => {
      for (const { kind } of ANNOUNCEMENT_KIND_META) {
         const template = getDefaultAnnouncementTemplate(kind, null);
         expect(template.body).not.toContain("{YPT_LINK}");
      }

      expect(
         getDefaultAnnouncementTemplate("CHALLENGE_CREATED", "SOLOS").body
      ).toContain(
         "https://link.yeolpumta.com/P3R5cGU9Z3JvdXBJbnZpdGUmaWQ9NzM5MzQ3Nw=="
      );
      expect(
         getDefaultAnnouncementTemplate("CHALLENGE_STARTED", "DUOS").body
      ).toContain(
         "https://link.yeolpumta.com/P3R5cGU9Z3JvdXBJbnZpdGUmaWQ9NzM5MzQ3Nw=="
      );
   });

   it("computes the requested core variables for TEAM_VS_TEAM", () => {
      const vars = buildAnnouncementVars({
         kind: "CHALLENGE_ENDED",
         challenge: { ...baseChallenge, format: "TEAM_VS_TEAM" },
         teams,
         participants: teamParticipants,
         settings,
      });

      expect(vars.challengeUrl).toBe(
         "https://holdmetoit.vercel.app/challenge/chal_1"
      );
      expect(vars.ACC_CHAT).toBe("<#1503063552603193403>");
      expect(vars.WEEKLY_TODO_CHANNEL).toBe("<#1503063279423979551>");
      expect(vars.DAILY_TODO_CHANNEL).toBe("<#1256647668739080305>");
      expect(vars.HMTI_URL).toBeUndefined();
      expect(vars.YPT_LINK).toBeUndefined();
      expect(vars.yptLink).toBeUndefined();
      expect(vars.FORM_LINK).toBeUndefined();
      expect(vars.DISCORD_EVENT_LINK).toBeUndefined();
      expect(vars.GLORY_GARDEN).toBeUndefined();
      expect(vars.REFLECTION_THREAD).toBeUndefined();
      expect(vars.STAKES_LINE).toBeUndefined();
      expect(vars.PUNISHMENT_PREVIEW_LINE).toBeUndefined();
      expect(vars.RESULTS_STAKES_BLOCK).toBeUndefined();
      expect(vars.CONSISTENCY_SHOUTOUT).toBeUndefined();
      expect(vars.MOVIE_NIGHT_LINE).toBeUndefined();
      expect(vars.EMOJI_OR_NAME_STEP).toBeUndefined();
      expect(vars.PING_ROLE).toBeUndefined();
      expect(vars.PARTICIPANT_ROLE).toBeUndefined();
      expect(vars.REWARD_ROLE).toBeUndefined();
      expect(vars.WINNER_ROLE).toBeUndefined();
      expect(vars.LOSER_ROLE).toBeUndefined();
      expect(vars.pingRole).toBeUndefined();
      expect(vars.participantRole).toBeUndefined();
      expect(vars.rewardRole).toBeUndefined();
      expect(vars.winnerRole).toBeUndefined();
      expect(vars.loserRole).toBeUndefined();
      expect(vars.durationDays).toBe("6");
      expect(vars.maxSessionHours).toBe("4");
      expect(vars.maxDailyHours).toBe("14");
      expect(vars.minWeeklyHours).toBe("");
      expect(vars.teamMentions).toBe(
         "<@&111111111111111111> <@&222222222222222222>"
      );
      expect(vars.TEAM_1_NAME).toBe("Team Elves");
      expect(vars.TEAM_1_ROLE).toBe("<@&111111111111111111>");
      expect(vars.TEAM_1_COUNT).toBe("2");
      expect(vars.TEAM_1_TOTAL).toBe("70h");
      expect(vars.TEAM_1_MEMBERS).toBe(
         "<@100000000000000001>, <@100000000000000002>"
      );
      expect(vars.rosterBlock).toContain("Team Elves");
      expect(vars.rosterBlock).toContain("• <@100000000000000001> - 35h");
      expect(vars.rosterBlock).toContain("Total: 70h");
      expect(vars.winnerName).toBe("Team Elves");
      expect(vars.WINNER_NAME).toBe("Team Elves");
      expect(vars.WINNER_TOTAL).toBe("70h");
      expect(vars.RUNNER_UP_TOTAL).toBe("32h");
      expect(vars.winMargin).toBe("38h");
      expect(vars.MARGIN).toBe("38h");
      expect(vars.standingsBlock).toContain("1. 🎄 Team Elves - 70h");
      expect(vars.standingsBlock).toContain("2. 🦌 Team Reindeers - 32h");
      expect(vars.topOverall).toContain("1. <@100000000000000001> - 40h");
      expect(vars.topByTeam).toContain("Team Elves");
      expect(vars.T1_TOP_1).toBe("1. <@100000000000000001> - 40h");
      expect(vars.incompleteUsers).toBe(
         "<@100000000000000002> <@100000000000000003>"
      );
      expect(vars.INCOMPLETE_LIST).toBe(vars.incompleteUsers);
      expect(vars.PUNISHMENT_LIST).toBe(vars.incompleteUsers);
   });

   it("computes DUOS averages and slots", () => {
      const duoTeams = [
         { id: "d1", name: "Study Snakes", iconEmoji: "🐍", sortOrder: 0 },
         { id: "d2", name: "Book Bees", iconEmoji: "🐝", sortOrder: 1 },
      ];
      const duoParticipants = [
         {
            userId: "u1",
            discordId: "100000000000000001",
            displayName: "Alice",
            teamId: "d1",
            targetSeconds: 30 * 3600,
            scoredSeconds: 40 * 3600,
            status: "NORMAL",
         },
         {
            userId: "u2",
            discordId: "100000000000000002",
            displayName: "Bob",
            teamId: "d1",
            targetSeconds: 30 * 3600,
            scoredSeconds: 20 * 3600,
            status: "NORMAL",
         },
         {
            userId: "u3",
            discordId: "100000000000000003",
            displayName: "Cara",
            teamId: "d2",
            targetSeconds: 30 * 3600,
            scoredSeconds: 25 * 3600,
            status: "PUNISHED",
         },
         {
            userId: "u4",
            discordId: "100000000000000004",
            displayName: "Dan",
            teamId: "d2",
            targetSeconds: 30 * 3600,
            scoredSeconds: 25 * 3600,
            status: "NORMAL",
         },
      ];

      const vars = buildAnnouncementVars({
         kind: "CHALLENGE_ENDED",
         challenge: { ...baseChallenge, format: "DUOS" },
         teams: duoTeams,
         participants: duoParticipants,
         settings,
      });

      expect(vars.minWeeklyHours).toBe("");
      expect(vars.DUO_1_NAME).toBe("Study Snakes");
      expect(vars.DUO_1_AVG).toBe("30h");
      expect(vars.DUO_1_MEMBERS).toBe(
         "<@100000000000000001> & <@100000000000000002>"
      );
      expect(vars.standingsBlock).toContain("1. 🐍 Study Snakes - 30h avg");
      expect(vars.DUO_2_NAME).toBe("Book Bees");
      expect(vars.DUO_2_AVG).toBe("25h");
      expect(vars.winnerName).toBe("Study Snakes");
      expect(vars.winMargin).toBe("5h");
      expect(vars.rosterBlock).toContain("Avg target: 30h");
   });

   it("computes SOLOS variables and minimum weekly hours", () => {
      const soloParticipants = [
         {
            userId: "u1",
            discordId: "100000000000000001",
            displayName: "Alice",
            teamId: null,
            targetSeconds: 35 * 3600,
            scoredSeconds: 40 * 3600,
            status: "NORMAL",
         },
         {
            userId: "u2",
            discordId: "100000000000000002",
            displayName: "Bob",
            teamId: null,
            targetSeconds: 35 * 3600,
            scoredSeconds: 30 * 3600,
            status: "PUNISHED",
         },
      ];

      const vars = buildAnnouncementVars({
         kind: "CHALLENGE_ENDED",
         challenge: { ...baseChallenge, format: "SOLOS" },
         participants: soloParticipants,
         settings,
      });

      expect(vars.minWeeklyHours).toBe("21");
      expect(vars.MIN_WEEKLY_HRS).toBe("21");
      expect(vars.winnerName).toBe("<@100000000000000001>");
      expect(vars.WINNER_TOTAL).toBe("40h");
      expect(vars.winMargin).toBe("10h");
      expect(vars.standingsBlock).toContain("1. <@100000000000000001> - 40h");
      expect(vars.TOP_1_USER).toBe("<@100000000000000001>");
      expect(vars.TOP_1_HRS).toBe("40h");
      expect(vars.TOP_2_USER).toBe("<@100000000000000002>");
      expect(vars.TOP_2_HRS).toBe("30h");
      expect(vars.incompleteUsers).toBe("<@100000000000000002>");
      expect(vars.PARTICIPANTS_LIST).toBe(vars.rosterBlock);
   });
});

describe("announcement splitting & mentions", () => {
   it("splits long content into <=2000 char messages without losing markers", () => {
      const content = Array.from(
         { length: 40 },
         (_, index) => `Paragraph ${index + 1}: ${"study hard ".repeat(10)}`
      ).join("\n\n");

      const parts = splitAnnouncementContent(content);

      expect(parts.length).toBeGreaterThan(1);
      for (const part of parts) {
         expect(part.length).toBeLessThanOrEqual(2000);
      }
      const joined = parts.join("\n\n");
      expect(joined).toContain("Paragraph 1:");
      expect(joined).toContain("Paragraph 40:");
   });

   it("never splits inside a mention token", () => {
      const mention = "<@123456789012345678>";
      const content = `${"a".repeat(1975)} ${mention} tail`;
      const parts = splitAnnouncementContent(content);
      for (const part of parts) {
         if (part.includes("123456789012345678")) {
            expect(part).toContain(mention);
         }
      }
   });

   it("allows only referenced users and roles, never everyone", () => {
      const allowed = buildAnnouncementAllowedMentions(
         "Ping <@&111111111111111111> and <@222222222222222222> <@!333333333333333333> @everyone"
      );
      expect(allowed).toEqual({
         parse: [],
         roles: ["111111111111111111"],
         users: ["222222222222222222", "333333333333333333"],
      });
   });

   it("builds multiple messages for long payloads", () => {
      const messages = buildAnnouncementMessages({
         version: 1,
         kind: "CHALLENGE_ENDED",
         title: "Challenge ended",
         description: Array.from(
            { length: 40 },
            (_, index) => `Line ${index + 1}: ${"result ".repeat(15)}`
         ).join("\n\n"),
      });
      expect(messages.length).toBeGreaterThan(1);
      expect(messages.every((message) => message.length <= 2000)).toBe(true);
   });
});

describe("isTeamFormationDone", () => {
   it("requires a team format, active participants and full assignment", () => {
      expect(isTeamFormationDone({ format: "SOLOS" }, [{ teamId: "t1" }])).toBe(
         false
      );
      expect(isTeamFormationDone({ format: null }, [{ teamId: "t1" }])).toBe(
         false
      );
      expect(isTeamFormationDone({ format: "TEAM_VS_TEAM" }, [])).toBe(false);
      expect(
         isTeamFormationDone({ format: "DUOS" }, [
            { teamId: "t1" },
            { teamId: null },
         ])
      ).toBe(false);
      expect(
         isTeamFormationDone({ format: "DUOS" }, [
            { teamId: "t1" },
            { teamId: null, isWithdrawn: true },
         ])
      ).toBe(true);
   });
});
