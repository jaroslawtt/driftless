import { join } from "node:path";
import { build } from "vite";

// `diffDocumentContent` of @shared as one browser script that sets
// `window.diffDocumentContent`, so the timing scenario can run the function
// alone in Chromium, the way ADR-0027 measured it (ticket version-diff/05).
const SHARED = join(import.meta.dirname, "../../shared/src");

const buildDiffBundle = async (): Promise<string> => {
  const output = await build({
    configFile: false,
    logLevel: "silent",
    root: SHARED,
    resolve: { alias: { "~": SHARED, "@shared": SHARED } },
    build: {
      write: false,
      minify: false,
      lib: {
        entry: join(import.meta.dirname, "diff-entry.ts"),
        formats: ["iife"],
        name: "diffBundle",
        fileName: "diff-bundle",
      },
    },
  });
  const results = Array.isArray(output) ? output : [output];
  const first = results[0];

  if (first === undefined || !("output" in first)) {
    throw new Error("The diff bundle has no output");
  }
  const chunk = first.output.find((item) => item.type === "chunk");

  if (chunk === undefined || chunk.type !== "chunk") {
    throw new Error("The diff bundle has no chunk");
  }

  return chunk.code;
};

export { buildDiffBundle };
