// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ChallengeDescriptionEditor } from "./challenge-description-editor";
import { getChallengeDescriptionTemplate } from "@/features/challenges/domain/challenge-description";

afterEach(cleanup);

describe("ChallengeDescriptionEditor", () => {
   it("opens on the rendered preview by default", () => {
      render(
         <ChallengeDescriptionEditor
            id="description"
            format="TEAM_VS_TEAM"
            value={"# How it works"}
            onChange={vi.fn()}
         />
      );

      expect(screen.queryByRole("textbox")).toBeNull();
      expect(
         screen.getByRole("heading", { name: "How it works" })
      ).toBeTruthy();
   });

   it("renders the textarea and counter after switching to Write", () => {
      render(
         <ChallengeDescriptionEditor
            id="description"
            format="TEAM_VS_TEAM"
            value="Hello"
            onChange={vi.fn()}
         />
      );

      fireEvent.click(screen.getByRole("button", { name: "Write" }));

      expect(screen.getByRole("textbox")).toBeTruthy();
      expect(screen.getByText("5/5000")).toBeTruthy();
   });

   it("switches back to the rendered preview", () => {
      render(
         <ChallengeDescriptionEditor
            id="description"
            format="TEAM_VS_TEAM"
            value={"## Details\n\n---\n\n[Link](https://example.com)"}
            onChange={vi.fn()}
         />
      );

      fireEvent.click(screen.getByRole("button", { name: "Write" }));
      fireEvent.click(screen.getByRole("button", { name: "Preview" }));

      expect(screen.getByRole("heading", { name: "Details" })).toBeTruthy();
      expect(screen.getByRole("link", { name: /Link/ })).toBeTruthy();
   });

   it("uses type=button for the mode tabs", () => {
      render(
         <ChallengeDescriptionEditor
            id="description"
            format="TEAM_VS_TEAM"
            value=""
            onChange={vi.fn()}
         />
      );

      expect(
         screen.getByRole("button", { name: "Preview" }).getAttribute("type")
      ).toBe("button");
      expect(
         screen.getByRole("button", { name: "Write" }).getAttribute("type")
      ).toBe("button");
   });

   it("previews the default body when the value is empty", () => {
      const { container } = render(
         <ChallengeDescriptionEditor
            id="description"
            format="DUOS"
            value=""
            onChange={vi.fn()}
         />
      );

      expect(container.textContent).toContain(
         "Combine your credited study time with your partner to rank as a pair."
      );
   });

   it("inserts the selected format's template without submitting the form", () => {
      const onChange = vi.fn();
      const onSubmit = vi.fn();
      render(
         <form onSubmit={onSubmit}>
            <ChallengeDescriptionEditor
               id="description"
               format="SOLOS"
               value="Custom description"
               onChange={onChange}
            />
         </form>
      );

      fireEvent.click(
         screen.getByRole("button", { name: "Use recommended template" })
      );

      expect(onChange).toHaveBeenCalledWith(
         getChallengeDescriptionTemplate("SOLOS")
      );
      expect(onSubmit).not.toHaveBeenCalled();
   });
});
