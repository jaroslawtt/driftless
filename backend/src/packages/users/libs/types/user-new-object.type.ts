// What the repository writes for a user, including the password hash. Never
// send it in a response: that is what UserObject is for.
type UserNewObject = {
  email: string;
  fullName: string;
  // null: an account with no password (ADR-0026, decision 2).
  passwordHash: null | string;
};

export { type UserNewObject };
