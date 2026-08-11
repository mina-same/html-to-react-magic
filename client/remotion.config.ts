import { Config } from "@remotion/cli/config";
import * as fs from "fs";
import * as path from "path";

Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);

/**
 * Remotion bundles with webpack, which does not read `paths` from tsconfig.
 * The `@engine/*` aliases therefore have to be declared again here, or the
 * renderer cannot import the timeline schema it is built around.
 */
// The config file is evaluated from inside @remotion/cli, so `__dirname` points
// there rather than at the project. Resolve against the working directory.
const PROJECT_ROOT = process.cwd();
// `packages/` lives in `server/` (it's shared engine code, not client UI) —
// see server/tsconfig.json and client/tsconfig.json's matching `@engine/*` path.
const PACKAGES_DIR = path.resolve(PROJECT_ROOT, "../server/packages");

const enginePackageAliases = Object.fromEntries(
  fs
    .readdirSync(PACKAGES_DIR, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => [`@engine/${entry.name}`, path.join(PACKAGES_DIR, entry.name, "src")]),
);

Config.overrideWebpackConfig((config) => ({
  ...config,
  resolve: {
    ...config.resolve,
    alias: {
      ...config.resolve?.alias,
      ...enginePackageAliases,
      "@": path.resolve(PROJECT_ROOT, "src"),
    },
    // Package sources use ESM-style `./events.js` specifiers that resolve to
    // `.ts` files on disk. tsc and tsx handle this natively; webpack must be
    // told explicitly.
    extensionAlias: {
      ...config.resolve?.extensionAlias,
      ".js": [".ts", ".tsx", ".js"],
    },
  },
}));
