// An argon2id hash of a random string nobody knows, with Bun's default cost
// (m=65536, t=2, p=1) — the cost of every stored password hash. Sign-in
// verifies against it when no user has the email, so an unknown email takes
// as long to reject as a wrong password and the response time does not reveal
// which accounts exist. auth.test.ts checks that its cost still matches a
// fresh hash; regenerate it if Bun's defaults change.
const DUMMY_PASSWORD_HASH =
  "$argon2id$v=19$m=65536,t=2,p=1$f3tT25h5VKebCrb+GMCkvp7IlPZVzb+2Hzry2fiR77I$f/SsTMVzNWN5D50xlsh8bSu3fOdxLC2HgsHp9YyK5Lg";

export { DUMMY_PASSWORD_HASH };
