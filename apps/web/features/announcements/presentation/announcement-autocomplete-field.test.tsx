// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type {
   AnnouncementGuildEmojiOption,
   AnnouncementGuildRoleOption,
} from "../domain/announcement.types";
import { AnnouncementAutocompleteField } from "./announcement-autocomplete-field";

beforeAll(() => {
   if (!globalThis.ResizeObserver) {
      class ResizeObserverMock {
         observe() {}
         unobserve() {}
         disconnect() {}
      }
      globalThis.ResizeObserver =
         ResizeObserverMock as unknown as typeof ResizeObserver;
   }
   if (!Element.prototype.scrollIntoView) {
      Element.prototype.scrollIntoView = vi.fn();
   }
   if (!Element.prototype.hasPointerCapture) {
      Element.prototype.hasPointerCapture = () => false;
   }
   if (!Element.prototype.releasePointerCapture) {
      Element.prototype.releasePointerCapture = () => {};
   }
});

afterEach(cleanup);

const emojis: AnnouncementGuildEmojiOption[] = [
   { id: "1", name: "smile", animated: false },
   { id: "2", name: "smirk", animated: false },
   { id: "3", name: "party", animated: true },
];

const roles: AnnouncementGuildRoleOption[] = [
   { id: "900000000000000001", name: "Winter Grind Participants", color: 0 },
   { id: "900000000000000002", name: "Study Moderators", color: 0xf59e0b },
];

function Harness({
   multiline = false,
   initial = "",
   emojiList = emojis,
   roleList = roles,
}: {
   multiline?: boolean;
   initial?: string;
   emojiList?: AnnouncementGuildEmojiOption[];
   roleList?: AnnouncementGuildRoleOption[];
}) {
   const [value, setValue] = React.useState(initial);
   return (
      <div>
         <label htmlFor="field">Field</label>
         <AnnouncementAutocompleteField
            id="field"
            multiline={multiline}
            rows={4}
            value={value}
            onChange={setValue}
            emojis={emojiList}
            roles={roleList}
         />
      </div>
   );
}

describe("AnnouncementAutocompleteField", () => {
   it("shows server emojis after typing a colon query and inserts on Enter", () => {
      render(<Harness />);
      const field = screen.getByLabelText("Field") as HTMLInputElement;

      fireEvent.change(field, { target: { value: "Hello :sm" } });

      expect(screen.getByRole("listbox")).toBeTruthy();
      expect(screen.getByRole("option", { name: ":smile:" })).toBeTruthy();
      expect(screen.getByRole("option", { name: ":smirk:" })).toBeTruthy();
      expect(screen.queryByRole("option", { name: ":party:" })).toBeNull();

      fireEvent.keyDown(field, { key: "ArrowDown" });
      fireEvent.keyDown(field, { key: "Enter" });

      expect(field.value).toBe("Hello <:smirk:2> ");
      expect(screen.queryByRole("listbox")).toBeNull();
   });

   it("shows server roles after typing an @ query and inserts the mention", () => {
      render(<Harness />);
      const field = screen.getByLabelText("Field") as HTMLInputElement;

      fireEvent.change(field, { target: { value: "Hello @win" } });

      expect(screen.getByRole("listbox")).toBeTruthy();
      expect(
         screen.getByRole("option", { name: "@Winter Grind Participants" })
      ).toBeTruthy();
      expect(
         screen.queryByRole("option", { name: "@Study Moderators" })
      ).toBeNull();

      fireEvent.keyDown(field, { key: "Enter" });

      expect(field.value).toBe("Hello <@&900000000000000001> ");
      expect(screen.queryByRole("listbox")).toBeNull();
   });

   it("navigates multiple role suggestions with arrow keys", () => {
      render(<Harness />);
      const field = screen.getByLabelText("Field") as HTMLInputElement;

      fireEvent.change(field, { target: { value: "@" } });
      expect(screen.getAllByRole("option")).toHaveLength(2);
      fireEvent.keyDown(field, { key: "ArrowDown" });
      fireEvent.keyDown(field, { key: "Enter" });

      expect(field.value).toBe("<@&900000000000000002> ");
   });

   it("closes suggestions on Escape without changing the text", () => {
      render(<Harness />);
      const field = screen.getByLabelText("Field") as HTMLInputElement;

      fireEvent.change(field, { target: { value: "Hi :par" } });
      expect(screen.getByRole("option", { name: ":party:" })).toBeTruthy();

      fireEvent.keyDown(field, { key: "Escape" });

      expect(field.value).toBe("Hi :par");
      expect(screen.queryByRole("listbox")).toBeNull();
   });

   it("inserts in a textarea with Enter instead of adding a newline", () => {
      render(<Harness multiline initial="Line one" />);
      const field = screen.getByLabelText("Field") as HTMLTextAreaElement;

      fireEvent.change(field, { target: { value: "Line one :sm" } });
      fireEvent.keyDown(field, { key: "Enter" });

      expect(field.value).toBe("Line one <:smile:1> ");
   });

   it("does not open suggestions when no emojis or roles are available", () => {
      render(<Harness emojiList={[]} roleList={[]} />);
      const field = screen.getByLabelText("Field") as HTMLInputElement;

      fireEvent.change(field, { target: { value: "Hello :sm" } });
      expect(screen.queryByRole("listbox")).toBeNull();

      fireEvent.change(field, { target: { value: "Hello @win" } });
      expect(screen.queryByRole("listbox")).toBeNull();
   });

   it("does not trigger on emails or existing mention markup", () => {
      render(<Harness />);
      const field = screen.getByLabelText("Field") as HTMLInputElement;

      fireEvent.change(field, { target: { value: "host@example" } });
      expect(screen.queryByRole("listbox")).toBeNull();

      fireEvent.change(field, {
         target: { value: "Hi <@&900000000000000001>" },
      });
      expect(screen.queryByRole("listbox")).toBeNull();
   });
});
