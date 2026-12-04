import { expect } from "@playwright/test";

/**
 * Asserts the document does not scroll horizontally (1px rounding tolerance).
 */
export async function expectNoHorizontalOverflow(
   page: import("@playwright/test").Page
): Promise<void> {
   const overflow = await page.evaluate(
      () =>
         document.documentElement.scrollWidth -
         document.documentElement.clientWidth
   );
   expect(overflow).toBeLessThanOrEqual(1);
}
