// Client components import this barrel (the editor's saving and its Share
// dialog), so it holds only server actions, which reach the browser as
// references, and types. The read that touches cookies lives behind its own
// barrel, `api/api.ts`.
export {
  collaborationTicketAction,
  collaborationTicketAfterLeavingAction,
  documentCreateAction,
  documentMemberDeleteAction,
  documentMemberUpdateAction,
  documentSharingGetAction,
  documentsArchiveAction,
  documentsPurgeAction,
  documentsRestoreAction,
  documentsTrashAction,
  documentsUnarchiveAction,
  shareLinkDeleteAction,
  shareLinkJoinAction,
  shareLinkRegenerateAction,
  shareLinkUpdateAction,
} from "./libs/actions/actions";
export {
  type CollaborationTicket,
  type CollaborationTicketActionResult,
  type CollaborationTicketAfterLeavingActionResult,
  type DocumentCreateActionResult,
  type DocumentPlaceRefusal,
  type DocumentLifecycleActionResult,
  type DocumentMemberActionResult,
  type DocumentSaveResponse,
  type DocumentSharing,
  type DocumentSharingActionResult,
  type DocumentSharingDeleteActionResult,
  type DocumentSharingMember,
  type ShareLinkActionResult,
  type ShareLinkJoinActionState,
} from "./libs/types/types";
