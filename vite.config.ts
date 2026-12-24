import { defineConfig, type Plugin } from "vitest/config";
import { viteSingleFile } from "vite-plugin-singlefile";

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

/**
 * Browsers keep a script at one byte a character only while all of it is Latin-1. A single arrow or Arabic
 * letter would double the 50 MB of media inside, so those characters are written as escapes.
 */
function narrowScript(): Plugin {
  return {
    name: "narrow-script",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== "chunk") continue;
        // An escape after a backslash, or in raw text, would mean something else.
        if (/\\[^\x00-\x7f]|String\.raw/.test(chunk.code)) this.error("the script holds text that narrowScript cannot escape");
        chunk.code = chunk.code.replace(/[^\x00-\x7f]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`);
      }
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [stripThreeNamespaceUrl(), narrowScript(), viteSingleFile()],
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
