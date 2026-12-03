import { defineConfig } from "vitest/config";
import { loadEnv } from "vite";
import path from "node:path";

export default defineConfig(({ mode }) => ({
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Picks up TEST_DATABASE_URL from .env.local so DB tests run locally.
    env: loadEnv(mode, process.cwd(), ""),
    fileParallelism: false,
  },
}));
