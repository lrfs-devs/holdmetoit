// @vitest-environment jsdom
import {
   cleanup,
   fireEvent,
   render,
   screen,
   waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { AnnouncementGuildOptions } from "../domain/announcement.types";
import { SettingsPanel } from "./settings-panel";

afterEach(cleanup);

const unavailableGuildOptions: AnnouncementGuildOptions = {
   available: false,
   reason: "DISCORD_BOT_TOKEN is missing",
   roles: [],
   channels: [],
   emojis: [],
};

describe("SettingsPanel", () => {
   it("falls back to a manual channel ID input when Discord options are unavailable", async () => {
      const onSave = vi.fn().mockResolvedValue(true);
      render(
         <SettingsPanel
            guildOptions={unavailableGuildOptions}
            channelId="1503063279423979551"
            channelGroups={[]}
            saving={false}
            onSave={onSave}
         />
      );

      expect(
         screen.queryByText(
            "Discord roles and channels are not available right now"
         )
      ).toBeNull();
      expect(screen.queryByText("Ping role")).toBeNull();
      const channelInput = screen.getByLabelText(
         "Where announcements post"
      ) as HTMLInputElement;
      expect(channelInput.value).toBe("1503063279423979551");

      fireEvent.change(channelInput, {
         target: { value: "1503063552603193403" },
      });
      fireEvent.click(screen.getByRole("button", { name: "Save settings" }));

      await waitFor(() => {
         expect(onSave).toHaveBeenCalledWith({
            channelId: "1503063552603193403",
         });
      });
   });

   it("keeps technical IDs out of the main copy and has no role settings or connection block", () => {
      render(
         <SettingsPanel
            guildOptions={{
               available: true,
               reason: null,
               roles: [],
               channels: [],
               emojis: [],
            }}
            channelId="1503063279423979551"
            channelGroups={[]}
            saving={false}
            onSave={vi.fn()}
         />
      );

      expect(screen.getByRole("heading", { name: "Settings" })).toBeTruthy();
      expect(screen.queryByText("Roles & settings")).toBeNull();
      expect(screen.queryByText("Role mentions")).toBeNull();
      expect(screen.queryByText("Ping role")).toBeNull();
      expect(screen.queryByText("Participant role")).toBeNull();
      expect(screen.queryByText("Discord connection")).toBeNull();
      expect(screen.queryByText("Connected to your Discord server")).toBeNull();
      expect(screen.getByText("Technical details")).toBeTruthy();
      expect(screen.queryByText(/PING_ROLE/)).toBeNull();
   });
});
