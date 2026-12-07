// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { copyTextToClipboard } from "./clipboard";

describe("copyTextToClipboard", () => {
   const originalClipboard = navigator.clipboard;

   afterEach(() => {
      Object.assign(navigator, { clipboard: originalClipboard });
      delete (document as unknown as { execCommand?: unknown }).execCommand;
      vi.restoreAllMocks();
   });

   it("writes text using navigator.clipboard.writeText when available", async () => {
      const writeText = vi.fn().mockResolvedValue(undefined);
      Object.assign(navigator, { clipboard: { writeText } });

      await copyTextToClipboard("Finish Chapter 4 Notes");

      expect(writeText).toHaveBeenCalledWith("Finish Chapter 4 Notes");
   });

   it("falls back to execCommand('copy') and cleans up temporary textarea", async () => {
      Object.assign(navigator, { clipboard: undefined });
      const execCommand = vi.fn().mockReturnValue(true);
      document.execCommand = execCommand;

      await copyTextToClipboard("Fallback Todo Text");

      expect(execCommand).toHaveBeenCalledWith("copy");
      expect(document.querySelector("textarea")).toBeNull();
   });

   it("throws and cleans up textarea when execCommand('copy') returns false", async () => {
      Object.assign(navigator, { clipboard: undefined });
      const execCommand = vi.fn().mockReturnValue(false);
      document.execCommand = execCommand;

      await expect(copyTextToClipboard("Broken Copy")).rejects.toThrow(
         "execCommand copy failed"
      );
      expect(document.querySelector("textarea")).toBeNull();
   });
});
