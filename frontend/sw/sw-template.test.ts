import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const source = readFileSync(join(__dirname, "sw.template.js"), "utf8");

// Sign out does not touch Cache Storage (ADR-0023, decision 1; ticket
// offline-first/07): it holds only code. This keeps that true: the one
// writer of the cache is the install step's precache, never a fetch handler.
describe("sw.template.js", () => {
  it("writes to the cache only in the install precache, never from a fetch", () => {
    const writes = source.match(/\.put\(/g) ?? [];
    const precache = source.slice(
      source.indexOf("const precache"),
      source.search(/addEventListener\("install"/),
    );
    const handlers = source.slice(source.indexOf("const answerNavigation"));

    expect(writes).toHaveLength(1);
    expect(precache).toContain("cache.put(");
    expect(handlers).not.toMatch(/\.(put|add|addAll)\(/);
  });

  it("precaches only the shell, static files, fonts and icons", () => {
    expect(source).toContain("OFFLINE_SHELL_PATH");
    expect(source).toContain("ICON_PATHS");
    expect(source).not.toMatch(/\/api\/|\/documents\//);
  });
});
