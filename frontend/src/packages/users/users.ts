// Client components import this barrel (the sign-in and sign-up forms), so it
// holds only server actions, which reach the browser as references. Reads that
// touch cookies live behind their own barrel, `api/api.ts`: re-exported here,
// they would pull next/headers into the client bundle and break the build.
export {
  accountAvatarRemoveAction,
  accountAvatarUploadAction,
  accountDeleteAction,
  accountDeletionStatusAction,
  accountDeletionSummaryAction,
  accountEmailChangeAction,
  accountGoogleDisconnectAction,
  accountGoogleGetAction,
  accountGoogleLinkAction,
  accountPasswordChangeAction,
  accountPasswordSetupAction,
  accountProfileUpdateAction,
  accountSessionRevokeAction,
  accountSessionsListAction,
  accountSessionsRevokeOthersAction,
  type PasswordResetConfirmResult,
  userPasswordResetConfirmAction,
  userPasswordResetRequestAction,
  userSessionAction,
  userSignInAction,
  userSignOutAction,
  userSignUpAction,
} from "./libs/actions/actions";
export {
  type AccountActionResult,
  type AccountDeletionRefusal,
  type AccountDeletionResult,
  type AccountDeletionStatus,
  type AccountFailure,
} from "./libs/types/types";
