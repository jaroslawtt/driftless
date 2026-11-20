# Code story — google-sign-in 06: /settings: Connected accounts, Set a password, «Set a password first» (frontend)

Kind: pr · Epic: google-sign-in · Ticket: 06 · PR: - · Language: en

## 1. What was wrong

The settings routes (ticket 04) and the flow handlers (ticket 05) existed, but `/settings` had no way to connect or disconnect Google, an account made through Google (no password) could not set one, and its Email and Delete account sections showed fields the backend refuses with 409 `password-required`. The flow handlers also treated every `intent` as a plain sign-in. This ticket adds the link branch of the flow and the three settings pieces, frontend only.

- Requirement: [Суть](../issues/06-настройки-google-и-пароля.md#суть)

## 2. `start` honours only `intent=link`, and only with a session

Code: `frontend/src/packages/google-sign-in/api/get-google-start-response.ts:40-48` · key lines: 44, 48

```ts
  const parameters = new URL(request.url).searchParams;
  const isLink =
    parameters.get(GOOGLE_INTENT_PARAMETER) === GoogleFlowIntent.LINK;

  if (isLink && !(await hasSession())) {
    return redirectTo(getPathWithNext(AppRoute.SIGN_IN, AppRoute.SETTINGS));
  }

  const next = isLink ? null : getSafeNextPath(parameters.get("next"));
```

- What it does: reads `intent` from the query, treats only the value `link` as a settings link, sends a link without a `session` cookie to `/sign-in?next=/settings` before asking the backend anything, and drops `next` for a link (the flow returns to `/settings`).
- Why here: ADR-0026 decision 11 fixes `intent=link` as the only counted value and the sign-in redirect for a link without a session; the file is named in the ticket's trail via ticket 05's handlers.
- Without it: any visitor could start a link flow with no session, and a crafted `next` could steer where the settings flow returns.
- Requirement: [Срез работ, п. 2](../issues/06-настройки-google-и-пароля.md#срез-работ)
- Risks and test gaps: the intent is in the `google-oauth` cookie and `callback` reads it from there only; whether a session cookie is still valid is not checked here (the callback's pending call finds out).

## 3. `callback` tells a dead session from the provider's refusal

Code: `frontend/src/packages/google-sign-in/api/get-google-callback-response.ts:104-117` · key lines: 114

```ts
    if (!(response instanceof Response)) {
      return { status: "unauthorized" };
    }

    const parsed = (await response.json().catch(() => null)) as unknown;

    // The provider's refusal (`google-rejected`) is a 401 too, and is no dead
    // session; any other 401 is.
    if (
      response.status === HTTP_UNAUTHORIZED &&
      getCode(parsed) !== GoogleSignInErrorCode.GOOGLE_REJECTED
    ) {
      return { status: "unauthorized" };
    }
```

- What it does: the pending call keeps a 401's body (`isUnauthorizedPassedOn`) and treats a 401 as a dead session (`/session-expired?next=/settings`) unless its code is `google-rejected`, which stays a `?google=failed` outcome.
- Why here: ADR-0026 sends a 401 of `POST /account/google/pending` to `/session-expired`, while the backend also answers `google-rejected` with 401 on the same route; the ticket names the callback handler in its trail. How the two collide in the ADR is not recorded.
- Without it: a rejected Google code would bounce the user through `/session-expired`, which sends a live session back to `/` with no message.
- Requirement: [Срез работ, п. 2](../issues/06-настройки-google-и-пароля.md#срез-работ)
- Risks and test gaps: the session package gained an optional third argument for this one caller; a 401 with an unreadable body counts as a dead session.

## 4. The link action reads the token from the cookie and spends the cookie as the backend spends the link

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
- Requirement: [Срез работ, п. 1 и 3](../issues/06-настройки-google-и-пароля.md#срез-работ)
- Risks and test gaps: the cookie's ten minutes and the backend entry's ten minutes are separate clocks; a refusal other than the listed ones (a 409 `password-required`) leaves the cookie.

## 5. `requestAccount` maps the new codes before the status

Code: `frontend/src/packages/users/libs/helpers/request-account.helper.ts:64-72` · key lines: 68, 70

```ts
    const byCode =
      result.code === undefined ? undefined : FAILURE_BY_CODE[result.code];

    // A coded 409 that is not listed is not the email change's uncoded one.
    const byStatus =
      result.statusCode === null ||
      (result.statusCode === 409 && result.code !== undefined)
        ? undefined
        : FAILURE_BY_STATUS_CODE[result.statusCode];
```

- What it does: looks the code up first (`password-required`, `already-linked`, `identity-taken`, `not-linked`, `link-expired`, …) and falls back to the status only for an uncoded 409 (the email change's `email-taken`).
- Why here: the ticket names `request-account.helper.ts` and asks for the new codes in `AccountFailure` without breaking `email-taken`; why the 409 map was status-based is not recorded.
- Without it: every coded 409 of the Google routes would read as "this email is taken".
- Requirement: [Срез работ, п. 1](../issues/06-настройки-google-и-пароля.md#срез-работ)
- Risks and test gaps: a coded 409 this table does not list is the generic `error`, not a specific message.

## 6. A 409 `password-required` turns the section into «Set a password first»

Code: `frontend/src/_pages/settings/libs/components/email-section/email-section.tsx:188-197` · key lines: 188

```ts
      {isPasswordMissing ? (
        <p role="status" className="text-sm">
          Set a password first to change your email.{" "}
          <a
            href={`#${PASSWORD_SECTION_ID}`}
            className="underline underline-offset-4"
          >
            Go to Password
          </a>
        </p>
```

- What it does: the Email section (and likewise Delete account) shows the "Set a password first…" line instead of its form when the page said the account has no password or the server answers 409 `password-required` (the password was removed in another tab).
- Why here: [the ticket](../issues/06-настройки-google-и-пароля.md#срез-работ) item 5 asks for exactly this in Email and Delete account; why the state is local rather than read again is not recorded.
- Without it: an account without a password would get fields that can only end in a 409.
- Requirement: [Срез работ, п. 5](../issues/06-настройки-google-и-пароля.md#срез-работ)
- Risks and test gaps: the line is local state: a password set in another tab is seen after a reload.

## 7. What was deliberately not changed

No backend route, schema or migration: the routes are ticket 04's. No Google avatar and no re-authentication through Google before dangerous actions (out of the epic). The sign-in flow of ticket 05 is as it was for any `intent` other than `link`.

## 8. How it was checked

- `pnpm lint` exit 0, `pnpm typecheck` exit 0, `pnpm test` exit 0 (vitest 3241 passed, backend 0 failed).
- `gate fast` exit 0 (`[gate] green (fast)`).
- Not run: a browser pass against the backend and the fake provider (ticket 07 holds the end-to-end run).

## Check yourself

1. Why does the callback read the intent from the `google-oauth` cookie and not from its own query?
   - Answer: the cookie was made by `start` for this browser; a query could turn a sign-in callback into a link.
   - Lines: `frontend/src/packages/google-sign-in/api/get-google-start-response.ts:48`
2. A user types a wrong password at the link step. What happens to the `google-link` cookie, and why?
   - Answer: it stays, because the backend does not spend the pending link on a wrong password, so the user can type again.
   - Lines: `frontend/src/packages/users/libs/actions/account-google-link.action.ts:56`
3. Why is a 401 of the pending call not always a dead session?
   - Answer: `google-rejected` is also a 401 on that route and must show a Google failure, not bounce through `/session-expired`.
   - Lines: `frontend/src/packages/google-sign-in/api/get-google-callback-response.ts:114`

## 9. What review found and what remains

> REJECTED: [med] the deletion action's new 409 `password-required` branch has no test (`frontend/src/packages/users/libs/actions/account-delete.action.ts:50-55`, nothing in `account-delete.action.test.ts`): a test where `POST /account/delete` answers 409 `{ code: "password-required" }` must expect `refused` / `password-required` with no `/auth/me` re-check, and an uncoded 409 must stay `unknown`. A gap in a test guarding a destructive action blocks the merge.
> Consider: [low] `frontend/src/_pages/settings/settings.tsx:42-49` — any failed `GET /account/google` (a 5xx, a timeout, a malformed answer) reads as "Google off" and "has a password"; only a 404 means off. A no-password account then sees the Email and Delete forms until a reload.
> Noted: [low] `connected-accounts-section.tsx` `onLink` — on 409 `password-required` the `google-link` cookie is not deleted (nothing was spent, harmless); `?google=confirm` stays in the URL after connecting or disconnecting (inert).
> VERIFIED (round 2): the two new tests in `account-delete.action.test.ts:122-162` cover the 409 `password-required` branch (no `/auth/me` re-check) and an uncoded 409 (still unknown); each turns red on its mutant; gate fast EXIT=0.
> Could not verify: "Email me a link" sending the mail from the UI; the Go to Password anchor scrolling; a real Google flow; screenshots of the `already-linked`, `identity-taken` and `unavailable` statuses.

Code: `frontend/src/packages/users/libs/actions/account-delete.action.ts:50-55` · key lines: 51

```ts
  // An account with no password (ADR-0026, decision 5): nothing was written.
  if (statusCode === HTTP_CONFLICT) {
    return code === AccountErrorCode.PASSWORD_REQUIRED
      ? "password-required"
      : null;
  }
```
