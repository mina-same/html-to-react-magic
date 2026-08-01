import { defineConfig } from "vitest/config";
import * as path from "path";

/**
 * Engine test configuration.
 *
 * Scoped to `packages/` and `tests/` — the React app and the Remotion
 * compositions need a browser environment and are covered separately by the
 * render checks described in docs/testing.md.
 */
export default defineConfig({
  resolve: {
    alias: [
      // `@engine/shared` → `packages/shared/src`, mirroring the tsconfig paths.
      {
        find: /^@engine\/([^/]+)(\/.*)?$/,
        replacement: path.resolve(__dirname, "packages/$1/src$2"),
      },
      { find: /^@\//, replacement: path.resolve(__dirname, "src") + "/" },
    ],
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "packages/**/*.test.ts"],
    coverage: {
      include: ["packages/**/src/**/*.ts"],
      exclude: ["packages/**/src/index.ts"],
    },
  },
});
