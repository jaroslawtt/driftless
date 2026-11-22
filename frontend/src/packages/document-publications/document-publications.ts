// Client components import this barrel (the Share dialog, the settings
// section), so it holds only server actions, which reach the browser as
// references, and types. The guest page reads `api/api` directly.
export {
  accountPublicationsListAction,
  documentPublicationGetAction,
  documentPublicationPublishAction,
  documentPublicationUnpublishAction,
} from "./libs/actions/actions";
export {
  type DocumentPublicationsActionResult,
  type DocumentPublicationsFailure,
} from "./libs/types/types";
