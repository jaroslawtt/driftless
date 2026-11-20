import { type DocumentMark } from "../../types/types";

// Exhaustive over DocumentMark: a new mark without a branch is a compile
// error here, and so would be a change of it that the diff cannot see.
const getMarkSignature = (mark: DocumentMark): string => {
  switch (mark.type) {
    case "bold": {
      return "bold";
    }

    case "italic": {
      return "italic";
    }

    case "strike": {
      return "strike";
    }

    case "underline": {
      return "underline";
    }

    case "code": {
      return "code";
    }

    case "link": {
      return `link:${mark.attrs.href}`;
    }

    case "highlight": {
      return `highlight:${mark.attrs.color}`;
    }

    default: {
      const exhaustive: never = mark;

      return exhaustive;
    }
  }
};

// The marks of one text node as a string: another one is "formatting
// changed" (ADR-0027, decision 2), never a change of the text.
const getMarksSignature = (marks: DocumentMark[] | undefined): string => {
  if (marks === undefined || marks.length === 0) {
    return "";
  }

  return marks.map(getMarkSignature).toSorted().join("|");
};

export { getMarksSignature };
