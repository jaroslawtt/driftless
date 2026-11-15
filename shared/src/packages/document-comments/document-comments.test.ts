import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  documentCommentAnchorValidationSchema,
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
