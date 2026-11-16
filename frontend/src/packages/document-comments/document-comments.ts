// Client components import this barrel (the editor's comments panel), so it
// holds only server actions, which reach the browser as references, and
// types.
export {
  documentCommentDeleteAction,
  documentCommentEditAction,
  documentCommentReopenAction,
  documentCommentReplyAction,
  documentCommentResolveAction,
  documentCommentsListAction,
  documentCommentsMentionableAction,
  documentCommentThreadCreateAction,
  documentCommentThreadGetAction,
} from "./libs/actions/actions";
export {
  type DocumentCommentsActionResult,
  type DocumentCommentsFailure,
} from "./libs/types/types";
