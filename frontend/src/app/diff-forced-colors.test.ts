import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(__dirname, "globals.css"), "utf8");
const MARKER = "@media (forced-colors: active)";

// The text of every forced-colours media block, braces matched.
const getForcedColorsBlocks = (): string[] => {
  const blocks: string[] = [];
  let from = css.indexOf(MARKER);

  while (from !== -1) {
    const start = css.indexOf("{", from);
    let depth = 0;
    let index = start;

    for (; index < css.length; index += 1) {
      if (css[index] === "{") {
        depth += 1;
      } else if (css[index] === "}") {
        depth -= 1;

        if (depth === 0) {
          break;
        }
      }
    }

    blocks.push(css.slice(start, index + 1));
    from = css.indexOf(MARKER, index);
  }

  return blocks;
};

describe("Changes view in forced colours", () => {
  it("draws the deletion sign in CanvasText, as specific as the red rule", () => {
    // The red rule is `del[data-diff] .diff-sign`; a plain `.diff-sign` in
    // forced colours would lose to it.
    const rule =
      /del\[data-diff\] \.diff-sign\s*\{[^}]*color:\s*CanvasText\s*;/;

    expect(getForcedColorsBlocks().some((block) => rule.test(block))).toBe(
      true,
    );
  });
});
