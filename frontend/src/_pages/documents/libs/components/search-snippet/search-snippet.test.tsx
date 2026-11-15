import { cleanup, render } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { SearchSnippet } from "./search-snippet";

afterEach(cleanup);

const draw = (
  text: string,
  matches: [number, number][],
): { root: HTMLElement; marks: (string | null)[] } => {
  const { container } = render(<SearchSnippet snippet={{ text, matches }} />);
  const root = container.querySelector<HTMLElement>(
    "[data-slot=search-snippet]",
  );

  if (root === null) {
    throw new Error("no snippet");
  }

  return {
    root,
    marks: [...root.querySelectorAll("mark")].map((mark) => mark.textContent),
  };
};

describe("SearchSnippet", () => {
  it("marks a match at the start and one at the end", () => {
    const { root, marks } = draw("budget for the budget", [
      [0, 6],
      [15, 21],
    ]);

    expect(marks).toEqual(["budget", "budget"]);
    expect(root).toHaveTextContent("budget for the budget");
  });

  it("marks several matches and keeps the text between them", () => {
    const { root, marks } = draw("a plan and a plan", [
      [2, 6],
      [13, 17],
    ]);

    expect(marks).toEqual(["plan", "plan"]);
    expect(root.textContent).toBe("a plan and a plan");
  });

  it("has no mark without matches", () => {
    const { root, marks } = draw("plain text", []);

    expect(marks).toEqual([]);
    expect(root.textContent).toBe("plain text");
  });

  it("counts ranges in UTF-16 units, so an emoji before a match shifts it by two", () => {
    const { root, marks } = draw("😀 plan", [[3, 7]]);

    expect(marks).toEqual(["plan"]);
    expect(root.textContent).toBe("😀 plan");
  });

  it("shows markup as text and never makes elements from it", () => {
    const text = "<script>alert(1)</script> plan <b>x</b>";
    const { root, marks } = draw(text, [[26, 30]]);

    expect(marks).toEqual(["plan"]);
    expect(root.textContent).toBe(text);
    expect(root.querySelector("script, b")).toBeNull();
  });

  it("joins overlapping ranges and ignores ones outside the text", () => {
    const { root, marks } = draw("abcdef", [
      [3, 5],
      [0, 4],
      [10, 12],
    ]);

    expect(marks).toEqual(["abcde"]);
    expect(root.textContent).toBe("abcdef");
  });

  it("clamps to two lines and uses the muted text colour", () => {
    const { root } = draw("x", []);

    expect(root).toHaveClass("line-clamp-2", "text-foreground-600");
  });
});
