# Code story — account 05: Смена имени и email, разделы Profile и Email (fullstack)

Kind: pr · Epic: account · Ticket: 05 · PR: - · Language: en

## 1. What was wrong
A user could not change their full name or their email: `UserRepository` had only `create`, `find`,
`findByEmail` and the password update. The ticket adds both changes to `/settings` (sections
Profile and Email) as ADR-0024 decides: the email needs the current password, a taken address is a
409, the previous address gets a mail with the new one masked, nothing goes to the new address, and
no session ends.
- Requirement: [Суть](../issues/05-имя-и-email.md#суть)

## 2. The email change: limiter, same address, password, one transaction, mail after the commit
Code: `backend/src/packages/account/account.service.ts:194-250` · key lines: 198, 210, 219, 225, 235, 239, 245
```ts
  public async changeEmail(
    { userId }: Caller,
    { email, password }: AccountEmailChangeRequestDto,
  ): Promise<UserObject> {
    if (!this.passwordLimiter.take(userId)) {
      throw new RateLimitedError(this.passwordLimiter.retryAfterSeconds);
    }

    const user = await this.userRepository.find(userId);

    if (user === null) {
      throw new WrongPasswordError();
    }

    const newEmail = normalizeEmail(email);

    if (user.toObject().email === newEmail) {
      throw new SameEmailError();
    }

    const isPasswordValid = await this.encrypt.verify({
      hash: user.getPasswordHash(),
      password,
    });

    if (!isPasswordValid) {
      throw new WrongPasswordError();
    }

    const { previousEmail, updated } = await this.database.transaction(
      async (executor) => {
        const result = await this.userRepository.updateEmail(
          { email: newEmail, id: userId },
          executor,
        );

        if (result === null) {
          throw new WrongPasswordError();
        }

        // Another request of the same user set this address meanwhile.
        if (result.previousEmail === newEmail) {
          throw new SameEmailError();
        }

        await this.passwordResetService.revokeAllOfUser(userId, executor);

        return { previousEmail: result.previousEmail, updated: result.user };
      },
    );

    notifyDetached("email changed mail failed", () =>
      this.mailer.send(getEmailChangedMail({ newEmail, to: previousEmail })),
    );

    return updated.toObject();
  }
```
- What it does: spends a token of the per-user `PASSWORD` bucket first (5 in 15 minutes, shared
  with the password change), refuses the account's own address after `normalizeEmail` before the
  password is checked, verifies the password with argon2id outside the transaction, then in one
  transaction writes the address and deletes the user's reset tokens. The mail goes only after the
  commit, to the address the locked row held, through `notifyDetached` (never awaited). No session
  is touched.
- Why here: the ticket names the account service among its files. ADR-0024 decision 4 says an email
  change deletes every reset token, decision 3 that the mail goes to the previous address only,
  decision 5 that the same address is a 422 with no write and no mail, decision 8 that no session
  ends. Sharing the bucket with the password change is a decision taken without the owner (ticket,
  «Решено без владельца»): separate buckets would give 15 password guesses per window instead of 5.
- Without it: a reset link mailed to the old address would still take over the account after the
  change; a failed transaction could still send a mail claiming a change that did not happen.
- Requirement: [Критерии приёмки, items 2 and 3](../issues/05-имя-и-email.md#критерии-приёмки)
- Risks and test gaps: the bucket lives in this process's memory and empties on a restart; a mail
  is lost if the process dies after the commit (ADR-0024, decision 1). The same-address check at
  line 235 covers two concurrent requests of the same user and has no test of its own.

## 3. The unique index decides a taken address
Code: `backend/src/packages/users/user.repository.ts:136-166` · key lines: 144, 152, 156, 164
```ts
  public async updateEmail(
    { email, id }: { email: string; id: string },
    executor: DatabaseExecutor = this.client,
  ): Promise<null | { previousEmail: string; user: UserEntity }> {
    const [current] = await executor
      .select({ email: userModel.email })
      .from(userModel)
      .where(eq(userModel.id, id))
      .for("update");

    if (current === undefined) {
      return null;
    }

    const [row] = await executor
      .update(userModel)
      .set({ email: normalizeEmail(email) })
      .where(eq(userModel.id, id))
      .returning()
      .catch((error: unknown) => {
        if (isEmailUniqueViolation(error)) {
          throw new UserEmailTakenError({ cause: error });
        }

        throw error;
      });

    return row
      ? { previousEmail: current.email, user: UserEntity.initialize(row) }
      : null;
  }
```
- What it does: locks the user's row to read the address it had, writes the new one normalized, and
  turns a violation of `users_email_unique` into `UserEmailTakenError`, which the controller answers
  with sign-up's 409 message. There is no read of "is this address free" before the write.
- Why here: the ticket names `user.repository.ts` and says the unique index is the source of the
  409 in a race. The repository is the one place an email is normalized (CLAUDE.md, ADR-0005).
- Without it: a check before the write would let two accounts take one address at the same moment,
  or answer 500 on the index violation; without the lock the mail could name an address that was
  not the one replaced.
- Requirement: [Где в коде](../issues/05-имя-и-email.md#где-в-коде)
- Risks and test gaps: `user.repository.test.ts` runs the race with two real transactions on
  `driftless_test` and expects one success and one `UserEmailTakenError`.

## 4. The mail shows the new address masked
Code: `backend/src/packages/account/libs/helpers/mask-email.helper.ts:5-12` · key lines: 6, 9, 11
```ts
const maskEmail = (email: string): string => {
  const at = email.lastIndexOf("@");
  const local = at === -1 ? email : email.slice(0, at);
  const domain = at === -1 ? "" : email.slice(at);
  const [first = ""] = local;

  return `${first}***${domain}`;
};
```
- What it does: keeps the first code point of the local part, then `***` and the domain, so
  `ada@example.com` reads `a***@example.com`; destructuring a string iterates code points, so an
  emoji is not cut in half.
- Why here: ADR-0024 decision 3 fixes the mask (first letter, `***`, domain). Why the mail goes to
  the old address only: decision 3 again, a mail to an unconfirmed address typed by someone else.
- Without it: the mail to the old address would carry the full new address, which the person who
  took the account chose.
- Requirement: [Суть](../issues/05-имя-и-email.md#суть)
- Risks and test gaps: an address without `@` cannot reach it (the schema refuses it); the helper
  still returns `x***` for one.

## 5. A name change writes one column and closes nothing
Code: `backend/src/packages/account/account.service.ts:164-182` · key lines: 168, 170
```ts
  public async updateFullName(
    { userId }: Caller,
    { fullName }: AccountProfileUpdateRequestDto,
  ): Promise<UserObject> {
    this.takeProfileToken(userId);

    const updated = await this.userRepository.updateFullName({
      fullName,
      id: userId,
    });

    // The session was valid a moment ago; an account deleted since has no
    // name to change (the server's 500, a window of milliseconds).
    if (updated === null) {
      throw new Error("The account no longer exists.");
    }

    return updated.toObject();
  }
```
- What it does: spends a token of the `PROFILE` bucket (20 in 15 minutes, shared with ending
  sessions) and writes the name. Every answer that names a person joins `users` when it is read, so
  the new name shows at once; presence takes the name when a collaboration ticket is issued, so it
  shows from the next connection.
- Why here: ADR-0024 decisions 7 and 14: the name shares the bucket with ending sessions, is read
  live, and no connection is closed for it.
- Without it: there would be no way to change the name; closing connections for it would throw
  every editor of the user's documents out for a cosmetic change.
- Requirement: [Критерии приёмки, item 1](../issues/05-имя-и-email.md#критерии-приёмки)
- Risks and test gaps: `account-name-live-reads.test.ts` checks the owner in `GET /documents` and
  `GET /spaces`, a comment's author and a notification's actor before and after a rename, and the
  name the next ticket carries. An offline snapshot keeps the old name until its next write; no test
  covers that copy.

## 6. The Email section refuses the own address before any request and redraws the page
Code: `frontend/src/_pages/settings/libs/components/email-section/email-section.tsx:101-134` · key lines: 110, 124, 131
```tsx
  const change = async (values: FormValues): Promise<void> => {
    if (isPendingRef.current) {
      return;
    }

    setRefusal(null);
    setNotice("");

    // The backend would answer 422 `same-email`; no request is needed.
    if (normalizeEmail(values.email) === normalizeEmail(email)) {
      setError(
        "email",
        { message: AccountMessage.SAME_EMAIL },
        { shouldFocus: true },
      );

      return;
    }

    isPendingRef.current = true;
    setIsPending(true);

    try {
      const result = await accountEmailChangeAction(values);

      if (result.status === "success") {
        reset();
        setNotice(
          `Email changed to ${result.data.user.email}. A notice went to your previous address.`,
        );
        onChanged(result.data.user);

        return;
      }
```
- What it does: one request at a time; the account's own address is a field error with no request;
  success clears the fields, says the new address in the polite status line and hands the server's
  answer to `AccountSettings`, which calls `router.refresh()`. The page is drawn again with the new
  name and email, so `UserMenu`'s `refreshLastUser` effect (keyed by `userId` and `email`) writes
  the new email into `meta.lastUser`.
- Why here: the ticket names `frontend/src/_pages/settings/` and says `refreshLastUser` itself is not
  changed, only checked by a test.
- Without it: the sidebar would show the old name and email until the next navigation, and Sign out
  from the error page would name the old email.
- Requirement: [Тесты, Frontend](../issues/05-имя-и-email.md#тесты)
- Risks and test gaps: jsdom tests cover the texts, the focus and the refresh call; the real browser
  run is in step 8.

## 7. What was deliberately not changed
No migration. The Share dialogs list members by email, not by name, so they have no name to update,
although ADR-0024 decision 14 names them. Offline snapshots keep `owner.fullName` and `owner.email`
until their next write, as the ADR accepts. Confirming the new address is out of scope (owner's
decision 3). `sessions-section.tsx` and `password-section.tsx` only gained the two new failure
reasons in their exhaustive switches.

## 8. How it was checked
`pnpm lint && pnpm typecheck && pnpm test` exit 0 (835 backend tests, 2837 vitest tests); `gate
fast` exit 0. A first full run had one failure in `documents.test.tsx` ("Move to…" not-found), a
file this change does not touch; it passed alone and in the next full run. A manual run in headless
Chromium against the frontend on port 3100, the backend on 3101 (`driftless_test`) and Mailpit,
with two throwaway users deleted afterwards: the rename showed in the sidebar and in the other
user's table as the document's owner, a wrong password and a taken address showed their alerts,
the right one changed the address with the session kept, Mailpit held one mail to the old address
with the new one masked and none to the new address, and sign-in worked with the new address and
answered 401 with the old one.

## Check yourself
1. Why is there no query that checks whether the new address is free before the update?
   - Answer: two accounts could both pass such a check at the same moment; the unique index refuses
     the second write, and the repository turns that into `UserEmailTakenError` (409).
   - Lines: `backend/src/packages/users/user.repository.ts:150-161`
2. Why is the mail sent after `database.transaction` returns and not inside it?
   - Answer: if the transaction failed (a taken address, a same-address race), the old address would
     get a mail about a change that never happened.
   - Lines: `backend/src/packages/account/account.service.ts:223-247`
3. Why does a successful email change end no session, unlike the password change?
   - Answer: ADR-0024 decision 8 says so; the mail to the old address then points the owner to a
     device that is still signed in, from which an unwanted change can be undone.
   - Lines: `backend/src/packages/account/account.service.ts:223-243`
