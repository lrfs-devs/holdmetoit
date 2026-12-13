-- Restore mandatory_feedback_v1 if it was soft-deleted during flag cleanup.
UPDATE "FeatureFlag"
SET
   "isDeleted" = false,
   "deletedAt" = NULL,
   "updatedAt" = NOW()
WHERE
   "key" = 'mandatory_feedback_v1'
   AND "isDeleted" = true;
