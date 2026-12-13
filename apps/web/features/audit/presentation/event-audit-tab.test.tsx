// @vitest-environment jsdom
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EventAuditTab } from "./event-audit-tab";

afterEach(cleanup);

vi.mock("@/features/audit/api/audit.actions", () => ({
   getChallengeAuditTrailAction: vi.fn().mockResolvedValue({
      ok: true,
      logs: [
         {
            id: "audit_1",
            timestamp: "2026-10-06T10:00:00.000Z",
            actorId: "admin_1",
            actorUsername: "HostMod",
            actorDisplayName: "Host Moderator",
            actionType: "ROSTER_RESET",
            targetEntityId: "c_1",
            targetEntityType: "CHALLENGE",
            targetEntityName: "Midterm Marathon",
            challengeId: "c_1",
            previousValue: {
               assignedParticipantCount: 2,
               teamCount: 1,
               teams: [
                  {
                     teamId: "team_1",
                     teamName: "Bees",
                     members: [
                        { participantId: "part_1", participantName: "Alice" },
                        { participantId: "part_2", participantName: "Bob" },
                     ],
                  },
               ],
            },
            newValue: {
               assignedParticipantCount: 0,
               unassignedParticipantCount: 2,
               teamId: null,
               teamName: "Not Assigned",
            },
            auditReason:
               "Reset team assignments for 2 participant(s) across 1 team(s); all are now unassigned.",
         },
      ],
   }),
}));

describe("EventAuditTab presentation (FEAT-AUDIT-01)", () => {
   it("renders audit log tab header, search bar, and action filter controls", () => {
      const html = renderToStaticMarkup(
         createElement(EventAuditTab, {
            challengeId: "c_1",
            challengeTitle: "Midterm Marathon",
         })
      );

      expect(html).toContain("Event Audit Log");
      expect(html).toContain("Midterm Marathon");
      expect(html).toContain("Export JSON");
      expect(html).toContain("Search audit trail");
      expect(html).toContain("All Actions");
      expect(html).toContain("Event Details");
      expect(html).toContain("Roster Edits");
      expect(html).toContain("Hours Overrides");
      expect(html).toContain("Study Hour Logs");
      expect(html).toContain("Status &amp; Lifecycle");
   });

   it("shows roster resets in the roster filter with the grouped diff", async () => {
      const { container } = render(
         createElement(EventAuditTab, {
            challengeId: "c_1",
            challengeTitle: "Midterm Marathon",
         })
      );

      expect(
         await screen.findByText("All Team Assignments Reset")
      ).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Roster Edits" }));
      expect(screen.getByText("All Team Assignments Reset")).toBeTruthy();

      fireEvent.click(screen.getByRole("button", { name: "View Diff" }));

      expect(container.textContent).toContain('"assignedParticipantCount": 2');
      expect(container.textContent).toContain('"teamName": "Bees"');
      expect(container.textContent).toContain('"participantName": "Alice"');
      expect(container.textContent).toContain(
         '"unassignedParticipantCount": 2'
      );
      expect(container.textContent).toContain('"teamName": "Not Assigned"');
   });
});
