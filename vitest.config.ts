import { loadEnvConfig } from "@next/env";
import { defineConfig } from "vitest/config";

import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(path.join(__dirname, "package.json"));
const deckEntry = require.resolve("@deck.gl/core");
const shaderEntry = require.resolve("@luma.gl/shadertools", {
  paths: [deckEntry],
});
const wgslEntry = require.resolve("wgsl_reflect", { paths: [shaderEntry] });

loadEnvConfig(__dirname);

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), tsconfigPaths()],
  resolve: {
    alias: [
      {
        find: /^wgsl_reflect$/,
        replacement: path.join(
          path.dirname(wgslEntry),
          "wgsl_reflect.module.js",
        ),
      },
    ],
  },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    exclude: ["src/**/*.benchmark.test.ts", "src/**/*.benchmark.test.tsx"],
    environmentMatchGlobs: [
      ["src/**/*.test.tsx", "jsdom"],
      ["src/**/*.integration.test.ts", "jsdom"],
      ["src/**/*.test.ts", "node"],
    ],
    dir: __dirname,
    deps: {
      interopDefault: true,
    },
    // @epanet-js/ejsdb is a workspace package that ships raw .ts (with `?raw`
    // SQL imports), so it must be transformed by Vite rather than externalized.
    server: {
      deps: {
        inline: [/@epanet-js\//, /@deck\.gl\//, /@luma\.gl\//, /wgsl_reflect/],
      },
    },
    globals: true,
    setupFiles: [
      "./test/setup.ts",
      "./src/__helpers__/feature-flags.ts",
      "./src/__helpers__/locale.ts",
    ],
    coverage: {
      reporter: ["text", "json", "html"],
    },
  },
});
