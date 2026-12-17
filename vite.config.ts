import { defineConfig, type Plugin } from "vitest/config";
import { viteSingleFile } from "vite-plugin-singlefile";

/**
 * Strips the non-runtime docs link in @tsparticles/engine's error formatter so
 * the self-contained single-file release stays strictly free of http(s) URLs.
 */
function stripTsParticlesDocUrl(): Plugin {
  return {
    name: "strip-tsparticles-doc-url",
    transform(code, id) {
      if (!id.includes("@tsparticles") || !code.includes("https://particles.js.org/")) return null;
      return { code: code.replaceAll("https://particles.js.org/", "particles.js.org/"), map: null };
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [stripTsParticlesDocUrl(), viteSingleFile()],
  build: {
    target: "es2022",
    cssCodeSplit: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 2_000,
    sourcemap: false,
    outDir: "dist",
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts"],
  },
});
