// Routes under ApiPath.USERS (ADR-0024, decision 9). A pattern: `:id` is
// one path segment, the user's id.
const UserApiPath = {
  AVATAR: "/:id/avatar",
} as const;

export { UserApiPath };
