import { defineConfig } from "vitest/config";
import path from "node:path";

// Pure-logic tests only. The grading code reads JSON, so no DOM is needed.
export default defineConfig({
  resolve: { alias: { "@": path.resolve(__dirname) } },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts"],
  },
});
