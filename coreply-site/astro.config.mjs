// @ts-check
import { defineConfig } from "astro/config";

import cloudflare from "@astrojs/cloudflare";

import tailwindcss from "@tailwindcss/vite";
import { locales } from "./src/i18n/locales";
import react from "@astrojs/react";
import { lingui } from "@lingui/vite-plugin";
import { uniwind } from "uniwind/vite";
import { rnw } from "vite-plugin-rnw";
import { fileURLToPath } from "node:url";

const rnwPlugins = rnw()
  .flat(Infinity)
  .filter((plugin) => !plugin.name?.startsWith("vite:react"));

/** @returns {import("vite").Plugin} */
function clientOnlyNativeDependencies() {
  const browserEntries = new Set([
    "react-native-web",
    "coreply-shared-components > react-native-web",
  ]);

  return {
    name: "client-only-native-dependencies",
    configEnvironment: {
      order: "post",
      handler(name, config) {
        if (name === "client") return;

        config.optimizeDeps.exclude = [
          ...(config.optimizeDeps.exclude ?? []),
          "coreply-shared-components",
          "react-native-web",
          "uniwind",
          "react-native",
        ];
        config.optimizeDeps.include = config.optimizeDeps.include?.filter(
          (entry) => !browserEntries.has(entry),
        );
      },
    },
  };
}

// https://astro.build/config
export default defineConfig({
  session: false,
  i18n: {
    locales: locales.map(({ id }) => id),
    defaultLocale: "en",
    routing: { prefixDefaultLocale: false },
  },
  adapter: cloudflare({
    prerenderEnvironment: "node",
    platformProxy: {
      enabled: true,
    },

    imageService: "cloudflare",
  }),

  vite: {
    environments: {
      client: {
        optimizeDeps: {
          include: ["coreply-shared-components > react-native-web"],
          rolldownOptions: { moduleTypes: { ".mjs": "jsx" } },
        },
      },
    },
    resolve: {
      tsconfigPaths: true,
      alias: [
        {
          find: /^lucide-react-native$/,
          replacement: fileURLToPath(import.meta.resolve("lucide-react")),
        },
      ],
      dedupe: [
        "react",
        "react-dom",
        "@lingui/core",
        "@lingui/react",
        "@tanstack/react-query",
        "uniwind",
        "react-native-web",
      ],
    },
    server: { fs: { allow: [".."] } },
    plugins: [
      {
        name: "native-dev-flag",
        config(_, { command, mode }) {
          return { define: { __DEV__: JSON.stringify(command === "serve" && mode !== "production") } };
        },
      },
      lingui({ macroTransform: true }),
      tailwindcss(),
      ...rnwPlugins,
      uniwind({ cssEntryFile: "./src/styles/global.css" }),
      clientOnlyNativeDependencies(),
    ],
  },
  integrations: [react()],
});
