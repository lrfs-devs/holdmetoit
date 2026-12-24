import { beforeEach, expect, it, vi } from "vitest";
import { readClosing } from "./closing.actions";
import { refreshMyWrappedForExport } from "./edition.actions";
import { storyFixture } from "../test/edition-fixtures";

const { auth, flag, config, story } = vi.hoisted(() => ({
   auth: vi.fn(),
   flag: vi.fn(),
   config: vi.fn(),
   story: vi.fn(),
}));
vi.mock("@/core/auth", () => ({ auth }));
vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: flag,
}));
vi.mock("./closing-config", () => ({ closingConfig: config }));
vi.mock("../data/edition.repository", () => ({ readStory: story }));
vi.mock("@/features/auth/data/discord-avatar.service", () => ({}));

const recipient = "1".repeat(18);
const raw = "HEADING\\n\\nMiddle  line\n\n  END  ";
const session = {
   user: { id: "owner", discordId: recipient, role: "PARTICIPANT" },
   expires: "2099-01-01T00:00:00Z",
};
beforeEach(() => {
   vi.resetAllMocks();
   config.mockReturnValue({ recipient, raw });
   auth.mockResolvedValue(session);
   flag.mockResolvedValue(true);
   story.mockResolvedValue(storyFixture("sparse"));
});

it("returns only the normalized text for the released owner, never in export", async () => {
   expect(await readClosing("owner")).toBe(
      "HEADING\n\nMiddle  line\n\n  END  "
   );
   expect(story).toHaveBeenCalledWith("owner", 2026, expect.any(Date));
   expect(await refreshMyWrappedForExport(2026, "owner")).toEqual(
      storyFixture("sparse")
   );
});

it.each(["PARTICIPANT", "ADMIN", "DEV"])(
   "denies other %s even with matching profile or preview",
   async (role) => {
      auth.mockResolvedValue({
         ...session,
         user: {
            id: "owner",
            role,
            discordId: "1".repeat(17) + "2",
            name: recipient,
            preview: true,
         },
      });
      expect(await readClosing("owner")).toBeNull();
      expect(story).not.toHaveBeenCalled();
   }
);

it.each([
   null,
   {},
   { ...session, expires: "invalid" },
   { ...session, expires: "2001-01-01" },
   { ...session, user: { id: "owner" } },
])("rejects missing or expired identity %#", async (value) => {
   auth.mockResolvedValue(value);
   expect(await readClosing("owner")).toBeNull();
});

it.each([
   {},
   { recipient },
   { raw },
   { recipient: " " + recipient, raw },
   { recipient, raw: " \n " },
   { recipient, raw: "heading only" },
])("fails closed on invalid configuration %#", async (value) => {
   config.mockReturnValue(value);
   expect(await readClosing("owner")).toBeNull();
});

it("denies stale tabs, extra inputs, disabled flags, unavailable snapshots and errors", async () => {
   expect(await readClosing("other")).toBeNull();
   expect(
      await Reflect.apply(readClosing, null, ["owner", recipient])
   ).toBeNull();
   flag.mockResolvedValueOnce(false);
   expect(await readClosing("owner")).toBeNull();
   expect(story).not.toHaveBeenCalled();
   story.mockResolvedValueOnce({ kind: "unavailable" });
   expect(await readClosing("owner")).toBeNull();
   auth.mockRejectedValueOnce(new Error());
   expect(await readClosing("owner")).toBeNull();
   story.mockRejectedValueOnce(new Error());
   expect(await readClosing("owner")).toBeNull();
});
