// Client components import this barrel (the sidebar's Spaces section, the
// Move to… dialog), so it holds only server actions, which reach the browser
// as references, and types. The read that touches cookies lives behind its
// own barrel, `api/api.ts`.
export {
  documentsMoveAction,
  spaceCreateAction,
  spaceDeleteAction,
  spaceFolderCreateAction,
  spaceFolderDeleteAction,
  spaceFolderRenameAction,
  spaceLinkJoinAction,
  spaceMemberDeleteAction,
  spaceMemberUpdateAction,
  spaceRenameAction,
  spaceShareLinkDeleteAction,
  spaceShareLinkRegenerateAction,
  spaceShareLinkUpdateAction,
  spaceSharingGetAction,
} from "./libs/actions/actions";
export {
  type SpaceLinkJoinActionState,
  type SpacesActionResult,
  type SpacesFailure,
} from "./libs/types/types";
