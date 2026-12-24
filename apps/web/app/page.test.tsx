import { beforeEach, describe, expect, it, vi } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const mocks = vi.hoisted(() => ({
   promotion: vi.fn(),
   auth: vi.fn(),
   cookies: vi.fn(),
   headers: vi.fn(),
   getParticipantCockpit: vi.fn(),
   getUserCategorizedTasks: vi.fn(),
   findLatestAvailableChallenge: vi.fn(),
   findLatestCompletedChallengeForWrapped: vi.fn(),
   getChallengeScoreboard: vi.fn(),
   isFeatureEnabled: vi.fn(),
   getActiveChallengeFeedbackForm: vi.fn(),
   homeCockpitView: vi.fn(),
}));

vi.mock("@/core/auth", () => ({ auth: mocks.auth }));
vi.mock("next/headers", () => ({
   cookies: mocks.cookies,
   headers: mocks.headers,
}));
vi.mock("@/features/auth/domain/preview-mode", () => ({
   PARTICIPANT_PREVIEW_COOKIE: "preview",
   getEffectiveAdminState: vi.fn(() => ({
      isActualAdmin: false,
      isPreviewActive: false,
      isAdmin: false,
      effectiveRole: "PARTICIPANT",
   })),
}));
vi.mock("@/features/study-logs/presentation/home-cockpit-view", () => ({
   HomeCockpitView: (props: unknown) => {
      mocks.homeCockpitView(props);
      return createElement("div", null, "home");
   },
}));
vi.mock("@/features/study-logs/data/cockpit-data", () => ({
   getParticipantCockpit: mocks.getParticipantCockpit,
}));
vi.mock("@/features/tasks/data/task.repository", () => ({
   getUserCategorizedTasks: mocks.getUserCategorizedTasks,
}));
vi.mock("@/features/challenges/data/challenge.repository", () => ({
   findLatestAvailableChallenge: mocks.findLatestAvailableChallenge,
   findLatestCompletedChallengeForWrapped:
      mocks.findLatestCompletedChallengeForWrapped,
}));
vi.mock("@/features/leaderboard/data/leaderboard-data", () => ({
   getChallengeScoreboard: mocks.getChallengeScoreboard,
}));
vi.mock("@/features/yearly-wrapped/api/access", () => ({
   myWrappedPromotionEntry: mocks.promotion,
}));
vi.mock("@/features/feature-flags/api/server", () => ({
   isFeatureEnabled: mocks.isFeatureEnabled,
}));
vi.mock(
   "@/features/platform-feedback/data/platform-feedback.repository",
   () => ({
      getActiveChallengeFeedbackForm: mocks.getActiveChallengeFeedbackForm,
   })
);

import HomePage from "./page";
import { FEATURE_FLAG_KEYS } from "@/features/feature-flags/domain/feature-flag-keys";

function deferred<T>() {
   let resolve!: (value: T) => void;
   const promise = new Promise<T>((promiseResolve) => {
      resolve = promiseResolve;
   });
   return { promise, resolve };
}

describe("HomePage data loading", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      mocks.auth.mockResolvedValue({
         user: { id: "user-1", role: "PARTICIPANT" },
      });
      mocks.cookies.mockResolvedValue({
         get: vi.fn().mockReturnValue(undefined),
      });
      mocks.headers.mockResolvedValue({
         get: vi.fn().mockReturnValue(null),
      });
      mocks.promotion.mockResolvedValue({
         year: 2026,
         locked: false,
         unlocksAt: "2026-12-24T00:00:00.000Z",
      });
      mocks.isFeatureEnabled.mockResolvedValue(false);
      mocks.getActiveChallengeFeedbackForm.mockResolvedValue(null);
   });

   it("starts independent authenticated queries concurrently", async () => {
      const cockpit = deferred<null>();
      const tasks = deferred<null>();
      const upcoming = deferred<null>();
      const eligibleWrapped = deferred<{ id: string } | null>();

      mocks.getParticipantCockpit.mockReturnValue(cockpit.promise);
      mocks.getUserCategorizedTasks.mockReturnValue(tasks.promise);
      mocks.findLatestAvailableChallenge.mockReturnValue(upcoming.promise);
      mocks.findLatestCompletedChallengeForWrapped.mockReturnValue(
         eligibleWrapped.promise
      );

      const page = HomePage({
         searchParams: Promise.resolve({ challenge: "challenge-1" }),
      });
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      expect(mocks.getParticipantCockpit).toHaveBeenCalledWith(
         "user-1",
         "challenge-1"
      );
      expect(mocks.getUserCategorizedTasks).toHaveBeenCalledWith("user-1");
      expect(mocks.findLatestAvailableChallenge).toHaveBeenCalledOnce();
      expect(mocks.findLatestCompletedChallengeForWrapped).toHaveBeenCalledWith(
         "user-1"
      );
      expect(mocks.getChallengeScoreboard).not.toHaveBeenCalled();

      cockpit.resolve(null);
      tasks.resolve(null);
      upcoming.resolve(null);
      eligibleWrapped.resolve(null);

      await page;
      expect(mocks.getChallengeScoreboard).not.toHaveBeenCalled();
      expect(renderToStaticMarkup(await page)).toContain("home");
   });

   it("fetches and injects the wrapped challenge when eligible", async () => {
      mocks.getParticipantCockpit.mockResolvedValue(null);
      mocks.getUserCategorizedTasks.mockResolvedValue(null);
      mocks.findLatestAvailableChallenge.mockResolvedValue(null);
      mocks.findLatestCompletedChallengeForWrapped.mockResolvedValue({
         id: "chal-wrapped",
      });
      mocks.getChallengeScoreboard.mockResolvedValue({ id: "chal-wrapped" });

      renderToStaticMarkup(await HomePage({}));

      expect(mocks.getChallengeScoreboard).toHaveBeenCalledWith(
         "chal-wrapped",
         "user-1"
      );
      const viewProps = mocks.homeCockpitView.mock.calls[0]?.[0] as {
         promotionEntry: {
            year: number;
            locked: boolean;
            unlocksAt: string;
         };
         wrappedChallenge: unknown;
         challengeFeedbackForm: unknown;
      };
      expect(viewProps.promotionEntry).toMatchObject({
         year: 2026,
         locked: false,
      });
      expect(viewProps.wrappedChallenge).toEqual({ id: "chal-wrapped" });
      expect(viewProps.challengeFeedbackForm).toBeNull();
   });

   it("forwards active challengeFeedbackForm when platform_form is enabled and wrapped exists", async () => {
      const challengeForm = { id: "cf-1", kind: "CHALLENGE", isStrict: true };
      mocks.isFeatureEnabled.mockResolvedValue(true);
      mocks.getActiveChallengeFeedbackForm.mockResolvedValue(challengeForm);
      mocks.getParticipantCockpit.mockResolvedValue(null);
      mocks.getUserCategorizedTasks.mockResolvedValue(null);
      mocks.findLatestAvailableChallenge.mockResolvedValue(null);
      mocks.findLatestCompletedChallengeForWrapped.mockResolvedValue({
         id: "chal-wrapped",
      });
      mocks.getChallengeScoreboard.mockResolvedValue({
         id: "chal-wrapped",
         currentUser: { isFeedbackFilled: false },
      });

      renderToStaticMarkup(await HomePage({}));

      const viewProps = mocks.homeCockpitView.mock.calls[0]?.[0] as {
         challengeFeedbackForm: unknown;
      };
      expect(mocks.getActiveChallengeFeedbackForm).toHaveBeenCalledWith({
         userId: "user-1",
         challengeId: "chal-wrapped",
      });
      expect(viewProps.challengeFeedbackForm).toEqual(challengeForm);
   });

   it("does not offer a Challenge form after the wrapped response was submitted", async () => {
      mocks.isFeatureEnabled.mockResolvedValue(true);
      mocks.getParticipantCockpit.mockResolvedValue(null);
      mocks.getUserCategorizedTasks.mockResolvedValue(null);
      mocks.findLatestAvailableChallenge.mockResolvedValue(null);
      mocks.findLatestCompletedChallengeForWrapped.mockResolvedValue({
         id: "chal-wrapped",
      });
      mocks.getChallengeScoreboard.mockResolvedValue({
         id: "chal-wrapped",
         currentUser: { isFeedbackFilled: true },
      });

      renderToStaticMarkup(await HomePage({}));

      expect(mocks.getActiveChallengeFeedbackForm).not.toHaveBeenCalled();
      expect(
         (
            mocks.homeCockpitView.mock.calls[0]?.[0] as {
               challengeFeedbackForm: unknown;
            }
         ).challengeFeedbackForm
      ).toBeNull();
   });

   it.each([false, true])(
      "keeps Wrapped independent of Christmas Home (%s)",
      async (enabled) => {
         mocks.isFeatureEnabled.mockImplementation(
            async (key) => key === FEATURE_FLAG_KEYS.christmasHome && enabled
         );
         mocks.getParticipantCockpit.mockResolvedValue(null);
         mocks.getUserCategorizedTasks.mockResolvedValue(null);
         mocks.findLatestAvailableChallenge.mockResolvedValue(null);
         mocks.findLatestCompletedChallengeForWrapped.mockResolvedValue(null);

         const html = renderToStaticMarkup(await HomePage({}));
         expect(html.includes('aria-hidden="true"')).toBe(enabled);
         expect(mocks.homeCockpitView.mock.calls[0]?.[0]).toMatchObject({
            promotionEntry: { year: 2026, locked: false },
         });
      }
   );

   it("loads public upcoming challenge for unauthenticated visitors and passes to HomeCockpitView", async () => {
      mocks.auth.mockResolvedValue(null);
      mocks.findLatestAvailableChallenge.mockResolvedValue({
         id: "chal-public",
         title: "Public Challenge",
         format: "TEAM_VS_TEAM",
      });

      renderToStaticMarkup(await HomePage({}));

      expect(mocks.findLatestAvailableChallenge).toHaveBeenCalledOnce();
      expect(mocks.getParticipantCockpit).not.toHaveBeenCalled();
      expect(mocks.getUserCategorizedTasks).not.toHaveBeenCalled();
      const viewProps = mocks.homeCockpitView.mock.calls[0]?.[0] as {
         upcomingChallenge: unknown;
         user: unknown;
      };
      expect(viewProps.upcomingChallenge).toEqual({
         id: "chal-public",
         title: "Public Challenge",
         format: "TEAM_VS_TEAM",
      });
      expect(viewProps.user).toBeUndefined();
   });
});
