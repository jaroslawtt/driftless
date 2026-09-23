// What a user looks like outside the backend: no password hash.
type UserObject = {
  email: string;
  fullName: string;
  id: string;
};

export { type UserObject };
