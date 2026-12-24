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

/**
 * three.js names the XHTML namespace when it creates a canvas. In an HTML page
 * `createElement` makes the same element, and the release stays free of URLs.
 */
function stripThreeNamespaceUrl(): Plugin {
  const call = /document\.createElementNS\(\s*(['"])http:\/\/www\.w3\.org\/1999\/xhtml\1\s*,\s*name\s*\)/g;
  return {
    name: "strip-three-namespace-url",
    transform(code, id) {
      if (!/[\\/]three[\\/]build[\\/]three\.core\.js/.test(id)) return null;
      const out = code.replace(call, "document.createElement( name )");
      if (out === code) this.error("three.js changed createElementNS; update stripThreeNamespaceUrl");
      return { code: out, map: null };
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [stripTsParticlesDocUrl(), stripThreeNamespaceUrl(), viteSingleFile()],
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
