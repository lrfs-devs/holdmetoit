import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const openSyncMock = vi.fn();
const fstatSyncMock = vi.fn();
const readFileSyncMock = vi.fn();
const closeSyncMock = vi.fn();

vi.mock("node:fs", () => ({
   default: {
      openSync: openSyncMock,
      fstatSync: fstatSyncMock,
      readFileSync: readFileSyncMock,
      closeSync: closeSyncMock,
   },
   openSync: openSyncMock,
   fstatSync: fstatSyncMock,
   readFileSync: readFileSyncMock,
   closeSync: closeSyncMock,
}));

const SAMPLE_MD = `# Changelog

## 2026-12-07

### Public entry [user]
Visible update.

### Internal entry [internal]
Admin-only update.
`;

describe("changelog.repository", () => {
   beforeEach(() => {
      vi.resetModules();
      openSyncMock.mockReset();
      fstatSyncMock.mockReset();
      readFileSyncMock.mockReset();
      closeSyncMock.mockReset();
   });

   afterEach(() => {
      vi.restoreAllMocks();
   });

   it("opens once via file descriptor, caches by mtimeMs, and closes the descriptor", async () => {
      openSyncMock.mockReturnValue(42);
      fstatSyncMock.mockReturnValue({
         isFile: () => true,
         mtimeMs: 1000,
      });
      readFileSyncMock.mockReturnValue(SAMPLE_MD);

      const { getChangelogGroups, getLatestChangelogRevisions } =
         await import("./changelog.repository");

      const groups = getChangelogGroups();
      expect(groups).toHaveLength(1);
      expect(groups[0].entries).toHaveLength(2);
      expect(openSyncMock).toHaveBeenCalledTimes(1);
      expect(fstatSyncMock).toHaveBeenCalledWith(42);
      expect(readFileSyncMock).toHaveBeenCalledWith(42, "utf8");
      expect(closeSyncMock).toHaveBeenCalledWith(42);

      // Second read with same mtimeMs hits cache without re-reading
      const revisions = getLatestChangelogRevisions();
      expect(revisions.user).toMatch(/^2026-12-07:1:[0-9a-f]{8}$/);
      expect(revisions.all).toMatch(/^2026-12-07:2:[0-9a-f]{8}$/);
      expect(readFileSyncMock).toHaveBeenCalledTimes(1);
      expect(closeSyncMock).toHaveBeenCalledTimes(2);
   });

   it("invalidates cache when mtimeMs changes", async () => {
      openSyncMock.mockReturnValue(7);
      fstatSyncMock
         .mockReturnValueOnce({ isFile: () => true, mtimeMs: 1000 })
         .mockReturnValueOnce({ isFile: () => true, mtimeMs: 2000 });
      readFileSyncMock
         .mockReturnValueOnce(SAMPLE_MD)
         .mockReturnValueOnce(
            `${SAMPLE_MD}\n### Second public [user]\nMore updates.`
         );

      const { getLatestChangelogRevisions } =
         await import("./changelog.repository");

      const first = getLatestChangelogRevisions();
      const second = getLatestChangelogRevisions();

      expect(readFileSyncMock).toHaveBeenCalledTimes(2);
      expect(first.user).not.toBe(second.user);
      expect(closeSyncMock).toHaveBeenCalledTimes(2);
   });

   it("falls back to secondary candidate paths and closes fd when read fails", async () => {
      const fallbackPath = path.resolve(process.cwd(), "../../CHANGELOG.md");
      openSyncMock
         .mockImplementationOnce(() => {
            throw new Error("ENOENT");
         })
         .mockReturnValueOnce(99)
         .mockImplementationOnce(() => {
            throw new Error("ENOENT");
         });
      fstatSyncMock.mockReturnValue({
         isFile: () => true,
         mtimeMs: 3000,
      });
      readFileSyncMock.mockImplementationOnce(() => {
         throw new Error("EIO");
      });

      const { getChangelogGroups } = await import("./changelog.repository");

      expect(getChangelogGroups()).toEqual([]);
      expect(openSyncMock).toHaveBeenNthCalledWith(2, fallbackPath, "r");
      expect(closeSyncMock).toHaveBeenCalledWith(99);
   });
});
