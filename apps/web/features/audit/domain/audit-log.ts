export type AuditEventType =
   | "YEARLY_WRAPPED_GENERATE"
   | "YEARLY_WRAPPED_VALIDATE"
   | "YEARLY_WRAPPED_PUBLISH"
   | "HOURS_OVERRIDE"
   | "TARGET_HOURS_OVERRIDE"
   | "STUDY_LOG_ADDED"
   | "GOAL_EDIT"
   | "GOAL_UNLOCK"
   | "PARTICIPANT_PARDONED"
   | "CHALLENGE_KICKOFF"
   | "CHALLENGE_LOCKED"
   | "CHALLENGE_UNLOCKED"
   | "CHALLENGE_CREATED"
   | "CHALLENGE_UPDATED"
   | "EVENT_DETAILS_UPDATED"
   | "TIMETABLE_ADJUSTED"
   | "EVENT_BANNER_UPDATED"
   | "PUNISHMENT_PFP_UPDATED"
   | "HOUSE_IDENTITY_UPDATED"
   | "CHALLENGE_DELETED"
   | "ROSTER_EDIT"
   | "ROSTER_RESET"
   | "ROSTER_AUTO_ASSIGNED"
   | "PARTICIPANT_WITHDRAWN"
   | "PARTICIPANT_REMOVED"
   | "PARTICIPANT_REENROLLED"
   | "YPT_CLAIM_CREATED"
   | "YPT_CLAIM_APPROVED"
   | "YPT_CLAIM_REJECTED"
   | "YPT_ID_UNLINKED"
   | "YPT_SYNC_STARTED"
   | "YPT_SYNC_COMPLETED"
   | "YPT_SYNC_FAILED"
   | "TROPHY_AWARDED"
   | "TROPHY_DEDUCTED"
   | "TROPHY_REVERSAL"
   | "RANK_CHANGED"
   | "ADMIN_TROPHY_ADJUSTMENT"
   | "USER_ROLE_UPDATED"
   | "USERNAME_UPDATED"
   | "YPT_SETTINGS_UPDATED"
   | "YPT_SETTINGS_RESET_ALL"
   | "YPT_GROUP_JOINED"
   | "ANNOUNCEMENT_TEMPLATE_UPDATED"
   | "ANNOUNCEMENT_SCHEDULE_UPDATED"
   | "ANNOUNCEMENT_SETTINGS_UPDATED"
   | "ANNOUNCEMENT_CONFIG_UPDATED"
   | "ANNOUNCEMENT_REQUEUED"
   | "ANNOUNCEMENT_TESTED";

export type AuditTargetType =
   | "YEARLY_WRAPPED_EDITION"
   | "DAILY_STUDY_LOG"
   | "WEEKLY_GOAL"
   | "CHALLENGE"
   | "PARTICIPANT"
   | "TEAM"
   | "USER"
   | "YPT_CLAIM"
   | "TROPHY"
   | "YPT_SETTINGS"
   | "ANNOUNCEMENT_TEMPLATE"
   | "ANNOUNCEMENT_SCHEDULE"
   | "ANNOUNCEMENT_SETTINGS"
   | "ANNOUNCEMENT_CONFIG"
   | "ANNOUNCEMENT_OUTBOX";

export interface AuditEvent {
   id: string;
   timestamp: string; // ISO 8601 UTC
   actorId: string;
   actorUsername: string;
   actorDisplayName?: string | null;
   actorImage?: string | null;
   actionType: AuditEventType;
   targetEntityId: string;
   targetEntityType: AuditTargetType;
   targetEntityName?: string | null;
   challengeId?: string;
   previousValue: unknown;
   newValue: unknown;
   auditReason: string | null;
}

export interface CreateAuditEventParams {
   id?: string;
   timestamp?: Date | string;
   actorId: string;
   actorUsername: string;
   actorDisplayName?: string | null;
   actorImage?: string | null;
   actionType: AuditEventType;
   targetEntityId: string;
   targetEntityType: AuditTargetType;
   targetEntityName?: string | null;
   challengeId?: string;
   previousValue?: unknown;
   newValue?: unknown;
   auditReason?: string | null;
}

/**
 * Creates a normalized, immutable audit event envelope conforming to FEAT-AUDIT-01.
 */
export function createAuditEnvelope(
   params: CreateAuditEventParams
): AuditEvent {
   if (!params.actorId || !params.actorId.trim()) {
      throw new Error("Audit actorId cannot be empty.");
   }
   if (!params.actorUsername || !params.actorUsername.trim()) {
      throw new Error("Audit actorUsername cannot be empty.");
   }
   if (!params.targetEntityId || !params.targetEntityId.trim()) {
      throw new Error("Audit targetEntityId cannot be empty.");
   }

   const timestamp = params.timestamp
      ? typeof params.timestamp === "string"
         ? params.timestamp
         : params.timestamp.toISOString()
      : new Date().toISOString();

   const id =
      params.id ??
      `audit_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;

   return {
      id,
      timestamp,
      actorId: params.actorId.trim(),
      actorUsername: params.actorUsername.trim(),
      actorDisplayName: params.actorDisplayName?.trim() || null,
      actorImage: params.actorImage?.trim() || null,
      actionType: params.actionType,
      targetEntityId: params.targetEntityId.trim(),
      targetEntityType: params.targetEntityType,
      targetEntityName: params.targetEntityName?.trim() || null,
      challengeId: params.challengeId?.trim(),
      previousValue: params.previousValue ?? null,
      newValue: params.newValue ?? null,
      auditReason: params.auditReason ? params.auditReason.trim() : null,
   };
}

/**
 * Maps an audit action type to a human-readable title.
 */
export function formatAuditActionHuman(action: AuditEventType): string {
   switch (action) {
      case "HOURS_OVERRIDE":
         return "Study Hours Adjusted";
      case "TARGET_HOURS_OVERRIDE":
         return "Weekly Target Adjusted";
      case "STUDY_LOG_ADDED":
         return "Study Time Logged";
      case "GOAL_EDIT":
         return "Weekly Goal Modified";
      case "GOAL_UNLOCK":
         return "Weekly Goal Unlocked";
      case "PARTICIPANT_PARDONED":
         return "Participant Pardoned";
      case "CHALLENGE_KICKOFF":
         return "Event Kickoff Triggered";
      case "CHALLENGE_LOCKED":
         return "Final Results Locked";
      case "CHALLENGE_UNLOCKED":
         return "Final Results Unlocked";
      case "CHALLENGE_CREATED":
         return "Challenge Created";
      case "CHALLENGE_UPDATED":
         return "Event Details Updated";
      case "EVENT_DETAILS_UPDATED":
         return "Event Details Updated";
      case "TIMETABLE_ADJUSTED":
         return "Event Timetable Adjusted";
      case "EVENT_BANNER_UPDATED":
         return "Header Banner Updated";
      case "PUNISHMENT_PFP_UPDATED":
         return "Punishment PFP Updated";
      case "HOUSE_IDENTITY_UPDATED":
         return "House Identities Updated";
      case "CHALLENGE_DELETED":
         return "Challenge Deleted";
      case "ROSTER_EDIT":
         return "Team Roster Reassigned";
      case "ROSTER_RESET":
         return "All Team Assignments Reset";
      case "ROSTER_AUTO_ASSIGNED":
         return "Team Roster Auto-Assigned";
      case "PARTICIPANT_WITHDRAWN":
         return "Participant Withdrew";
      case "PARTICIPANT_REMOVED":
         return "Participant Removed";
      case "PARTICIPANT_REENROLLED":
         return "Participant Re-enrolled";
      case "YPT_SETTINGS_UPDATED":
         return "YPT Settings Updated";
      case "YPT_GROUP_JOINED":
         return "YPT Group Joined";
      case "ANNOUNCEMENT_TEMPLATE_UPDATED":
         return "Announcement Template Updated";
      case "ANNOUNCEMENT_SCHEDULE_UPDATED":
         return "Announcement Schedule Updated";
      case "ANNOUNCEMENT_SETTINGS_UPDATED":
         return "Announcement Settings Updated";
      case "ANNOUNCEMENT_CONFIG_UPDATED":
         return "Announcement Placeholder Settings Updated";
      case "ANNOUNCEMENT_REQUEUED":
         return "Announcement Re-queued";
      case "ANNOUNCEMENT_TESTED":
         return "Test Announcement Sent";
      default:
         return action;
   }
}

/**
 * Exports the complete audit trail as formatted JSON for offline archival.
 */
export function exportAuditTrailToJson(events: readonly AuditEvent[]): string {
   return JSON.stringify(
      {
         exportedAt: new Date().toISOString(),
         schemaVersion: "1.0",
         totalEvents: events.length,
         events,
      },
      null,
      2
   );
}
