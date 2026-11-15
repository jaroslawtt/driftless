// Client components import this barrel (the editor's history panel), so it
// holds only server actions, which reach the browser as references, and
// types.
export {
  documentVersionCreateAction,
  documentVersionDeleteAction,
  documentVersionGetAction,
  documentVersionRestoreAction,
  documentVersionRestorePrepareAction,
  documentVersionsListAction,
} from "./libs/actions/actions";
export {
  type DocumentVersionsActionResult,
  type DocumentVersionsFailure,
} from "./libs/types/types";
