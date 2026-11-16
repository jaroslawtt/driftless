import { describe, expect, it } from "vitest";
import {
  applyMentionTextChange,
  type CommentDraftMention,
  fromCommentMentions,
  getCommentBodySegments,
  getMentionTrigger,
  insertMention,
  toCommentRequestMentions,
} from "./comment-mentions.helper";

const ADA = "11111111-1111-4111-8111-111111111111";
const ALAN = "22222222-2222-4222-8222-222222222222";

describe("getMentionTrigger", () => {
  it("opens for an @ at the start of the text and of a word", () => {
    expect(getMentionTrigger("@Ad", 3, [])).toEqual({ start: 0, query: "Ad" });
    expect(getMentionTrigger("hi @", 4, [])).toEqual({ start: 3, query: "" });
    expect(getMentionTrigger("hi\n@A", 5, [])).toEqual({
      start: 3,
      query: "A",
    });
  });

  it("does not open inside a word or after whitespace in the query", () => {
    expect(getMentionTrigger("mail@x", 6, [])).toBeNull();
    expect(getMentionTrigger("@Ada Lo", 7, [])).toBeNull();
    expect(getMentionTrigger("no at", 5, [])).toBeNull();
  });

  it("reads only up to the caret", () => {
    expect(getMentionTrigger("@Adam later", 3, [])).toEqual({
      start: 0,
      query: "Ad",
    });
  });

  it("does not open on an @ that starts a chosen mention", () => {
    const mentions = [{ userId: ADA, start: 0, end: 4 }];

    expect(getMentionTrigger("@Ada", 4, mentions)).toBeNull();
  });

  it("refuses a query past 100 code points", () => {
    expect(getMentionTrigger(`@${"a".repeat(101)}`, 102, [])).toBeNull();
    expect(getMentionTrigger(`@${"a".repeat(100)}`, 101, [])).not.toBeNull();
  });
});

describe("applyMentionTextChange", () => {
  const mentions: CommentDraftMention[] = [{ userId: ADA, start: 3, end: 7 }];

  it("keeps a mention when text is typed before it, shifted", () => {
    expect(
      applyMentionTextChange("hi @Ada ok", "hey @Ada ok", mentions, 3),
    ).toEqual([{ userId: ADA, start: 4, end: 8 }]);
  });

  it("keeps a mention when text after it changes", () => {
    expect(
      applyMentionTextChange("hi @Ada ok", "hi @Ada okay", mentions, 12),
    ).toEqual(mentions);
  });

  it("drops a mention when a character inside it is typed", () => {
    expect(
      applyMentionTextChange("hi @Ada ok", "hi @Axda ok", mentions, 6),
    ).toEqual([]);
  });

  it("drops a mention when part of it is deleted", () => {
    expect(
      applyMentionTextChange("hi @Ada ok", "hi @Aa ok", mentions, 5),
    ).toEqual([]);
  });

  it("drops a mention when a word is joined to its end", () => {
    expect(
      applyMentionTextChange("hi @Ada ok", "hi @Adam ok", mentions, 8),
    ).toEqual([]);
  });

  it("keeps a mention when the space after it is deleted", () => {
    expect(
      applyMentionTextChange("hi @Ada ok", "hi @Adaok", mentions, 7),
    ).toEqual(mentions);
  });

  it("drops a mention that a replaced selection covers", () => {
    expect(
      applyMentionTextChange("hi @Ada ok", "hi X ok", mentions, 4),
    ).toEqual([]);
  });

  it("tells which of two equal runs changed by the caret", () => {
    const both: CommentDraftMention[] = [
      { userId: ADA, start: 0, end: 4 },
      { userId: ALAN, start: 5, end: 9 },
    ];
    // Backspace of the second "a": the caret sits at 8.
    const result = applyMentionTextChange("@Ada @Ada!", "@Ada @Ad!", both, 8);

    expect(result).toEqual([{ userId: ADA, start: 0, end: 4 }]);
  });

  it("returns the same list when nothing changed", () => {
    expect(applyMentionTextChange("a", "a", mentions, 1)).toBe(mentions);
  });
});

describe("insertMention", () => {
  it("replaces the typed @query with the name and a space", () => {
    const result = insertMention(
      "hi @Ad there",
      [],
      { start: 3, query: "Ad" },
      6,
      { id: ADA, fullName: "Ada Lovelace" },
    );

    expect(result.text).toBe("hi @Ada Lovelace  there");
    expect(result.mentions).toEqual([{ userId: ADA, start: 3, end: 16 }]);
    expect(result.caret).toBe(17);
  });

  it("shifts the mentions after the replaced text", () => {
    const result = insertMention(
      "@A @Alan",
      [{ userId: ALAN, start: 3, end: 8 }],
      { start: 0, query: "A" },
      2,
      { id: ADA, fullName: "Ada" },
    );

    expect(result.text).toBe("@Ada  @Alan");
    expect(result.mentions).toEqual([
      { userId: ADA, start: 0, end: 4 },
      { userId: ALAN, start: 6, end: 11 },
    ]);
  });
});

describe("toCommentRequestMentions", () => {
  it("counts code points of the trimmed body, not UTF-16 units", () => {
    // "😀" is two UTF-16 units and one code point.
    const text = "😀 @Ada";
    const result = toCommentRequestMentions(text, [
      { userId: ADA, start: 3, end: 7 },
    ]);

    expect(result.body).toBe("😀 @Ada");
    expect(result.mentions).toEqual([{ userId: ADA, start: 2, end: 6 }]);
  });

  it("subtracts leading whitespace before counting", () => {
    const text = "  \n😀😀 @Ada  ";
    const start = text.indexOf("@");
    const result = toCommentRequestMentions(text, [
      { userId: ADA, start, end: start + 4 },
    ]);

    expect(result.body).toBe("😀😀 @Ada");
    expect(result.mentions).toEqual([{ userId: ADA, start: 3, end: 7 }]);
    expect(Array.from(result.body).slice(3, 7).join("")).toBe("@Ada");
  });

  it("drops a range that falls outside the trimmed body", () => {
    expect(
      toCommentRequestMentions("  hi", [{ userId: ADA, start: 0, end: 2 }])
        .mentions,
    ).toEqual([]);
  });

  it("sends the ranges in order", () => {
    const result = toCommentRequestMentions("@A @B", [
      { userId: ALAN, start: 3, end: 5 },
      { userId: ADA, start: 0, end: 2 },
    ]);

    expect(result.mentions.map(({ userId }) => userId)).toEqual([ADA, ALAN]);
  });
});

describe("fromCommentMentions", () => {
  it("turns code points into UTF-16 indexes", () => {
    const body = "😀 @Ada";

    expect(
      fromCommentMentions(body, [{ userId: ADA, start: 2, end: 6 }]),
    ).toEqual([{ userId: ADA, start: 3, end: 7 }]);
  });

  it("is the inverse of toCommentRequestMentions", () => {
    const body = "a😀b @Ada 😀 @Alan";
    const drafted = fromCommentMentions(body, [
      { userId: ADA, start: 4, end: 8 },
      { userId: ALAN, start: 11, end: 16 },
    ]);

    expect(toCommentRequestMentions(body, drafted).mentions).toEqual([
      { userId: ADA, start: 4, end: 8 },
      { userId: ALAN, start: 11, end: 16 },
    ]);
  });

  it("skips a range past the end of the body", () => {
    expect(
      fromCommentMentions("hi", [{ userId: ADA, start: 1, end: 9 }]),
    ).toEqual([]);
  });
});

describe("getCommentBodySegments", () => {
  it("cuts the body by code point ranges into plain segments", () => {
    const body = "😀 hi @Ada, <b>x</b>";
    const segments = getCommentBodySegments(body, [
      { userId: ADA, start: 5, end: 9 },
    ]);

    expect(segments).toEqual([
      { text: "😀 hi ", userId: null },
      { text: "@Ada", userId: ADA },
      { text: ", <b>x</b>", userId: null },
    ]);
  });

  it("ignores overlapping and out-of-range ranges", () => {
    const segments = getCommentBodySegments("hello world", [
      { userId: ADA, start: 0, end: 5 },
      { userId: ALAN, start: 3, end: 8 },
      { userId: ALAN, start: 20, end: 25 },
    ]);

    expect(segments).toEqual([
      { text: "hello", userId: ADA },
      { text: " world", userId: null },
    ]);
  });

  it("is one plain segment without mentions", () => {
    expect(getCommentBodySegments("text", [])).toEqual([
      { text: "text", userId: null },
    ]);
  });
});
