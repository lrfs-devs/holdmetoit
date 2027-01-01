// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { initLogRocket } from "./logrocket";

const init = vi.hoisted(() => vi.fn());
vi.mock("logrocket", () => ({ default: { init } }));
vi.mock("logrocket-react", () => ({ default: vi.fn() }));
vi.mock("./logrocket-config", () => ({ isLogRocketEnabled: () => true }));

it("omits Next action requests and Flight responses from session capture", () => {
   initLogRocket();
   const { network, dom } = init.mock.calls[0][1];
   expect(dom.hideSelectors).toContain("[data-yearly-wrapped]");
   expect(
      network.requestSanitizer({ headers: { "Next-Action": "private" } })
   ).toBeNull();
   expect(
      network.responseSanitizer({
         headers: { "Content-Type": "text/x-component; charset=utf-8" },
         body: "private",
      })
   ).toBeNull();
   const ordinary = { headers: { "content-type": "application/json" } };
   expect(network.requestSanitizer(ordinary)).toBe(ordinary);
   expect(network.responseSanitizer(ordinary)).toBe(ordinary);
});
