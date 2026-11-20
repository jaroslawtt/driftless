# Code story — google-sign-in

Kind: epic · Epic: google-sign-in · Language: en

## Start

Before this epic, Driftless accepted only email and password. The password column was mandatory, no table
held an identity from an outside provider, and the four places that check a password (sign-in, password
change, email change, account deletion) all assumed one exists. The epic adds "Continue with Google"
(OpenID Connect, the standard login protocol built on OAuth 2.0, with PKCE, a one-time proof that binds the
code to the browser that asked), links Google to an existing account only after the account's password
is typed (addresses are not confirmed in Driftless, so linking by address alone could hand an account to
someone who registered the victim's address first), lets an account made through Google have no password, and
makes it set one by an emailed link before it may change its email, delete itself or disconnect Google.
ADR-0026 is the decision record (ADR = architecture decision record) that fixes the library, routes and
error codes for all seven tickets. All seven PRs are merged, so no ticket is left out.

- Requirement: [Why, and the owner's decisions](spec.md)

## PR #238 · 01 — Spike of the OpenID Connect library under Bun, and ADR-0026

### 1. The library is openid-client, and the opt-in call is the price

Code: `docs/adr/0026-google-sign-in.md:275-279` · key lines: 275, 276, 278

```md
- **`enableNonRepudiationChecks` — выключатель, а не режим по умолчанию:** забытый вызов молча
  отключает проверку подписи, это и случилось в первом запуске. Защита: вызов стоит в одном месте
  (`discover`), а тесты тикета 02 пропускают `bad-signature` и `unknown-kid` через настоящий
  `exchangeCode` и требуют отказа; если убрать вызов, оба краснеют (без него токены приняты:
  контрастный блок повтора).
```

- What it does: records the main cost of choosing `openid-client` over `jose` + `fetch`: signature verification is an opt-in call, so the ADR puts it in one place (`discover`) and requires ticket 02's tests to push a forged signature and an unpublished key through the real code path.
- Why here: the verifier's finding asked to decide again with the true reasons; the reasons for (less own security code, the same refusal matrix) and the accepted costs (fixed 300 s JWKS cache, no `Cache-Control`, a 60 s reread rule, no single request on a cold cache, an exact `iss`) are written in the ADR's decision 2 next to it, from the re-run's numbers.
- Without it: a later change could drop the call and the signature would silently stop being checked, which is exactly what the first spike run showed.
- Requirement: [Критерии приёмки, items 1 and 2](issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: the protecting tests are ticket 02's and do not exist yet, so the statement that removing the call turns them red is a requirement, shown today only by the re-run's contrast block (without the call both tokens are accepted); the fixed 300 s cache and the 60 s reread rule were measured with a faked `Date.now`, not against Google.

### 2. A wrong password does not spend the pending link, a 409 does

Code: `docs/adr/0026-google-sign-in.md:603-612` · key lines: 603, 604, 605

```md
- **Что тратит запись.** **Тратят** успех и любой 409 привязки (`account-changed`, `already-linked`,
  `identity-taken`: после них та же запись снова дала бы тот же отказ или устарела). **Не тратят**
  422, 429, 404, неверный пароль (401 у `link`, 403 у `POST /account/google`) и 409
  `password-required` (он раньше чтения записи). Причины для неверного пароля (спека называла
  «тратится» только 409): опечатки в пароле обычны, трата вынудила бы пройти Google заново после
  каждой, а угадывание пароля и так ограничено корзинами (10 в 15 минут по email и 20 по адресу
  клиента у `link`, 5 в 15 минут по пользователю у `POST /account/google`), которые срабатывают
  раньше проверки. Порядок в коде: `peek` (нет записи — 404 `link-expired`) → устаревшая запись
  (`take` и 409 `account-changed`, только у `link`) → пароль → `take` (null — 404 `link-expired`:
  параллельный запрос успел раньше) → транзакция.
```

- What it does: fixes which answers spend a pending Google link: success and any 409 do, 422, 429, 404 and a wrong password do not; the order in code is peek, stale-record check, password, take, transaction.
- Why here: the ticket lists whether a wrong password spends the link as an open question ([Что должен решить ADR, item 9](issues/01-спайк-библиотеки-и-adr.md#что-должен-решить-adr)); the spec only said a 409 spends it.
- Without it: a typo in the password would force a new round trip to Google, or two tickets would implement the link store with different rules.
- Requirement: [Критерии приёмки, item 4](issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: guessing is bounded only by in-process buckets (10 in 15 minutes per email, 20 per client address, 5 per user), which a restart resets; the pending store is one process's memory by design.

## PR #240 · 02 — Sign-in and sign-up through Google on the backend, nullable password, fake provider

### 3. The signature check is turned on in one place

Code: `backend/src/libs/packages/oidc-client/oidc-client.package.ts:235-236` · key lines: 235, 236

```ts
    // The one place the signature check is turned on.
    client.enableNonRepudiationChecks(config);
```

- What it does: turns on `openid-client`'s ID-token signature verification right after discovery.
- Why here: ADR-0026 decision 2 names `discover` as the single place for the call and requires tests that push `bad-signature` and `unknown-kid` through the real exchange; the file is in the ticket's trail.
- Without it: the library accepts a forged signature silently; with the call removed the `bad-signature`, `unknown-kid` and unknown-kid-reread tests turn red (checked by removing it once and restoring it).
- Requirement: [Критерии приёмки](issues/02-вход-и-регистрация-через-google.md#критерии-приёмки)
- Risks and test gaps: only the fake provider exercises it; Google's real keys and rotation were not tried.

### 4. The race for one new address ends in a refusal, not a 500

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
- Requirement: [Критерии приёмки](issues/02-вход-и-регистрация-через-google.md#критерии-приёмки)
- Risks and test gaps: the `link-required` branch of the race is covered by a stub that hides the user on the first read, not by a real race.

## PR #242 · 03 — Linking Google by password at sign-in (backend)

### 5. A wrong password does not spend the link; a parallel request does

Code: `backend/src/packages/google-sign-in/google-sign-in.service.ts:301-314` · key lines: 303, 307, 312

```ts
    const hash = user.getPasswordHash();
    const isHashMatched = await this.encrypt.verify({
      hash: hash ?? DUMMY_PASSWORD_HASH,
      password,
    });

    if (hash === null || !isHashMatched) {
      throw new InvalidCredentialsError();
    }

    // A parallel request may have spent the link while the hash was checked.
    if (this.pendingLinkStore.take(linkToken)?.kind !== "sign-in") {
      throw new LinkExpiredError();
    }
```

- What it does: verifies against `DUMMY_PASSWORD_HASH` when the account has no password and refuses with the sign-in 401 whatever the result; only after the password is right does `take` spend the link, and a null answer (another request spent it during the hash) is 404.
- Why here: ADR-0026 decision 9 says a typo must not force a new Google round trip, that the account without a password answers the same 401 as password sign-in, and that the order is `peek`, stale check, password, `take`, transaction.
- Without it: a typo would burn the link and send the person through Google again; two requests with one token could both create an identity.
- Requirement: [Критерии приёмки](issues/03-привязка-паролем-при-входе.md#критерии-приёмки)
- Risks and test gaps: timing of the passwordless branch is not measured, only the same 401 body; the race test sends two requests, which proves one winner but not every interleaving.

## PR #244 · 04 — Settings routes: Google in the account, Set a password, 409 password-required (backend)

### 6. Disconnect: identity and other sessions in one transaction, told after the commit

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
- Requirement: [Критерии приёмки](issues/04-маршруты-настроек-google-и-пароля.md#критерии-приёмки)
- Risks and test gaps: the test checks that the other session's hash was announced and the current one survives; a real websocket close is not driven here.

## PR #246 · 05 — Google sign-in in the interface (frontend)

### 7. The callback decides before it trusts: cookie, `state`, `error`, only then the backend

Code: `frontend/src/packages/google-sign-in/api/get-google-callback-response.ts:165-192` · key lines: 167, 169, 178

```ts
): Promise<Response> => {
  const cookieStore = await cookies();
  const flow = readGoogleFlowCookie(cookieStore);

  deleteGoogleFlowCookie(cookieStore);

  if (flow === null) {
    return redirectTo(getSignInStatusPath(GoogleSignInStatus.FAILED, null));
  }

  const parameters = new URL(request.url).searchParams;
  const state = getSingleParameter(parameters, "state");

  if (state === null || !isSameState(state, flow.state)) {
    return redirectTo(
      getSignInStatusPath(GoogleSignInStatus.FAILED, flow.next),
    );
  }

  if (parameters.has("error")) {
    return redirectTo(
      getSignInStatusPath(
        getSingleParameter(parameters, "error") === ACCESS_DENIED
          ? GoogleSignInStatus.CANCELLED
          : GoogleSignInStatus.FAILED,
        flow.next,
      ),
    );
```

- What it does: reads the `google-oauth` flow cookie and deletes it at once (every outcome), then refuses with `google-failed` a missing cookie, a `state` that is missing, empty or repeated, or one that differs from the cookie's, and maps an `error` parameter to `google-cancelled` (`access_denied`) or `google-failed`; none of these calls the backend or opens a session.
- Why here: ADR-0026 decision 11 fixes the cookie, its deletion in every outcome and the status table; the ticket's acceptance item 3 names the refusals (the library does not check `state`, ADR-0026 decision 1); the file is named in the ticket's trail.
- Without it: a forged callback (no cookie, a guessed `state`) could complete a sign-in with someone else's code, or a replayed flow cookie would stay usable for ten minutes.
- Requirement: [Критерии приёмки](issues/05-вход-через-google-в-интерфейсе.md#критерии-приёмки)
- Risks and test gaps: the cookie is read once per request, so two tabs finishing the same flow race, and the second gets `google-failed`; a real Google answer (consent screen, `hd`) is not tested, only the fake provider's.

## PR #248 · 06 — /settings: Connected accounts, Set a password, Set a password first (frontend)

### 8. The link action reads the token from the cookie and spends the cookie as the backend spends the link

Code: `frontend/src/packages/users/libs/actions/account-google-link.action.ts:50-66` · key lines: 56, 62

```ts
  const result = await requestAccount({
    path: AccountApiPath.GOOGLE,
    options: { method: "POST", body: parsed.data },
    response: accountGoogleLinkResponseValidationSchema,
  });

  if (
    result.status === "success" ||
    result.reason === "already-linked" ||
    result.reason === "identity-taken" ||
    result.reason === "link-expired"
  ) {
    deleteGoogleLinkCookie(cookieStore);
  }

  return result;
};
```

- What it does: sends `POST /account/google` with the `linkToken` of the httpOnly `google-link` cookie and the typed password, and deletes the cookie on success and on the refusals that spend the link (`already-linked`, `identity-taken`, `link-expired`); a wrong password or 429 keeps it.
- Why here: ADR-0026 decisions 9 and 11 say which outcomes spend the pending link and that the browser never holds the token; the ticket's trail names `packages/users/libs/actions`.
- Without it: the page would either lose the link after a typo in the password, or keep a spent link and offer a form that can only fail.
- Requirement: [Срез работ, п. 1 и 3](issues/06-настройки-google-и-пароля.md#срез-работ)
- Risks and test gaps: the cookie's ten minutes and the backend entry's ten minutes are separate clocks; a refusal other than the listed ones (a 409 `password-required`) leaves the cookie.

## PR #250 · 07 — Epic check: a separate-process test and the browser run

### 9. The tampered `state`, done by hand
Code: `e2e/google-sign-in/google-sign-in.e2e.ts:367-380` · key lines: 371, 376, 378
```ts
  // The flow by hand, so the callback can be tampered with: the start
  // handler (it sets the cookie of the flow), the provider's page, and the
  // callback with another `state` than the cookie holds.
  const started = await context.request.get(
    `${FRONTEND}/api/auth/google/start`,
    { maxRedirects: 0 },
  );
  const authorizationUrl = started.headers()["location"] ?? "";
  const authorized = await fetch(authorizationUrl, { redirect: "manual" });
  const callback = new URL(authorized.headers.get("location") ?? "");

  callback.searchParams.set("state", "tampered-state");
  await page.goto(callback.href);
  await page.waitForURL(/\/sign-in\?status=google-failed/);
```
- What it does: calls the start handler without following redirects, calls the provider's authorization URL itself, and opens the callback with another `state` than the cookie holds.
- Why here: the ticket wants a tampered `state` to end as `google-failed`; why the redirect is not rewritten with `page.route` is recorded in the diff only: Playwright did not intercept the redirect target, and the page went on signed in.
- Without it: the `state` check of the callback handler would be proved by unit tests alone.
- Requirement: [Срез работ, 2](issues/07-проверка-эпика.md#срез-работ)
- Risks and test gaps: none known.

## 10. Seams between tickets

Each ticket left something for a later one, and the later ticket picked it up. The first seam is the ADR:
it answered the open forks (library, route names, which answers spend a pending link) that tickets 02 to 06
would otherwise have decided separately. Ticket 02 left a pending-link token in the 409 `link-required`
answer and a shared list of error codes, which tickets 03 and 04 spend. Ticket 05 left a cookie that carries
the pending link and a flow handler that read every `intent` as a plain sign-in, and ticket 06 added the link
branch. Ticket 07 checked all of it together and left one known gap, recorded in `CLAUDE.md`: a browser that
is already signed in and confirms a "Set a password" link lands on `/sign-in` with no status line.

- 01 → 02: the ADR's library choice (`openid-client` with `enableNonRepudiationChecks` called in one place) and the route and error-code names · done: yes
- 01 → 03: the rule of which answers spend a pending link (success and any 409 do; a wrong password does not) · done: yes
- 01 → 04: `POST /account/google/disconnect` instead of `DELETE` with a body, and password stays the confirmation · done: yes
- 02 → 03: the pending-link store, the 409 `link-required` token and the shared `GoogleSignInErrorCode` list · done: yes
- 02 → 04: the final 409 `password-required` check that every password-reading place already makes · done: yes
- 03 → 05: `POST /auth/google/link`, which the `/sign-in/link-google` screen calls · done: yes
- 04 → 06: the settings routes (`/account/google*`, `/account/password/setup`) that `/settings` calls · done: yes
- 05 → 06: the `google-oauth` and `google-link` cookies and the flow handlers, extended by ticket 06 with `intent=link` · done: yes
- 02 → 07: the fake OIDC provider, started alone for the end-to-end run · done: yes
- 05 → 07: the check that an absent, repeated or non-string `state` is refused (review debt of ticket 01) · done: yes
- 06 → 07: the settings screen, driven in a real browser · done: yes
- 07 → 06: the signed-in "Set a password" confirmation that lands on `/sign-in` without a status line · done: no — recorded in `CLAUDE.md`, not fixed because no small fix existed in a check-only ticket

## Summary

The epic is finished. A person can sign in or register with Google, an existing password account can be
linked to Google by its password, Google can be connected and disconnected in `/settings`, and an account
with no password can set one by an emailed link. The signature of the ID token (the signed identity proof
Google returns) is checked because one call is made in one place and tests would fail without it. A wrong
password does not burn a pending link; a conflict does. Review rejected the first round of tickets 01, 04 and 06 (a false claim about the library, a missing test of the disconnect transaction, a missing test of the delete action's `password-required` branch); each was fixed and verified in a second round. A real sign-in with Google remains the owner's own step; every test runs on the fake provider.

## Check

- Ticket 01: spike runs under Bun 1.4.4 (exit 0) and a Prettier check of the ADR.
- Tickets 02 to 04: backend tests against the fake provider and an in-memory mailer; gate `fast` green.
- Tickets 05 and 06: frontend unit tests with fake actions; no real Google.
- Ticket 07: `google-sign-in-process.test.ts` (a separate backend process in each Google mode, 11 tests) and
  `pnpm e2e:google-sign-in` (a real browser, 6 tests), both exit 0, plus lint, typecheck, tests and gate `fast`.
- Not verified: a real sign-in with Google, key rotation at Google, Secure cookies outside development.

## Check yourself

1. Why is the same person never linked to an existing account just because their Google address matches?
   - Answer: Driftless does not confirm addresses, so someone could have registered the victim's address first; the link is proved by that account's password.
   - Lines: `docs/adr/0026-google-sign-in.md:603-612`
2. What stops the ID-token signature check from being dropped silently?
   - Answer: the call sits in one place and tests push a forged signature and an unknown key through the real exchange, so removing it turns them red.
   - Lines: `docs/adr/0026-google-sign-in.md:275-279`
