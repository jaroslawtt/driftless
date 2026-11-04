import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { DOCUMENT_COLORS } from "./constants";

const globals = readFileSync(
  path.resolve(__dirname, "../../../../app/globals.css"),
  "utf8",
);

describe("токены цветов документа", () => {
  it.each(DOCUMENT_COLORS)(
    "%s: есть --document-%s, --document-%s-tint и классы темы",
    (key) => {
      expect(globals).toContain(`--document-${key}:`);
      expect(globals).toContain(`--document-${key}-tint:`);
      expect(globals).toContain(`--color-document-${key}: var(`);
      expect(globals).toContain(`--color-document-${key}-tint: var(`);
    },
  );
});
