import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import tsconfigPaths from "vite-tsconfig-paths";
import { tanstackRouter } from "@tanstack/router-plugin/vite";

export default defineConfig({
  plugins: [
    tanstackRouter({ target: "react", autoCodeSplitting: true }),
    react(),
    tailwindcss(),
    // `@engine/*` (packages/) lives in ../server, outside this project's
    // tsconfig include, so it must be listed explicitly — otherwise
    // vite-tsconfig-paths only resolves the alias for the first import hop
    // and fails once a package file itself imports another `@engine/*` package.
    tsconfigPaths({ projects: ["./tsconfig.json", "../server/tsconfig.json"] }),
  ],
  server: {
    proxy: {
      "/api": { target: "http://localhost:4500", changeOrigin: true },
      "/uploads": { target: "http://localhost:4500", changeOrigin: true },
    },
  },
});
