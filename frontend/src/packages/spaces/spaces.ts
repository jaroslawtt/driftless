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
  spaceRenameAction,
} from "./libs/actions/actions";
export {
  type SpacesActionResult,
  type SpacesFailure,
} from "./libs/types/types";
