import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  DocumentCommentErrorCode,
  DocumentCommentLimit,
  DocumentCommentUnprocessableCode,
  documentCommentAnchorValidationSchema,
  documentCommentEditValidationSchema,
  documentMentionableQueryValidationSchema,
  documentMentionableValidationSchema,
  documentCommentValidationSchema,
  documentCommentBodyValidationSchema,
  documentCommentListQueryValidationSchema,
  documentCommentQuoteValidationSchema,
  documentCommentReplyValidationSchema,
  documentCommentRequestIdValidationSchema,
  documentCommentThreadCreateValidationSchema,
} from "./document-comments";

const toBase64 = (bytes: Uint8Array): string =>
  Buffer.from(bytes).toString("base64");

describe("comment body", () => {
  it("trims and counts code points", () => {
    expect(documentCommentBodyValidationSchema.parse("  hi  ")).toBe("hi");
    expect(documentCommentBodyValidationSchema.parse("📄".repeat(2000))).toBe(
      "📄".repeat(2000),
    );
    expect(
      documentCommentBodyValidationSchema.safeParse("📄".repeat(2001)).success,
    ).toBe(false);
    expect(
      documentCommentBodyValidationSchema.safeParse("a".repeat(2000)).success,
    ).toBe(true);
    expect(
      documentCommentBodyValidationSchema.safeParse("a".repeat(2001)).success,
    ).toBe(false);
  });

  it("refuses empty text, control characters and lone surrogates", () => {
    for (const body of ["", "   ", "a\u0000b", "a\tb", "a\rb", "\ud800"]) {
      expect(documentCommentBodyValidationSchema.safeParse(body).success).toBe(
        false,
      );
    }
  });

  it("allows a line feed", () => {
    expect(documentCommentBodyValidationSchema.parse("a\nb")).toBe("a\nb");
  });
});

describe("quote", () => {
  it("allows up to 200 code points and no control characters", () => {
    expect(documentCommentQuoteValidationSchema.safeParse("").success).toBe(
      true,
    );
    expect(
      documentCommentQuoteValidationSchema.safeParse("📄".repeat(200)).success,
    ).toBe(true);
    expect(
      documentCommentQuoteValidationSchema.safeParse("📄".repeat(201)).success,
    ).toBe(false);
    expect(documentCommentQuoteValidationSchema.safeParse("a\nb").success).toBe(
      false,
    );
    expect(
      documentCommentQuoteValidationSchema.safeParse("\ud800").success,
    ).toBe(false);
  });
});

describe("anchor", () => {
  const text = new Y.Doc().getXmlFragment("default");
  const relative = toBase64(
    Y.encodeRelativePosition(Y.createRelativePositionFromTypeIndex(text, 0)),
  );

  it("takes base64 positions of at most 256 bytes", () => {
    const big = toBase64(new Uint8Array(257));
    const edge = toBase64(new Uint8Array(256));

    expect(
      documentCommentAnchorValidationSchema.safeParse({
        start: relative,
        end: relative,
      }).success,
    ).toBe(true);
    expect(
      documentCommentAnchorValidationSchema.safeParse({
        start: edge,
        end: edge,
      }).success,
    ).toBe(true);
    expect(
      documentCommentAnchorValidationSchema.safeParse({
        start: big,
        end: edge,
      }).success,
    ).toBe(false);
  });

  it("refuses non-base64, empty and extra keys", () => {
    for (const value of [
      { start: "", end: relative },
      { start: "!!", end: relative },
      { start: relative },
      { start: relative, end: relative, x: 1 },
    ]) {
      expect(
        documentCommentAnchorValidationSchema.safeParse(value).success,
      ).toBe(false);
    }
  });
});

describe("request id and bodies", () => {
  it("takes a lowercase UUID only", () => {
    const id = crypto.randomUUID();

    expect(documentCommentRequestIdValidationSchema.safeParse(id).success).toBe(
      true,
    );
    expect(
      documentCommentRequestIdValidationSchema.safeParse(id.toUpperCase())
        .success,
    ).toBe(false);
    expect(
      documentCommentRequestIdValidationSchema.safeParse("x").success,
    ).toBe(false);
  });

  it("is strict about extra keys and trims the body", () => {
    expect(
      documentCommentReplyValidationSchema.safeParse({
        requestId: crypto.randomUUID(),
        body: "hi",
        extra: true,
      }).success,
    ).toBe(false);
    expect(
      documentCommentThreadCreateValidationSchema.safeParse({
        requestId: crypto.randomUUID(),
        generation: crypto.randomUUID(),
        anchor: { start: "AA==", end: "AA==" },
        quote: "q",
        body: " hi ",
      }),
    ).toMatchObject({ success: true, data: { body: "hi" } });
  });
});

describe("list query", () => {
  it("defaults, bounds and the cursor", () => {
    expect(documentCommentListQueryValidationSchema.parse({})).toEqual({
      status: "open",
      pageSize: 20,
    });
    for (const query of [
      { pageSize: "51" },
      { pageSize: "0" },
      { status: "all" },
      { before: "x", status: "resolved" },
      { before: `2026-01-01T00:00:00.000000Z_${crypto.randomUUID()}` },
    ]) {
      expect(
        documentCommentListQueryValidationSchema.safeParse(query).success,
      ).toBe(false);
    }
    expect(
      documentCommentListQueryValidationSchema.safeParse({
        status: "resolved",
        before: `2026-01-01T00:00:00.000000Z_${crypto.randomUUID()}`,
      }).success,
    ).toBe(true);
  });
});

describe("mentions", () => {
  const userId = crypto.randomUUID();
  const reply = (body: string, mentions?: unknown) =>
    documentCommentReplyValidationSchema.safeParse({
      requestId: crypto.randomUUID(),
      body,
      ...(mentions === undefined ? {} : { mentions }),
    });
  const range = (start: number, end: number) => ({ userId, start, end });

  it("are optional and keep their order", () => {
    expect(reply("hi")).toMatchObject({ success: true });
    expect(reply("@Ada Lovelace", [range(0, 4)])).toMatchObject({
      success: true,
      data: { mentions: [range(0, 4)] },
    });
    expect(
      documentCommentEditValidationSchema.safeParse({ body: "x" }).success,
    ).toBe(true);
  });

  it("allow at most 20", () => {
    const body = "x".repeat(60);
    const ranges = (count: number) =>
      Array.from({ length: count }, (_, index) =>
        range(index * 2, index * 2 + 1),
      );

    expect(DocumentCommentLimit.MENTIONS_MAX).toBe(20);
    expect(reply(body, ranges(20)).success).toBe(true);
    expect(reply(body, ranges(21)).success).toBe(false);
  });

  it("must lie inside the trimmed body, in code points, and not overlap", () => {
    expect(reply("  @Ada  ", [range(0, 4)]).success).toBe(true);
    expect(reply("  @Ada  ", [range(0, 5)]).success).toBe(false);
    expect(reply("📄📄 @Ada", [range(3, 7)]).success).toBe(true);
    expect(reply("📄📄 @Ada", [range(3, 8)]).success).toBe(false);
    expect(reply("@Ada @Bob", [range(0, 4), range(4, 9)]).success).toBe(true);
    expect(reply("@Ada @Bob", [range(0, 5), range(4, 9)]).success).toBe(false);
    // Unsorted input is checked in text order.
    expect(reply("@Ada @Bob", [range(5, 9), range(0, 4)]).success).toBe(true);
  });

  it("refuse an empty or negative range, extra keys and a bad id", () => {
    expect(reply("@Ada", [range(2, 2)]).success).toBe(false);
    expect(reply("@Ada", [range(3, 1)]).success).toBe(false);
    expect(reply("@Ada", [range(-1, 2)]).success).toBe(false);
    expect(reply("@Ada", [range(0.5, 2)]).success).toBe(false);
    expect(reply("@Ada", [{ ...range(0, 2), name: "Ada" }]).success).toBe(
      false,
    );
    expect(reply("@Ada", [{ userId: "x", start: 0, end: 2 }]).success).toBe(
      false,
    );
    expect(reply("@Ada", "Ada").success).toBe(false);
  });

  it("are part of the thread create and edit requests, not of anything else", () => {
    const create = documentCommentThreadCreateValidationSchema.safeParse({
      requestId: crypto.randomUUID(),
      generation: crypto.randomUUID(),
      anchor: { start: "AA==", end: "AA==" },
      quote: "q",
      body: "@Ada",
      mentions: [range(0, 4)],
    });

    expect(create.success).toBe(true);
    expect(
      documentCommentEditValidationSchema.safeParse({
        body: "@Ada",
        mentions: [range(0, 5)],
      }).success,
    ).toBe(false);
  });

  it("show in a comment's answer as ids and ranges without a name", () => {
    const comment = {
      id: crypto.randomUUID(),
      author: null,
      body: "@Ada",
      createdAt: "2026-11-01T10:00:00.000Z",
      editedAt: null,
      mentions: [range(0, 4)],
    };

    expect(documentCommentValidationSchema.safeParse(comment).success).toBe(
      true,
    );
    expect(
      documentCommentValidationSchema.safeParse({
        ...comment,
        mentions: [{ ...range(0, 4), email: "a@b.c" }],
      }).success,
    ).toBe(false);
  });

  it("keep invalid-mention out of the 409 codes", () => {
    expect(DocumentCommentUnprocessableCode.INVALID_MENTION).toBe(
      "invalid-mention",
    );
    expect(Object.values(DocumentCommentErrorCode)).not.toContain(
      "invalid-mention",
    );
  });
});

describe("mentionable", () => {
  it("takes q of 0 to 100 code points without control characters", () => {
    const parse = (q: unknown) =>
      documentMentionableQueryValidationSchema.safeParse(
        q === undefined ? {} : { q },
      );

    expect(parse(undefined)).toMatchObject({ success: true, data: { q: "" } });
    expect(parse("").success).toBe(true);
    expect(parse("a".repeat(100)).success).toBe(true);
    expect(parse("a".repeat(101)).success).toBe(false);
    expect(parse("📄".repeat(100)).success).toBe(true);
    expect(parse("📄".repeat(101)).success).toBe(false);
    expect(parse("a\u0000").success).toBe(false);
    expect(parse("a\nb").success).toBe(false);
    expect(parse("\ud800").success).toBe(false);
    expect(
      documentMentionableQueryValidationSchema.safeParse({ q: "a", x: 1 })
        .success,
    ).toBe(false);
  });

  it("answers ids and names only", () => {
    const item = { id: crypto.randomUUID(), fullName: "Ada" };

    expect(
      documentMentionableValidationSchema.safeParse({ items: [item] }).success,
    ).toBe(true);
    expect(
      documentMentionableValidationSchema.safeParse({
        items: [{ ...item, email: "a@b.c" }],
      }).success,
    ).toBe(false);
  });
});
