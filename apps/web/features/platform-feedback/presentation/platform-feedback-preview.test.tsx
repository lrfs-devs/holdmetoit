import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

import { PlatformFeedbackPreview } from "./platform-feedback-preview";

describe("PlatformFeedbackPreview", () => {
   it("announces the rating range while hiding the decorative score cells", () => {
      const markup = renderToStaticMarkup(
         <PlatformFeedbackPreview
            title="Challenge feedback"
            description=""
            isStrict={false}
            questions={[
               {
                  key: "rating",
                  prompt: "How was it?",
                  isRequired: true,
                  type: "RATING",
                  options: [],
               },
            ]}
         />
      );

      expect(markup).toContain("Rating: 1 to 5");
      expect(markup).toContain('aria-hidden="true"');
   });
});
