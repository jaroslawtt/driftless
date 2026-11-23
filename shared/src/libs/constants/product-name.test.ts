import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

// The product name has one home, PRODUCT_NAME. The product was called
// "Syncpad" before; this scan keeps that name out of the source.
const ROOT = path.resolve(__dirname, "../../../..");
const SCANNED = ["frontend/src", "backend/src", "shared/src", "e2e"] as const;
const OLD_NAME = ["Sync", "pad"].join("");
const IGNORED = new Set(["node_modules", "results", ".next"]);

const walk = (directory: string): string[] =>
  readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (IGNORED.has(entry.name)) {
      return [];
    }

    const full = path.join(directory, entry.name);

    return entry.isDirectory() ? walk(full) : [full];
  });

describe("product name", () => {
  it("never writes the old name in the source", () => {
    const offenders = SCANNED.flatMap((directory) =>
      walk(path.join(ROOT, directory)),
    )
      .filter((file) => /\.(?:tsx?|mjs|json|css)$/.test(file))
      .filter((file) => readFileSync(file, "utf8").includes(OLD_NAME))
      .map((file) => path.relative(ROOT, file));

    expect(offenders).toEqual([]);
  });
});
