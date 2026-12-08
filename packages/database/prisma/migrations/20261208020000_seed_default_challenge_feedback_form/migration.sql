-- Seed a default ACTIVE Challenge Feedback form matching the legacy 5-question
-- survey when no CHALLENGE form exists yet. Runs in a separate migration after
-- PlatformFeedbackQuestionType.RATING is committed.

DO $$
DECLARE
  v_form_id TEXT := 'challenge-feedback-default';
  v_q1_id TEXT := 'challenge-feedback-q1';
  v_q2_id TEXT := 'challenge-feedback-q2';
  v_q3_id TEXT := 'challenge-feedback-q3';
  v_q4_id TEXT := 'challenge-feedback-q4';
  v_q5_id TEXT := 'challenge-feedback-q5';
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM "PlatformFeedbackForm" WHERE "kind" = 'CHALLENGE'
  ) THEN
    INSERT INTO "PlatformFeedbackForm" (
      "id", "title", "description", "kind", "isStrict", "status", "createdAt", "updatedAt"
    ) VALUES (
      v_form_id,
      'Challenge Feedback',
      'Help shape upcoming challenges by sharing what worked and what can be improved.',
      'CHALLENGE',
      false,
      'ACTIVE',
      NOW(),
      NOW()
    );

    INSERT INTO "PlatformFeedbackQuestion" (
      "id", "formId", "prompt", "type", "sortOrder", "isRequired"
    ) VALUES
      (v_q1_id, v_form_id, 'Did the Team Battles help improve your study consistency?', 'CHOICE', 0, true),
      (v_q2_id, v_form_id, 'How would you rate the fairness of the Team Battles?', 'RATING', 1, true),
      (v_q3_id, v_form_id, 'Any suggestions or complaints about Team Battles?', 'TEXT', 2, false),
      (v_q4_id, v_form_id, 'In one word, why did you join this challenge?', 'TEXT', 3, false),
      (v_q5_id, v_form_id, 'Any ideas for future challenges?', 'TEXT', 4, false);

    INSERT INTO "PlatformFeedbackOption" (
      "id", "questionId", "label", "sortOrder", "createdAt"
    ) VALUES
      ('challenge-feedback-q1-opt1', v_q1_id, 'Yes, significantly', 0, NOW()),
      ('challenge-feedback-q1-opt2', v_q1_id, 'Somewhat', 1, NOW()),
      ('challenge-feedback-q1-opt3', v_q1_id, 'No, it did not make a difference', 2, NOW());
  END IF;
END $$;
