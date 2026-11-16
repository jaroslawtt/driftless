import {
  type DocumentCommentMentionDto,
  DocumentCommentLimit,
} from "@shared/index";

// A mention in the text of a field, while it is typed: `[start, end)` in
// UTF-16 indexes of the field's text as it stands (what a textarea's
// `selectionStart` counts). The request wants code points of the trimmed
// body (ADR-0021, decision 5): `toCommentRequestMentions` converts.
type CommentDraftMention = { userId: string; start: number; end: number };

type MentionTrigger = {
  // The index of the "@".
  start: number;
  // The text typed after it, up to the caret.
  query: string;
};

type MentionCandidate = { id: string; fullName: string };

const WHITESPACE = /\s/u;
// A letter or a digit joined to the end of a mention makes another word.
const WORD_START = /^[\p{L}\p{N}]/u;

const countCodePoints = (value: string): number => Array.from(value).length;

/**
 * The "@" the caret is in the word of: at the start of the text or after
 * whitespace, with no whitespace between it and the caret (the picker
 * narrows a name by its start, and a name found by any of its words).
 * An "@" that starts a chosen mention is no trigger.
 */
const getMentionTrigger = (
  text: string,
  caret: number,
  mentions: readonly CommentDraftMention[],
): MentionTrigger | null => {
  const before = text.slice(0, caret);
  const start = before.lastIndexOf("@");

  if (start === -1) {
    return null;
  }

  const query = before.slice(start + 1);
  const previous = start === 0 ? "" : (before[start - 1] ?? "");

  if (
    WHITESPACE.test(query) ||
    (previous !== "" && !WHITESPACE.test(previous)) ||
    countCodePoints(query) >
      DocumentCommentLimit.MENTIONABLE_QUERY_MAX_CODE_POINTS ||
    mentions.some((mention) => mention.start <= start && start < mention.end)
  ) {
    return null;
  }

  return { start, query };
};

// How many characters two texts share from their start.
const getCommonPrefix = (first: string, second: string): number => {
  const limit = Math.min(first.length, second.length);
  let length = 0;

  while (length < limit && first[length] === second[length]) {
    length += 1;
  }

  return length;
};

// How many characters two texts share at their end, within `limit`.
const getCommonSuffix = (
  first: string,
  second: string,
  limit: number,
): number => {
  let length = 0;

  while (
    length < limit &&
    first[first.length - 1 - length] === second[second.length - 1 - length]
  ) {
    length += 1;
  }

  return length;
};

/**
 * What a change of the text does to the mentions: one the change touches
 * (text typed or deleted inside it, a selection replaced over it, a letter
 * joined to its end) is gone, the others move with the text. The changed
 * part is found from the texts alone, and the caret after the change
 * settles which of two equal runs it was.
 */
const applyMentionTextChange = (
  oldText: string,
  newText: string,
  mentions: readonly CommentDraftMention[],
  caret?: number,
): readonly CommentDraftMention[] => {
  if (mentions.length === 0 || oldText === newText) {
    return mentions;
  }

  let prefix = getCommonPrefix(oldText, newText);
  let suffix = getCommonSuffix(
    oldText,
    newText,
    Math.min(oldText.length, newText.length) - prefix,
  );

  if (caret !== undefined && caret >= 0 && caret <= newText.length) {
    const tail = newText.length - caret;

    // Typing, deleting and pasting leave the caret at the end of the
    // change, so what follows it is untouched.
    if (tail <= oldText.length && oldText.endsWith(newText.slice(caret))) {
      suffix = tail;
      prefix = Math.min(prefix, caret, oldText.length - tail);
    }
  }

  const oldEnd = oldText.length - suffix;
  const delta = newText.length - oldText.length;
  const inserted = newText.slice(prefix, newText.length - suffix);
  const isJoiningWord = WORD_START.test(inserted);

  return mentions.flatMap((mention): CommentDraftMention[] => {
    if (mention.end < prefix || (mention.end === prefix && !isJoiningWord)) {
      return [mention];
    }

    if (mention.start >= oldEnd) {
      return [
        { ...mention, start: mention.start + delta, end: mention.end + delta },
      ];
    }

    return [];
  });
};

/**
 * Puts the chosen person in place of the typed "@query": `@Full Name ` and
 * a mention over the name. Returns the new text, the mentions (the others
 * moved with the text) and where the caret goes.
 */
const insertMention = (
  text: string,
  mentions: readonly CommentDraftMention[],
  trigger: MentionTrigger,
  caret: number,
  candidate: MentionCandidate,
): {
  text: string;
  mentions: readonly CommentDraftMention[];
  caret: number;
} => {
  const name = `@${candidate.fullName.trim()}`;
  const next = `${text.slice(0, trigger.start)}${name} ${text.slice(caret)}`;
  const end = trigger.start + name.length;
  const moved = applyMentionTextChange(text, next, mentions, end + 1);

  return {
    text: next,
    mentions: [
      ...moved,
      { userId: candidate.id, start: trigger.start, end },
    ].toSorted((first, second) => first.start - second.start),
    caret: end + 1,
  };
};

/**
 * The body and the mentions of a request from a field's text (ADR-0021,
 * decision 5): the body is trimmed, as the schema trims it, and every range
 * is in code points of that body, an emoji counting once. A range that does
 * not fall inside the trimmed body is left out.
 */
const toCommentRequestMentions = (
  text: string,
  mentions: readonly CommentDraftMention[],
): { body: string; mentions: DocumentCommentMentionDto[] } => {
  const body = text.trim();
  const leading = text.length - text.trimStart().length;
  const toCodePoints = (index: number): number => {
    return countCodePoints(body.slice(0, index));
  };

  return {
    body,
    mentions: mentions
      .map(({ userId, start, end }) => ({
        userId,
        start: start - leading,
        end: end - leading,
      }))
      .filter(
        ({ start, end }) => start >= 0 && start < end && end <= body.length,
      )
      .toSorted((first, second) => first.start - second.start)
      .map(({ userId, start, end }) => ({
        userId,
        start: toCodePoints(start),
        end: toCodePoints(end),
      })),
  };
};

/**
 * The ranges of a stored comment (code points of its body) as a field holds
 * them, UTF-16 indexes into the same text, so an edit starts from the
 * mentions the comment has.
 */
const fromCommentMentions = (
  body: string,
  mentions: readonly DocumentCommentMentionDto[],
): CommentDraftMention[] => {
  const points = Array.from(body);
  // The UTF-16 index at each code point boundary.
  const offsets = [0];

  for (const point of points) {
    offsets.push((offsets.at(-1) ?? 0) + point.length);
  }

  return mentions.flatMap(({ userId, start, end }) => {
    const from = offsets[start];
    const to = offsets[end];

    return from === undefined || to === undefined || from >= to
      ? []
      : [{ userId, start: from, end: to }];
  });
};

type CommentBodySegment = { text: string; userId: null | string };

/**
 * A comment's body cut into plain text and mentioned text by the ranges the
 * answer carries (code points), nothing parsed. Ranges that overlap an
 * earlier one or lie outside the body are left out: the answer is checked
 * by its schema, but the drawing never depends on that.
 */
const getCommentBodySegments = (
  body: string,
  mentions: readonly DocumentCommentMentionDto[],
): CommentBodySegment[] => {
  const points = Array.from(body);
  const segments: CommentBodySegment[] = [];
  let position = 0;

  for (const { userId, start, end } of mentions.toSorted(
    (first, second) => first.start - second.start,
  )) {
    if (start < position || start >= end || end > points.length) {
      continue;
    }

    if (start > position) {
      segments.push({
        text: points.slice(position, start).join(""),
        userId: null,
      });
    }

    segments.push({ text: points.slice(start, end).join(""), userId });
    position = end;
  }

  if (position < points.length) {
    segments.push({ text: points.slice(position).join(""), userId: null });
  }

  return segments;
};

export {
  applyMentionTextChange,
  type CommentBodySegment,
  type CommentDraftMention,
  fromCommentMentions,
  getCommentBodySegments,
  getMentionTrigger,
  insertMention,
  type MentionCandidate,
  type MentionTrigger,
  toCommentRequestMentions,
};
