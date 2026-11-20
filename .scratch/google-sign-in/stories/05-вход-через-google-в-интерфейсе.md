# Code story — google-sign-in 05: Вход через Google в интерфейсе: кнопки, обработчики потока, /auth/complete, экран привязки (frontend)

Kind: pr · Epic: google-sign-in · Ticket: 05 · PR: - · Language: en

## 1. What was wrong

The backend of tickets 02 and 03 could sign a person in with Google and link Google to an account by password, but the browser had no way in: no button, nothing to start the flow or receive Google's answer (the browser never talks to the backend), no page that writes `lastUser` and the session marker for a sign-in that skips the sign-in form, and no screen for the "address belongs to an account with a password" case. This ticket adds the browser side, frontend only.

- Requirement: [Суть](../issues/05-вход-через-google-в-интерфейсе.md#суть)

## 2. The callback decides before it trusts: cookie, `state`, `error`, only then the backend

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
- Requirement: [Критерии приёмки](../issues/05-вход-через-google-в-интерфейсе.md#критерии-приёмки)
- Risks and test gaps: the cookie is read once per request, so two tabs finishing the same flow race, and the second gets `google-failed`; a real Google answer (consent screen, `hd`) is not tested, only the fake provider's.

## 3. `state` is compared in constant time

Code: `frontend/src/packages/google-sign-in/libs/helpers/is-same-state.helper.ts:3-11` · key lines: 10

```ts
const digest = (value: string): Buffer => {
  return createHash("sha256").update(value).digest();
};

// The state the browser came back with against the one the flow cookie holds,
// without leaking where they differ: both are hashed to one length first.
const isSameState = (received: string, expected: string): boolean => {
  return timingSafeEqual(digest(received), digest(expected));
};
```

- What it does: hashes both values to one length and compares the digests with `timingSafeEqual`.
- Why here: the ticket asks for a comparison "without a leak by time"; why a hash first (equal lengths, since `timingSafeEqual` throws on different ones) is the diff's own reason, no document records it.
- Without it: a plain `===` could leak how long a prefix of a guessed `state` matches.
- Requirement: [Срез работ](../issues/05-вход-через-google-в-интерфейсе.md#срез-работ)
- Risks and test gaps: timing is not measured by any test; the tests check that equal, different, longer and repeated values are told apart.

## 4. Success opens the session only through the session package

Code: `frontend/src/packages/google-sign-in/api/get-google-callback-response.ts:91-101` · key lines: 97

```ts

    if (!session.success) {
      return failed;
    }

    // The session package is the only writer of the `session` cookie.
    await startSession(session.data.session);

    return redirectTo(getPathWithNext(AppRoute.AUTH_COMPLETE, flow.next));
  }

```

- What it does: checks the backend's answer against the shared schema, calls `startSession` (which sets `session` and `session-expires`) and redirects to `/auth/complete`, keeping `next`.
- Why here: ADR-0026 decision 11 and the project rules make the session package the only writer of the `session` cookie; the ticket's step 4 says the same.
- Without it: a handler that set the cookie itself would break the rule that one module touches the token, and an answer off the schema could open a session.
- Requirement: [Критерии приёмки](../issues/05-вход-через-google-в-интерфейсе.md#критерии-приёмки)
- Risks and test gaps: the 409 `link-required` body is read by hand through `requestApiStream`, because `requestApi` drops the `linkToken`; that is a second way to call the backend next to `requestApi`.

## 5. `/auth/complete` writes what the sign-in form writes, each step bounded

Code: `frontend/src/_pages/auth-complete/libs/components/auth-complete-client/auth-complete-client.tsx:28-43` · key lines: 29, 37, 40, 42

```ts
    // Strict Mode runs an effect twice in development; once is enough.
    if (hasStarted.current) {
      return;
    }

    hasStarted.current = true;

    void (async (): Promise<void> => {
      await settleWithin(
        writeLastUser({ userId, email }),
        LAST_USER_WRITE_TIMEOUT,
      );
      await settleWithin(recordSessionMarker(userId), LAST_USER_WRITE_TIMEOUT);
      // Checked again where it is used: a prop is only as safe as its caller.
      router.replace(getSafeNextPath(next) ?? AppRoute.ROOT);
    })();
```

- What it does: once (Strict Mode safe), writes `lastUser` over any earlier user, records the session marker, each within `LAST_USER_WRITE_TIMEOUT`, then replaces the location with `next` (checked again) or the root.
- Why here: the ticket explains that a sign-in by redirect skips the form, so `lastUser` would keep the earlier person; ADR-0026 decision 11 says the server component passes `{ userId, email, next }` so nothing but `next` is in the URL.
- Without it: Sign out on the error page would name the wrong person's unsent changes, and the offline shell would have no marker copy.
- Requirement: [Срез работ](../issues/05-вход-через-google-в-интерфейсе.md#срез-работ)
- Risks and test gaps: the write is bounded, so a store that never answers is skipped silently and the marker is made at the next open, as for the form.

## 6. The link screen's action: the token never reaches the browser, spent links clear the cookie

Code: `frontend/src/packages/google-sign-in/libs/actions/google-link.action.ts:101-133` · key lines: 114, 123

```ts
  switch (result.statusCode) {
    case HTTP_UNAUTHORIZED: {
      return { status: "error", message: WRONG_PASSWORD_MESSAGE };
    }

    case HTTP_UNPROCESSABLE: {
      return { status: "error", message: WRONG_PASSWORD_MESSAGE };
    }

    case HTTP_TOO_MANY_REQUESTS: {
      return { status: "error", message: RATE_LIMITED_MESSAGE };
    }

    case HTTP_NOT_FOUND: {
      deleteGoogleLinkCookie(cookieStore);

      return {
        status: "redirect",
        path: getSignInStatusPath(GoogleSignInStatus.LINK_EXPIRED, next),
      };
    }

    case HTTP_CONFLICT: {
      deleteGoogleLinkCookie(cookieStore);

      return {
        status: "redirect",
        path: getSignInStatusPath(getConflictStatus(result.code), next),
      };
    }

    default: {
      return { status: "error", message: GENERIC_ERROR_MESSAGE };
```

- What it does: a wrong password, 422, 429 and an unreachable backend stay on the screen with the link kept; a 404 and every 409 delete the `google-link` cookie and send the person to a `/sign-in?status=` path. The token itself is read from the httpOnly cookie at the top of the action.
- Why here: ADR-0026 decision 11 lists which answers stay on the screen and which spent the link; the file is named in the ticket's trail.
- Without it: a spent link would stay in the cookie and every retry would fail the same way, or the token would have to travel through client code.
- Requirement: [Критерии приёмки](../issues/05-вход-через-google-в-интерфейсе.md#критерии-приёмки)
- Risks and test gaps: the form's navigation after a `redirect` result is tested with a mocked router, and was also driven in headless Chromium against the fake provider.

## 7. What was deliberately not changed

- `proxy.ts`'s matcher: the two handlers are outside `APP_ROUTE_ACCESS` and check their cookies themselves.
- `start?intent=link` and the settings screen (ticket 06): any `intent` is a plain sign-in here.
- The service worker: it already ignores `/auth/*` and `/api/*`; a test now names the new paths.

## 8. How it was checked

- `pnpm lint && pnpm typecheck && pnpm test` exit 0; gate fast exit 0.
- A headless Chromium run against the backend and the fake provider: a new address signs in and `lastUser` and the marker are written; an existing address opens the link screen, a wrong password stays with an alert and the text kept, "Forgot password?" carries the address, the right password signs in; `access_denied`, an unverified address, an already linked account and a forged `state` end on `/sign-in` with the right status.

## Check yourself

1. Why does the callback delete the flow cookie before it checks anything else?
   - Answer: so no outcome, including a refusal, leaves a usable flow cookie behind.
   - Lines: `frontend/src/packages/google-sign-in/api/get-google-callback-response.ts:169`
2. Why is the pending link's token read inside the server action and not passed from the form?
   - Answer: the cookie is httpOnly, so the token never reaches client code.
   - Lines: `frontend/src/packages/google-sign-in/libs/actions/google-link.action.ts:64`
3. Which answers of the link endpoint leave the screen as it is, and which send the person away?
   - Answer: wrong password, 422, 429 and an unreachable backend stay; a 404 and any 409 spent the link and clear the cookie.
   - Lines: `frontend/src/packages/google-sign-in/libs/actions/google-link.action.ts:114`

## 9. What review found and what remains

> VERIFIED
> Noted: GitGuardian flags the test literal "wrong-one" (frontend/src/_pages/(auth)/link-google/link-google.test.tsx:115), a wrong password typed in a UI test against a mocked action; a false positive, not a secret.
> Could not verify: a real Google sign-in (fake provider only); IndexedDB writes of lastUser and the session marker in a browser (unit tests cover them); Secure outside development; the Google-off sign-in page in a browser (unit tests cover it).

Code: `frontend/src/_pages/(auth)/link-google/link-google.test.tsx:115-115` · key lines: 115

```tsx
    typePassword("wrong-one");
```
