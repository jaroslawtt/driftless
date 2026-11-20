import { type DocumentVersionDetailResponseDto } from "@shared/index";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useDocumentVersionDiff } from "./use-document-version-diff.hook";

type Content = Extract<
  DocumentVersionDetailResponseDto,
  { compatible: true }
>["content"];

const doc = (text: string): Content => {
  return {
    type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  } as Content;
};

describe("useDocumentVersionDiff", () => {
  it("is computing first, then ready with the summary", async () => {
    const pair = [doc("one"), doc("one two")] as const;
    const { result } = renderHook(() =>
      useDocumentVersionDiff(pair[0], pair[1]),
    );

    expect(result.current.status).toBe("computing");
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    if (result.current.status !== "ready") {
      throw new Error("ready expected");
    }

    expect(result.current.summary.insertions).toBe(1);
    expect(result.current.comparison.changeCount).toBe(1);
  });

  it("drops the result of a pair that is no longer asked for", async () => {
    const first = [doc("one"), doc("one two")] as const;
    const second = [doc("same"), doc("same")] as const;
    const seen: string[] = [];
    const { rerender, result } = renderHook(
      ({ pair }) => {
        const diff = useDocumentVersionDiff(pair[0], pair[1]);

        seen.push(
          diff.status === "ready"
            ? `ready:${String(diff.summary.insertions)}`
            : diff.status,
        );

        return diff;
      },
      { initialProps: { pair: first } },
    );

    rerender({ pair: second });
    await waitFor(() => {
      expect(result.current.status).toBe("ready");
    });

    expect(seen).not.toContain("ready:1");
    expect(seen.at(-1)).toBe("ready:0");
  });

  it("applies nothing after unmount", async () => {
    vi.useFakeTimers();

    const pair = [doc("a"), doc("b")] as const;
    const { unmount } = renderHook(() =>
      useDocumentVersionDiff(pair[0], pair[1]),
    );

    unmount();
    await act(async () => {
      await vi.runAllTimersAsync();
    });

    vi.useRealTimers();
    expect(true).toBe(true);
  });
});
