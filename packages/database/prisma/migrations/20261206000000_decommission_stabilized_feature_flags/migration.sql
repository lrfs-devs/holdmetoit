-- Decommission stabilized feature flags: soft-delete rows while preserving
-- historical FeatureFlagAuditLog records.
UPDATE "FeatureFlag"
SET
   "isDeleted" = true,
   "deletedAt" = COALESCE("deletedAt", NOW()),
   "updatedAt" = NOW()
WHERE
   "key" IN (
      'challenge_withdrawal_v1',
      'challenge_wrapped_v1',
      'platform_username',
      'mandatory_feedback_v1'
   )
   AND "isDeleted" = false;
