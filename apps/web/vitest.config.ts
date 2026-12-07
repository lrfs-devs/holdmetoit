import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
   oxc: {
      jsx: { runtime: "automatic" },
   },
   test: {
      environment: "node",
      include: ["**/*.{test,spec}.{ts,tsx}"],
      exclude: [
         "**/node_modules/**",
         "**/.next/**",
         "**/.next-e2e/**",
         "**/prototype/**",
         "e2e/**",
      ],
   },
   resolve: {
      alias: {
         "@": path.resolve(__dirname, "."),
      },
   },
});
