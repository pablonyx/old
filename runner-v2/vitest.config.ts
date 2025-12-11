import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globals: true,
    environment: "node",
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html", "lcovonly"],
      reportsDirectory: ".nyc_output",
      exclude: ["node_modules", "dist", "tests", "**/*.test.ts", "**/*.spec.ts"],
    },
    include: ["tests/**/*.test.ts", "tests/**/*.spec.ts"],
    testTimeout: 30000,
  },
});
