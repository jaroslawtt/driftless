# Code story — google-sign-in 02: Вход и регистрация через Google на backend, nullable пароль, поддельный провайдер (backend)

Kind: pr · Epic: google-sign-in · Ticket: 02 · PR: - · Language: en

## 1. What was wrong

Passwords were mandatory (`users.password_hash` not null) and no table held an external identity, so
an account could not be made or entered through Google. The ticket adds the backend of that flow with no
UI: the `user_identities` table, a nullable password checked in every place that reads it, `GOOGLE_*`
config, three routes under `/auth/google`, an in-memory pending-link store and a fake OIDC provider that
every test of the epic runs on. Where ADR-0026 and the ticket differ, the ADR wins: `intent` is not in the
authorization body, and the loser of a race for one new address is told `already-linked`.

- Requirement: [Суть](../issues/02-вход-и-регистрация-через-google.md#суть)

## 2. The signature check is turned on in one place

Code: `backend/src/libs/packages/oidc-client/oidc-client.package.ts:235-236` · key lines: 235, 236

```ts
    // The one place the signature check is turned on.
    client.enableNonRepudiationChecks(config);
```

- What it does: turns on `openid-client`'s ID-token signature verification right after discovery.
- Why here: ADR-0026 decision 2 names `discover` as the single place for the call and requires tests that push `bad-signature` and `unknown-kid` through the real exchange; the file is in the ticket's trail.
- Without it: the library accepts a forged signature silently; with the call removed the `bad-signature`, `unknown-kid` and unknown-kid-reread tests turn red (checked by removing it once and restoring it).
- Requirement: [Критерии приёмки](../issues/02-вход-и-регистрация-через-google.md#критерии-приёмки)
- Risks and test gaps: only the fake provider exercises it; Google's real keys and rotation were not tried.

## 3. An account with no password never reaches `encrypt.verify`

Code: `backend/src/packages/account/account.service.ts:96-104` · key lines: 97, 99, 100, 103

```ts
const requirePasswordHash = (user: UserEntity): string => {
  const hash = user.getPasswordHash();

  if (hash === null) {
    throw new PasswordRequiredError();
  }

  return hash;
};
```

- What it does: `requirePasswordHash` throws `PasswordRequiredError` for a `null` hash; change password, change email and delete call it right after the 429 and the user read, so each answers 409 `password-required` before `same-email` and `email-mismatch`.
- Why here: the ticket's acceptance list says no place that checks a password may pass `null` to `encrypt.verify`; the order (before the body checks) is ADR-0026 decision 2; why the ticket first left this to ticket 04 is not recorded.
- Without it: a Google-only user would get a 500 or a wrong 403 from argon2, and nothing would tell the interface to offer "Set a password".
- Requirement: [Критерии приёмки](../issues/02-вход-и-регистрация-через-google.md#критерии-приёмки)
- Risks and test gaps: the Set-password route itself is ticket 04's; the test checks the three routes write nothing and keep the session.

## 4. Password sign-in treats a missing hash as an unknown email

Code: `backend/src/packages/auth/auth.service.ts:154-159` · key lines: 154, 156, 159

```ts
    const hash = user?.getPasswordHash() ?? null;
    const isHashMatched = await this.encrypt.verify({
      hash: hash ?? DUMMY_PASSWORD_HASH,
      password,
    });

```

- What it does: verifies against `DUMMY_PASSWORD_HASH` when the account has no hash, and the `hash === null` test keeps a match with the dummy from ever counting.
- Why here: the file is in the trail; the equal timing of known, unknown and passwordless accounts is the rule ADR-0024 set for sign-in and ADR-0026 decision 2 extends.
- Without it: the passwordless account would answer faster than others, or the password the dummy hash was made from would sign in.
- Requirement: [Критерии приёмки](../issues/02-вход-и-регистрация-через-google.md#критерии-приёмки)
- Risks and test gaps: timing is not measured, only that the answer is the same 401 and the verify call is made.

## 5. The race for one new address ends in a refusal, not a 500

Code: `backend/src/packages/google-sign-in/google-sign-in.service.ts:209-225` · key lines: 210, 213, 222, 224

```ts
      // A race: another request took the address or this subject first.
      if (error instanceof UserEmailTakenError) {
        const taken = await this.userRepository.findByEmail(email);

        if (taken !== null) {
          return await this.rejectTakenAddress({
            accountId: taken.toObject().id,
            email,
            subject: identity.subject,
          });
        }
      }

      if (error instanceof IdentityTakenError) {
        const raced = await this.signInKnownSubject(
          identity.subject,
          userAgent,
```

- What it does: a unique-index loss on the email re-reads the winner and answers `already-linked` or `link-required`; a lost identity index signs in the known subject.
- Why here: ADR-0026 decision 1, item 3 says the loser of the race is told `already-linked` when the winner has a Google identity; the ticket's `link-required` stays for an account without one.
- Without it: two simultaneous first sign-ins would give one of them an unhandled unique violation (500).
- Requirement: [Критерии приёмки](../issues/02-вход-и-регистрация-через-google.md#критерии-приёмки)
- Risks and test gaps: the `link-required` branch of the race is covered by a stub that hides the user on the first read, not by a real race.

## 6. What was deliberately not changed

No frontend, no link-by-password route (ticket 03), no Set-password and disconnect routes (ticket 04), no
ADR or `HANDOFF.md`. The backend constants are named `PendingLinkRule` and `GoogleSignInLimit` so they do not
clash with the shared `GoogleSignInRule`.

## 7. How it was checked

- `pnpm lint`, `pnpm typecheck`, `pnpm test`, and `gate fast`: see the report of the PR (exit codes below the PR text).
- `bun test src/packages/google-sign-in` (48 tests) and `bun test src/libs/packages/oidc-client` (23 tests) exit 0.
- Real Google was not used; every test runs on the fake provider.

## Check yourself

1. Why does a `null` password hash go through `encrypt.verify` against the dummy hash in sign-in, but throw before the check in the three account routes?
   - Answer: sign-in must answer a plain 401 in the same time as an unknown email, so it verifies a dummy and then refuses; the account routes are for a signed-in user, who gets a 409 `password-required` so the interface can lead to setting a password.
   - Lines: `backend/src/packages/auth/auth.service.ts:154-159`, `backend/src/packages/account/account.service.ts:96-104`
2. What would break if the `enableNonRepudiationChecks` call moved out of `discover`, and what shows it?
   - Answer: forged signatures and unknown keys would be accepted; the `bad-signature` and `unknown-kid` tests through the real exchange turn red.
   - Lines: `backend/src/libs/packages/oidc-client/oidc-client.package.ts:235-236`
3. Two first sign-ins for one new address arrive together. What does the loser get and why?
   - Answer: the unique index on the email makes it re-read the winner; since the winner has a Google identity the loser gets `already-linked` (ADR-0026 decision 1, item 3), never a 500.
   - Lines: `backend/src/packages/google-sign-in/google-sign-in.service.ts:209-225`

## 8. What review found and what remains

> VERIFIED
> Noted: low — the order 422 before 429 and 429 before the provider call is not pinned by a test (only 413 before 422, backend/src/packages/google-sign-in/google-sign-in.test.ts:608); the code follows ADR-0026 §8.
> Noted: low — the password-required test (google-sign-in.test.ts:771) does not check that /account/email and /account/delete answer 409 rather than a body-dependent 422 when the body is also wrong; the code does it right (account.service.ts:299, :387).
> could not verify: real Google (no network or credentials); a true concurrent race on link-required (stubbed); the RS256-only and azp rules only through test names in oidc-client.test.ts, not line by line.

Code: `backend/src/packages/account/account.service.ts:299-300` · key lines: 300

```ts
    // Before anything about the body: this is the account's state.
    const passwordHash = requirePasswordHash(user);
```
