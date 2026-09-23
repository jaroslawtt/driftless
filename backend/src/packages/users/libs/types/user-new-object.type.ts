// What the repository writes for a user, including the password hash. Never
// send it in a response: that is what UserObject is for.
type UserNewObject = {
  email: string;
  fullName: string;
  passwordHash: string;
};

export { type UserNewObject };
