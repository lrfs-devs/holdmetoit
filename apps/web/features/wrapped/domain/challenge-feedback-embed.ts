import type { DiscordEmbed, DiscordEmbedField } from "@holdmetoit/discord";

export type { DiscordEmbed, DiscordEmbedField };

export interface ChallengeFeedbackReporter {
   userId: string;
   username?: string | null;
   displayName?: string | null;
   discordId?: string | null;
}

export interface DynamicChallengeFeedbackEmbedAnswer {
   prompt: string;
   type: "TEXT" | "CHOICE" | "RATING";
   answerText: string;
   ratingValue?: number;
}

export interface BuildDynamicChallengeFeedbackEmbedInput {
   challengeId: string;
   challengeTitle: string;
   formTitle?: string;
   reporter: ChallengeFeedbackReporter;
   answers: DynamicChallengeFeedbackEmbedAnswer[];
   createdAt?: Date;
   appUrl?: string | null;
}

/**
 * Pure domain function to construct an Obsidian-themed Discord Embed from
 * dynamic Challenge Feedback form answers.
 */
const MAX_EMBED_TEXT_LENGTH = 6000;
const MAX_EMBED_FIELD_NAME_LENGTH = 256;
const MAX_EMBED_FIELD_VALUE_LENGTH = 1024;

export function buildDynamicChallengeFeedbackEmbed(
   input: BuildDynamicChallengeFeedbackEmbedInput
): DiscordEmbed {
   const firstRating = input.answers.find(
      (answer) =>
         answer.type === "RATING" &&
         typeof answer.ratingValue === "number" &&
         answer.ratingValue >= 1
   );
   const color = firstRating?.ratingValue
      ? resolveRatingColor(firstRating.ratingValue)
      : 0x6366f1;
   const reporterText = formatReporterMention(input.reporter);

   const baseUrl = input.appUrl || "https://holdmetoit.com";
   const cleanBaseUrl = baseUrl.replace(/\/+$/, "");
   const challengeUrl = `${cleanBaseUrl}/challenge/${input.challengeId}`;

   const title =
      `💬 ${input.formTitle?.trim() || "Challenge Feedback"} · ${input.challengeTitle}`.slice(
         0,
         256
      );
   const author = { name: "HOLDMETOIT CHALLENGE FEEDBACK" };
   const footer = {
      text: "HoldMeToIt Feedback Engine • Post-Challenge Review",
   };
   let remainingText =
      MAX_EMBED_TEXT_LENGTH -
      title.length -
      author.name.length -
      footer.text.length;
   const fields: DiscordEmbedField[] = [];
   const appendField = (name: string, value: string, inline: boolean) => {
      if (fields.length >= 25 || remainingText < 2) {
         return;
      }

      const boundedName = name.slice(
         0,
         Math.min(MAX_EMBED_FIELD_NAME_LENGTH, remainingText - 1)
      );
      const boundedValue = value.slice(
         0,
         Math.min(
            MAX_EMBED_FIELD_VALUE_LENGTH,
            remainingText - boundedName.length
         )
      );
      if (!boundedName || !boundedValue) {
         return;
      }

      fields.push({ name: boundedName, value: boundedValue, inline });
      remainingText -= boundedName.length + boundedValue.length;
   };

   appendField("👤 Submitter", reporterText, true);
   appendField(
      "🏆 Challenge",
      `[${input.challengeTitle}](${challengeUrl})`,
      true
   );

   for (const answer of input.answers) {
      if (fields.length >= 25 || remainingText < 2) {
         break;
      }

      const trimmed = answer.answerText.trim();
      if (!trimmed && !answer.ratingValue) {
         continue;
      }

      const value =
         answer.type === "RATING" && typeof answer.ratingValue === "number"
            ? formatStarRating(answer.ratingValue)
            : trimmed;

      appendField(
         answer.prompt.trim().slice(0, MAX_EMBED_FIELD_NAME_LENGTH) ||
            "Question",
         value || "—",
         answer.type === "RATING"
      );
   }

   return {
      title,
      color,
      author,
      fields,
      footer,
      timestamp: (input.createdAt ?? new Date()).toISOString(),
   };
}

export interface BuildChallengeFeedbackEmbedInput {
   challengeTitle: string;
   challengeId: string;
   consistency: string;
   fairnessRating: number;
   teamBattleFeedback?: string | null;
   joinReason?: string | null;
   soloIdeas?: string | null;
   trackingPreference?: string | null;
   workSchoolHours?: string | null;
   soloStyle?: string | null;
   soloPunishment?: string | null;
   reporter: ChallengeFeedbackReporter;
   createdAt?: Date;
   appUrl?: string | null;
}

/**
 * Returns a visual star rating representation: e.g. "⭐⭐⭐⭐⭐ (5/5)"
 */
export function formatStarRating(rating: number): string {
   const clamped = Math.max(1, Math.min(5, Math.round(rating)));
   const stars = "⭐".repeat(clamped) + "☆".repeat(5 - clamped);
   return `${stars} (${clamped}/5)`;
}

/**
 * Resolves color based on sentiment/rating.
 */
export function resolveRatingColor(rating: number): number {
   switch (rating) {
      case 5:
         return 0x22c55e; // Obsidian Emerald
      case 4:
         return 0x10b981; // Mint / Teal
      case 3:
         return 0xf59e0b; // Warm Amber
      case 2:
      case 1:
      default:
         return 0xef4444; // Rose / Red
   }
}

/**
 * Formats reporter identity tag for Discord embed.
 */
export function formatReporterMention(
   reporter: ChallengeFeedbackReporter
): string {
   if (reporter.discordId) {
      return `<@${reporter.discordId}>`;
   }
   if (reporter.displayName) {
      return reporter.displayName;
   }
   if (reporter.username) {
      return reporter.username;
   }
   return "Participant";
}

/**
 * Pure domain function to construct an Obsidian-themed Discord Embed for Challenge Feedback.
 */
export function buildChallengeFeedbackEmbed(
   input: BuildChallengeFeedbackEmbedInput
): DiscordEmbed {
   const color = resolveRatingColor(input.fairnessRating);
   const starDisplay = formatStarRating(input.fairnessRating);
   const reporterText = formatReporterMention(input.reporter);

   const baseUrl = input.appUrl || "https://holdmetoit.com";
   const cleanBaseUrl = baseUrl.replace(/\/+$/, "");
   const challengeUrl = `${cleanBaseUrl}/challenge/${input.challengeId}`;

   const fields: DiscordEmbedField[] = [
      {
         name: "👤 Submitter",
         value: reporterText,
         inline: true,
      },
      {
         name: "⚖️ Fairness Rating",
         value: starDisplay,
         inline: true,
      },
      {
         name: "📈 Improved Consistency?",
         value: input.consistency,
         inline: true,
      },
      {
         name: "⚔️ Why Did You Join?",
         value: input.joinReason?.trim() || "—",
         inline: true,
      },
      {
         name: "🏆 Challenge",
         value: `[${input.challengeTitle}](${challengeUrl})`,
         inline: true,
      },
   ];

   if (input.teamBattleFeedback && input.teamBattleFeedback.trim()) {
      fields.push({
         name: "💬 Team Battle Suggestions & Complaints",
         value: input.teamBattleFeedback.trim().slice(0, 1024),
         inline: false,
      });
   }

   if (input.soloIdeas && input.soloIdeas.trim()) {
      fields.push({
         name: "💡 Solo Challenge Ideas & Thoughts",
         value: input.soloIdeas.trim().slice(0, 1024),
         inline: false,
      });
   }

   return {
      title: `💬 Challenge Feedback · ${input.challengeTitle}`,
      color,
      author: {
         name: "HOLDMETOIT CHALLENGE FEEDBACK",
      },
      fields,
      footer: {
         text: "HoldMeToIt Feedback Engine • Post-Challenge Review",
      },
      timestamp: (input.createdAt ?? new Date()).toISOString(),
   };
}
