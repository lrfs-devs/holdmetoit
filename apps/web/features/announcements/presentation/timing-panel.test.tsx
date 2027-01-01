// @vitest-environment jsdom
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnnouncementScheduleView } from "../domain/announcement.types";
import { TimingPanel } from "./timing-panel";

afterEach(cleanup);

const schedule: AnnouncementScheduleView = {
   enabled: true,
   createdLeadSec: null,
   teamFormationSec: null,
   startedOffsetSec: -43200,
   endedOffsetSec: null,
   updatedAt: null,
};

describe("TimingPanel", () => {
   it("shows negative offsets as before-start units and saves converted values", async () => {
      const onSave = vi.fn().mockResolvedValue(true);
      render(
         <TimingPanel
            schedule={schedule}
            reminderLeadHours={12}
            saving={false}
            onSave={onSave}
         />
      );

      expect(
         (screen.getByLabelText("Start timing direction") as HTMLSelectElement)
            .value
      ).toBe("before");
      expect(
         (screen.getByLabelText("Start timing amount") as HTMLInputElement)
            .value
      ).toBe("12");

      fireEvent.change(screen.getByLabelText("Start timing direction"), {
         target: { value: "after" },
      });
      fireEvent.change(screen.getByLabelText("Start timing amount"), {
         target: { value: "2" },
      });
      fireEvent.change(screen.getByLabelText("Reminder lead amount"), {
         target: { value: "1" },
      });
      fireEvent.change(screen.getByLabelText("Reminder lead unit"), {
         target: { value: "days" },
      });

      fireEvent.click(screen.getByRole("button", { name: "Save timing" }));

      await waitFor(() => {
         expect(onSave).toHaveBeenCalledWith({
            createdLeadSec: 0,
            startedOffsetSec: 7200,
            endedOffsetSec: 0,
            enrollmentReminderLeadHours: 24,
         });
      });
   });

   it("rejects invalid timing values before saving", async () => {
      const onSave = vi.fn().mockResolvedValue(true);
      render(
         <TimingPanel
            schedule={schedule}
            reminderLeadHours={12}
            saving={false}
            onSave={onSave}
         />
      );

      fireEvent.change(screen.getByLabelText("Reminder lead amount"), {
         target: { value: "0" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save timing" }));

      expect(await screen.findByRole("alert")).toBeTruthy();
      expect(onSave).not.toHaveBeenCalled();
   });

   it("does not show a delay control for team formation", () => {
      render(
         <TimingPanel
            schedule={schedule}
            reminderLeadHours={12}
            saving={false}
            onSave={vi.fn()}
         />
      );

      expect(screen.getByText("Teams formed")).toBeTruthy();
      expect(
         screen.getByText("Sent as soon as rosters are finalized.")
      ).toBeTruthy();
      expect(screen.queryByLabelText(/Team formation/i)).toBeNull();
   });
});
