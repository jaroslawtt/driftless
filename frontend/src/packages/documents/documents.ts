// Client components import this barrel (the editor's autosave), so it holds
// only server actions, which reach the browser as references, and types.
// The read that touches cookies lives behind its own barrel, `api/api.ts`.
export {
  documentCreateAction,
  documentUpdateAction,
  shareLinkJoinAction,
} from "./libs/actions/actions";
export {
  type DocumentCreateActionResult,
  type DocumentSaveResponse,
  type DocumentUpdateActionResult,
  type ShareLinkJoinActionState,
} from "./libs/types/types";
