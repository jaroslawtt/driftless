export { documentMove as documentMoveValidationSchema } from "./document-move.validation-schema";
export { spaceName as spaceNameValidationSchema } from "./space-name.validation-schema";
export {
  spaceCreate as spaceCreateValidationSchema,
  spaceFolderCreate as spaceFolderCreateValidationSchema,
  spaceFolderRename as spaceFolderRenameValidationSchema,
  spaceRename as spaceRenameValidationSchema,
  spaceRoleUpdate as spaceRoleUpdateValidationSchema,
} from "./space-request.validation-schema";
export {
  space as spaceValidationSchema,
  spaceFolder as spaceFolderValidationSchema,
  spaceLinkJoin as spaceLinkJoinValidationSchema,
  spaceList as spaceListValidationSchema,
  spaceMember as spaceMemberValidationSchema,
  spaceSharing as spaceSharingValidationSchema,
  spaceShareLink as spaceShareLinkValidationSchema,
} from "./space-response.validation-schema";
