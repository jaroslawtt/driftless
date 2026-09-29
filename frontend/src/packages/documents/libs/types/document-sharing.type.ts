import {
  type DocumentMemberResponseDto,
  type ShareLinkResponseDto,
} from "@shared/index";
import { type ActionResult } from "~/libs/types/types";

// What the Share dialog gets of the backend's sharing answers: the link's
// token and role, and each member's id, email and role. When a member
// joined is not shown, so it stays on the server.
type DocumentSharingMember = Omit<DocumentMemberResponseDto, "joinedAt">;

type DocumentSharing = {
  link: null | ShareLinkResponseDto;
  members: DocumentSharingMember[];
};

type DocumentSharingActionResult = ActionResult<DocumentSharing>;

type ShareLinkActionResult = ActionResult<ShareLinkResponseDto>;

// DELETE of the link or of a member: 204, nothing to pass on.
type DocumentSharingDeleteActionResult = ActionResult<null>;

type DocumentMemberActionResult = ActionResult<DocumentSharingMember>;

export {
  type DocumentMemberActionResult,
  type DocumentSharing,
  type DocumentSharingActionResult,
  type DocumentSharingDeleteActionResult,
  type DocumentSharingMember,
  type ShareLinkActionResult,
};
