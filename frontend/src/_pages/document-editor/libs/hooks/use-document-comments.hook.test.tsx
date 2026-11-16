import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useDocumentComments } from "./use-document-comments.hook";
import { documentCommentsListAction } from "~/packages/document-comments/document-comments";

vi.mock("~/packages/document-comments/document-comments", () => ({
  documentCommentDeleteAction: vi.fn(),
  documentCommentEditAction: vi.fn(),
  documentCommentReopenAction: vi.fn(),
  documentCommentReplyAction: vi.fn(),
  documentCommentResolveAction: vi.fn(),
  documentCommentsListAction: vi.fn(),
  documentCommentThreadCreateAction: vi.fn(),
  documentCommentThreadGetAction: vi.fn(),
}));

// The count of calls out is kept per epoch (ticket comments/04, round 1):
// a late answer of a closed panel must neither land nor unbalance the count
// of the panel that is open now.

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const GENERATION = "7a1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";
const USER_ID = "11111111-1111-4111-8111-111111111111";

const THREAD = {
  id: "00000000-0000-4000-8000-000000000001",
  generation: GENERATION,
  anchor: { start: "AAAA", end: "AAAA" },
  quote: "Quote",
  status: "open" as const,
  author: { id: USER_ID, fullName: "Ada Lovelace" },
  version: 1,
  createdAt: "2026-11-01T10:00:00.000Z",
  updatedAt: "2026-11-01T10:00:00.000Z",
  resolvedAt: null,
  resolvedBy: null,
  commentCount: 1,
  firstComment: {
    id: "00000000-0000-4000-8000-000000000100",
    author: { id: USER_ID, fullName: "Ada Lovelace" },
    body: "First",
    createdAt: "2026-11-01T10:00:00.000Z",
    editedAt: null,
    mentions: [],
  },
};

type ListAnswer = Awaited<ReturnType<typeof documentCommentsListAction>>;

const listOf = (threads: (typeof THREAD)[]): ListAnswer => {
  return {
    status: "success",
    data: { generation: GENERATION, threads, nextCursor: null },
  };
};

const subscribeToComments = (): (() => void) => {
  return () => undefined;
};

afterEach(() => {
  vi.clearAllMocks();
});

describe("useDocumentComments: calls out across panel cycles", () => {
  it("drops a read still out after two open/close cycles", async () => {
    const resolvers: ((answer: ListAnswer) => void)[] = [];

    vi.mocked(documentCommentsListAction).mockImplementation(() => {
      return new Promise<ListAnswer>((resolve) => {
        resolvers.push(resolve);
      });
    });

    const { result } = renderHook(() => {
      return useDocumentComments({
        documentId: DOCUMENT_ID,
        isEnabled: true,
        subscribeToComments,
        userId: USER_ID,
      });
    });

    // Cycle 1: a read (0) is out when the panel closes; the close reads
    // again (1). Cycle 2 opens: a read (2).
    act(() => result.current.open());
    act(() => result.current.close());
    act(() => result.current.open());

    expect(resolvers).toHaveLength(3);

    // The first two settle: with a count that went below what is really
    // out, the old code saw nothing out when the panel closed again.
    await act(async () => {
      resolvers[0]?.(listOf([]));
      resolvers[1]?.(listOf([]));
      await Promise.resolve();
    });

    act(() => result.current.close());

    // The answer of the read that was out when the panel closed again.
    await act(async () => {
      resolvers[2]?.(listOf([THREAD]));
      await Promise.resolve();
    });

    expect(result.current.openThreads).toEqual([]);
  });
});
