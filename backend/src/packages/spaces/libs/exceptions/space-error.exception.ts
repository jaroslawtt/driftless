import { SpaceErrorCode } from "@shared/index";

type SpaceErrorKind =
  | "folder-not-found"
  | "forbidden"
  | "link-not-found"
  | "member-not-found"
  | "not-found";

type SpaceRefusal = (typeof SpaceErrorCode)[keyof typeof SpaceErrorCode];

const messages = {
  "folder-not-found": "Folder not found",
  forbidden: "You do not have permission to do this with the space",
  "link-not-found": "Share link not found",
  "member-not-found": "Member not found",
  "not-found": "Space not found",
  [SpaceErrorCode.SPACE_LIMIT]: "You have the most spaces; delete one first",
  [SpaceErrorCode.FOLDER_LIMIT]:
    "This space has the most folders; delete one first",
  [SpaceErrorCode.MEMBER_LIMIT]: "This space has the most members",
  [SpaceErrorCode.DOCUMENT_LIMIT]:
    "This space would hold more documents than it may; move some out first",
  [SpaceErrorCode.SPACE_NOT_EMPTY]:
    "This space still has documents; move them out first",
  [SpaceErrorCode.DOCUMENT_IN_TRASH]: "Document is in Trash",
} as const;

// A refusal of a space operation (ADR-0020, decision 6). `code` is a plain
// kind (404) or one of the 409 codes of SpaceErrorCode. A space, a folder or
// a move target the caller does not own is `not-found`: the answer never says
// that the id exists. Services know nothing about HTTP.
class SpaceError extends Error {
  public readonly code: SpaceErrorKind | SpaceRefusal;

  public constructor(code: SpaceError["code"]) {
    super(messages[code]);
    this.name = "SpaceError";
    this.code = code;
  }
}

export { SpaceError };
