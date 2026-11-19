# Code story — google-sign-in 04: Маршруты настроек: Google в аккаунте, Set a password, отказ password-required (backend)

Kind: pr · Epic: google-sign-in · Ticket: 04 · PR: - · Language: en

## 1. What was wrong

An account could not connect or disconnect Google from its settings, and an account made through Google had
no way to get a password, although email change, deletion and disconnect all confirm by password. The ticket
adds the `account` routes for the Google identity, `POST /account/password/setup` with the `password-setup`
mail through the reset tokens, and the final 409 `password-required`, backend only.

- Requirement: [Суть](../issues/04-маршруты-настроек-google-и-пароля.md#суть)

## 2. Linking Google in the settings: the password first, then the link, then `take`

Code: `backend/src/packages/account/account.service.ts:653-675` · key lines: 659, 660, 666, 671

```ts
    const user = await this.userRepository.find(userId);

    if (user === null) {
      throw new AccountGoneError();
    }

    const passwordHash = requirePasswordHash(user);
    const peeked = google.pendingLinkStore.peek(linkToken);

    if (peeked?.kind !== "settings" || peeked.userId !== userId) {
      throw new LinkExpiredError();
    }

    if (!(await this.encrypt.verify({ hash: passwordHash, password }))) {
      throw new WrongPasswordError();
    }

    // A parallel request may have spent the link while the hash was checked.
    const pending = google.pendingLinkStore.take(linkToken);

    if (pending?.kind !== "settings" || pending.userId !== userId) {
      throw new LinkExpiredError();
    }
```

- What it does: refuses an account with no password before anything else (`requirePasswordHash`), reads the link with `peek` and accepts only a `settings` link of this very caller, verifies the password, and only then spends the link with `take`.
- Why here: ADR-0026 decisions 8 and 9 fix this order (bucket, account gone, `password-required`, `link-expired`, `wrong-password`, spend) and say a wrong password does not spend the link; the file is named in the ticket's trail.
- Without it: a stranger's or a sign-in link could be used from the settings; a typo would burn the link and send the person through Google again; a passwordless account would reach `encrypt.verify` with a null hash.
- Requirement: [Критерии приёмки](../issues/04-маршруты-настроек-google-и-пароля.md#критерии-приёмки)
- Risks and test gaps: the race of two requests with one token is covered by the unique indexes and a re-read, not by a test that interleaves them; the identity re-check inside the transaction reads through the shared client, not the executor.

## 3. Disconnect: identity and other sessions in one transaction, told after the commit

Code: `backend/src/packages/account/account.service.ts:753-778` · key lines: 755, 762, 766, 775

```ts
    const { googleEmail, tokenHashes } = await this.database.transaction(
      async (executor) => {
        const removed = await google.identityRepository.deleteByUserId(
          PROVIDER,
          userId,
          executor,
        );

        // Another disconnect of the same account committed first.
        if (removed === null) {
          throw new NotLinkedError();
        }

        const others = await this.sessionService.revokeOthersOfUser(
          { currentSessionId: sessionId, userId },
          executor,
        );

        return { googleEmail: removed.email, tokenHashes: others.tokenHashes };
      },
    );

    this.sessionService.announceRevoked(tokenHashes);

    const { email: to } = user.toObject();

```

- What it does: deletes the identity and every other session in one transaction, treats an already-deleted identity as `not-linked`, and after the commit tells the room registry which sessions ended (their connections close with 4401).
- Why here: the ticket's slice 4 and ADR-0026 decision 5 ask for the identity and the other sessions to go together and for `announceRevoked` after the commit; why the current session is kept is the same rule as the password change (ADR-0024, decision 8).
- Without it: a rolled-back delete could still close connections, or an identity could be gone while stolen sessions stay open.
- Requirement: [Критерии приёмки](../issues/04-маршруты-настроек-google-и-пароля.md#критерии-приёмки)
- Risks and test gaps: the test checks that the other session's hash was announced and the current one survives; a real websocket close is not driven here.

## 4. Set a password: the address bucket is spent last and an empty one is a 429

Code: `backend/src/packages/password-reset/password-reset.service.ts:263-287` · key lines: 270, 274, 280, 284

```ts
  public async requestSetup({
    email,
    userId,
  }: {
    email: string;
    userId: string;
  }): Promise<void> {
    if (!this.requestByEmail.take(normalizeEmail(email))) {
      throw new RateLimitedError(this.requestByEmail.retryAfterSeconds);
    }

    if (!this.requestProcess.take()) {
      throw new RateLimitedError(this.requestProcessRetryAfterSeconds);
    }

    const token = this.token.generate();

    await this.storeToken({ tokenHash: this.token.hash(token), userId });

    const link = `${this.frontendOrigin}${RESET_PASSWORD_PATH}#token=${token}`;

    notifyDetached("password setup mail failed", () =>
      this.mailer.send(getPasswordSetupMail({ link, to: email })),
    );
  }
```

- What it does: takes the per-address reset bucket and the process bucket, rejecting with 429 and `Retry-After` when either is empty, then stores a token in the reset table and mails the `password-setup` link after the commit.
- Why here: ADR-0026 decision 5 chooses an honest 429 over the anonymous request's silent 202 (here the asker is the account's own user), and decision 7 puts the address bucket last because anonymous requests share it.
- Without it: an empty bucket would leave the person waiting for a mail that never comes, or a request that ends in 409 would spend a bucket others share.
- Requirement: [Срез работ](../issues/04-маршруты-настроек-google-и-пароля.md#срез-работ)
- Risks and test gaps: the bucket is shared with anonymous requests for the same address, so someone else can exhaust it; ADR-0026 accepts that.

## 5. Google routes are 404 before the session is read

Code: `backend/src/packages/account/account.controller.ts:411-425` · key lines: 411, 421

```ts
    if (isGoogleEnabled) {
      this.addGoogleRoutes({ accountService, limitBody, sessionPlugin });
    } else {
      const notFound = (): never => {
        throw new HttpError({
          message: GoogleSignInMessage.NOT_FOUND,
          status: HttpCode.NOT_FOUND,
        });
      };

      this.routes.get(AccountApiPath.GOOGLE, notFound);
      this.routes.post(AccountApiPath.GOOGLE, notFound);
      this.routes.post(AccountApiPath.GOOGLE_PENDING, notFound);
      this.routes.post(AccountApiPath.GOOGLE_DISCONNECT, notFound);
    }
```

- What it does: mounts the real Google routes only with Google on, and otherwise answers 404 for all four before `sessionPlugin`, so a signed-out request is 404, not 401.
- Why here: ADR-0026 decisions 8 and 10: the not-configured 404 is the first answer of the route.
- Without it: an off deployment would answer 401 or run service code that has no Google collaborators.
- Requirement: [Срез работ](../issues/04-маршруты-настроек-google-и-пароля.md#срез-работ)
- Risks and test gaps: `password/setup` is deliberately not behind this switch.

## 6. What was deliberately not changed

No frontend, no migration (the tables exist), no ADR, no change to `POST /auth/password-reset/confirm`. The
409 `password-required` of the email change, the deletion and the password change was already in place from
ticket 02 and is covered again here.

## 7. How it was checked

- `bun test src/packages/account/account-google.test.ts` (25 tests) exits 0.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` and `gate fast`: exit codes are in the report of the PR.
- Real Google was not used; every test runs on the fake provider and the in-memory mailer.

## Check yourself

1. Why does a wrong password leave the settings link alive, while `identity-taken` and `already-linked` spend it?
   - Answer: a typo is common and guessing is bounded by the password bucket that runs first; after a 409 the same link would give the same refusal.
   - Lines: `backend/src/packages/account/account.service.ts:665-675`
2. Why does `password/setup` answer 429 instead of the anonymous request's 202?
   - Answer: the asker is the account's own signed-in user, so a silent 202 without a mail would only leave them waiting; the anonymous 202 exists to hide whether an account exists.
   - Lines: `backend/src/packages/password-reset/password-reset.service.ts:270-276`
3. What happens to open connections of other sessions when Google is disconnected?
   - Answer: the sessions are deleted in the transaction and, after the commit, `announceRevoked` tells the room registry, which closes them with 4401; the current session stays.
   - Lines: `backend/src/packages/account/account.service.ts:766-775`

## 8. What review found and what remains

> REJECTED: [med] account.service.ts disconnectGoogle: no test guards that revokeOthersOfUser runs in the same transaction as deleteByUserId (a mutant passing no executor keeps all 25 tests green); add a test where the revoke step throws and the identity row is still there afterwards.
> Noted: [low] user-identity.repository.ts: the comment "By the provider's subject only, never by address" now sits above deleteByUserId instead of findBySubject.
> VERIFIED; debt: [low] the gate's green on 50c5b0f was a cache hit of the same tree, not a fresh run.
> Noted: [low] account-google.test.ts is 1153 lines (gate warning over 1000); split into link / disconnect / setup files later.
> Could not verify: a real 4401 websocket close (only the listener receiving the hashes is tested).
