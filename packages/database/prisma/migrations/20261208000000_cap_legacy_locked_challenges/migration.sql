-- Backfill & re-settle legacy locked challenges that predate
-- Challenge.lockedCapChallengeHoursAtTarget so team standings, winners,
-- ChallengeParticipant.status, and PunishmentRecord rows reflect the
-- active capChallengeHoursAtTarget rule (default: true).
-- Preserves isWithdrawn, EXCUSED, PunishmentRecord.isPardoned, Wrapped/feedback
-- flags, and already-settled coin balances.

DO $$
DECLARE
   v_cap_at_target BOOLEAN;
   v_default_max_daily INTEGER;
   v_chal RECORD;
   v_max_daily INTEGER;
   v_winning_team_ids TEXT[];
   v_saved_ids TEXT[];
   v_punished_ids TEXT[];
BEGIN
   SELECT COALESCE("capChallengeHoursAtTarget", true),
          COALESCE("maxCountedDailyStudySeconds", 50400)
   INTO v_cap_at_target, v_default_max_daily
   FROM "YptCronSettings"
   WHERE "id" = 'default';

   IF NOT FOUND THEN
      v_cap_at_target := true;
      v_default_max_daily := 50400;
   END IF;

   FOR v_chal IN
      SELECT "id", "format", "lockedMaxCountedDailyStudySeconds"
      FROM "Challenge"
      WHERE "isDeleted" = false
        AND "resultsLockedAt" IS NOT NULL
        AND "lockedCapChallengeHoursAtTarget" IS NULL
      FOR UPDATE
   LOOP
      v_max_daily := LEAST(
         86400,
         GREATEST(0, COALESCE(v_chal."lockedMaxCountedDailyStudySeconds", v_default_max_daily, 50400))
      );

      WITH team_scores AS (
         SELECT
            t."id" AS team_id,
            COALESCE(SUM(
               CASE
                  WHEN v_cap_at_target AND p."targetSeconds" > 0
                     THEN LEAST(COALESCE(p_logs.daily_capped, 0), p."targetSeconds")
                  ELSE COALESCE(p_logs.daily_capped, 0)
               END
            ), 0)::BIGINT AS total_seconds
         FROM "Team" t
         LEFT JOIN "ChallengeParticipant" p
            ON p."teamId" = t."id"
            AND p."challengeId" = v_chal."id"
         LEFT JOIN LATERAL (
            SELECT COALESCE(SUM(LEAST(GREATEST(l."durationSeconds", 0), v_max_daily)), 0)::BIGINT AS daily_capped
            FROM "DailyStudyLog" l
            WHERE l."participantId" = p."id"
              AND (
                 p."isWithdrawn" = false
                 OR p."withdrawalAt" IS NULL
                 OR l."createdAt" <= p."withdrawalAt"
              )
         ) p_logs ON true
         WHERE t."challengeId" = v_chal."id"
           AND t."isDeleted" = false
         GROUP BY t."id"
      ),
      max_score AS (
         SELECT COALESCE(MAX(total_seconds), 0) AS val
         FROM team_scores
      )
      SELECT COALESCE(ARRAY_AGG(ts.team_id), ARRAY[]::TEXT[])
      INTO v_winning_team_ids
      FROM team_scores ts, max_score ms
      WHERE ts.total_seconds = ms.val;

      IF v_cap_at_target THEN
         SELECT
            COALESCE(ARRAY_AGG(participant_id) FILTER (WHERE is_saved), ARRAY[]::TEXT[]),
            COALESCE(ARRAY_AGG(participant_id) FILTER (WHERE NOT is_saved), ARRAY[]::TEXT[])
         INTO v_saved_ids, v_punished_ids
         FROM (
            SELECT
               p."id" AS participant_id,
               (
                  COALESCE(p_logs.daily_capped, 0) >= p."targetSeconds"
                  AND NOT EXISTS (
                     SELECT 1
                     FROM "Task" tk
                     WHERE tk."challengeId" = v_chal."id"
                       AND tk."userId" = p."userId"
                       AND tk."taskType" = 'WEEKLY'::"TaskType"
                       AND tk."isDeleted" = false
                       AND tk."status" <> 'COMPLETED'::"TaskStatus"
                  )
                  AND (
                     v_chal."format" = 'SOLOS'::"ChallengeFormat"
                     OR (p."teamId" IS NOT NULL AND p."teamId" = ANY(v_winning_team_ids))
                  )
               ) AS is_saved
            FROM "ChallengeParticipant" p
            LEFT JOIN LATERAL (
               SELECT COALESCE(SUM(LEAST(GREATEST(l."durationSeconds", 0), v_max_daily)), 0)::BIGINT AS daily_capped
               FROM "DailyStudyLog" l
               WHERE l."participantId" = p."id"
            ) p_logs ON true
            WHERE p."challengeId" = v_chal."id"
              AND p."isWithdrawn" = false
              AND p."status" <> 'EXCUSED'::"ParticipantStatus"
              AND NOT EXISTS (
                 SELECT 1
                 FROM "PunishmentRecord" pr
                 WHERE pr."challengeId" = v_chal."id"
                   AND pr."participantId" = p."id"
                   AND pr."isPardoned" = true
              )
         ) eval;

         IF cardinality(v_saved_ids) > 0 THEN
            UPDATE "ChallengeParticipant"
            SET "status" = 'NORMAL'::"ParticipantStatus",
                "updatedAt" = NOW()
            WHERE "id" = ANY(v_saved_ids)
              AND "status" <> 'NORMAL'::"ParticipantStatus";
         END IF;

         IF cardinality(v_punished_ids) > 0 THEN
            UPDATE "ChallengeParticipant"
            SET "status" = 'PUNISHED'::"ParticipantStatus",
                "updatedAt" = NOW()
            WHERE "id" = ANY(v_punished_ids)
              AND "status" <> 'PUNISHED'::"ParticipantStatus";
         END IF;

         DELETE FROM "PunishmentRecord" pr
         WHERE pr."challengeId" = v_chal."id"
           AND pr."isPardoned" = false
           AND NOT COALESCE(pr."participantId" = ANY(v_punished_ids), false);

         IF cardinality(v_punished_ids) > 0 THEN
            INSERT INTO "PunishmentRecord" ("id", "challengeId", "participantId", "evaluatedAt", "updatedAt")
            SELECT
               'backfill_' || replace(gen_random_uuid()::text, '-', ''),
               v_chal."id",
               pid,
               NOW(),
               NOW()
            FROM UNNEST(v_punished_ids) AS pid
            ON CONFLICT ("challengeId", "participantId") DO NOTHING;
         END IF;
      END IF;

      UPDATE "Challenge"
      SET "lockedCapChallengeHoursAtTarget" = v_cap_at_target,
          "lockedMaxCountedDailyStudySeconds" = COALESCE("lockedMaxCountedDailyStudySeconds", v_max_daily),
          "updatedAt" = NOW()
      WHERE "id" = v_chal."id";
   END LOOP;
END $$;
