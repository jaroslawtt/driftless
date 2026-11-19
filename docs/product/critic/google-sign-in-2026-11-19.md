# Critic: google-sign-in — 2026-11-19

Plan: `.scratch/google-sign-in/spec.md`
Verdict: Split — ticket 03 holds two independent changes, and the cut also fixes a missing dependency; the Google re-authentication inside it rests on parameters Google does not support and should leave the epic.

## Objections

### 1. The re-authentication of a password-less account relies on `prompt=login`, `max_age=0` and `auth_time`, which Google does not provide in this setup

Fact: `.scratch/google-sign-in/spec.md:65` requires a repeat of the Google flow "с `intent: "reauth"`, `prompt=login` и `max_age=0`" and a check that "`auth_time` не старше 5 минут"; the fallback at `:97` is "`iat` токена при `prompt=login`". Google's OpenID Connect page (https://developers.google.com/identity/openid-connect/openid-connect) lists only `none`, `consent` and `select_account` for `prompt`, does not mention `max_age`, and says `auth_time` is "Provided when the `auth_time` claim is included in the authentication request and enabled in settings". The Security Bundle page (https://developers.google.com/identity/siwg/security-bundle) says "Google does not support Google Account reauth requests", and enabling the "Session age claims" setting requires the app to be "In production" and "Verified".

Judgement: With an existing Google browser session, the repeat flow returns a new token without asking the person anything, so a fresh `iat` proves nothing; the risk the spec rejected (a stolen session token deleting the account) stays open. `auth_time` will not arrive for the owner's test client on `localhost`, so the email-change and deletion branches of a password-less account cannot work until the app passes Google's verification. This costs the reauth route, the in-memory per-session marks, "Confirm with Google" in two settings sections and the `sessionStorage` handoff, which are a large share of tickets 03 and 05.

Owner decision:

### 2. Ticket 02's `POST /auth/google` must answer `link-required` with a `linkToken`, but the store that issues that token is in ticket 03

Fact: `.scratch/google-sign-in/spec.md:52` puts the 409 `{ code: "link-required", linkToken }` answer, backed by a pending link held in memory "по образцу `CollaborationTicketStore`", into the `POST /auth/google` route. The ticket table gives that route to ticket 02 (`:116`, "`POST /auth/google` (вход и регистрация)") and the pending link to ticket 03 (`:117`, "Backend: ожидающая привязка, `POST /auth/google/link`"). Ticket 04 depends only on 02 (`:118`), yet it builds the link screen that calls `POST /auth/google/link` and the callback handler that, for `intent: "link"` and `"reauth"`, calls `POST /account/google` and `POST /account/google/reauth` (`:65`, `:72`), all from ticket 03.

Judgement: Either ticket 02 issues a `linkToken` nothing can redeem, or ticket 03 rewrites 02's route; and ticket 04 is tested only against fake actions, so the first run of its link screen and callback against a real backend happens in ticket 06. The "Зависит от" column does not show this, so the "03 and 04 in parallel" plan at `:121` hides a real wait.

Owner decision:

### 3. Ticket 03 carries two independent changes: the signed-out link flow and the signed-in `/settings` routes

Fact: `.scratch/google-sign-in/spec.md:117` lists in one ticket the pending link and `POST /auth/google/link` (used by the signed-out screen `/sign-in/link-google`, ticket 04), three new mail kinds, the `/account/google*` routes, `POST /account/password/setup`, the per-session marks, and the password-less branches of email change and deletion (used by `/settings`, ticket 05). The two groups share only the `google-linked` mail.

Judgement: The link flow is what makes sign-in with a taken address work at all; the settings routes are needed only by ticket 05. Kept together, ticket 04 cannot be finished end to end until all of 03 is done, and ticket 03 is the largest review of the epic, touching auth, account, password reset, mailer and the session plugin at once.

Owner decision:

## Alternative

Cut ticket 03 in two. 03a: the pending link store, `POST /auth/google/link`, the `google-linked` mail; ticket 02 either takes the store too or ticket 04 is blocked by 03a. 03b: `/account/google` (status, connect with the password mark, disconnect), `POST /account/password/setup`, the `google-unlinked` and `password-setup` mails; ticket 05 is blocked by 03b and 04. Drop the Google re-authentication: a password-less account gets 409 `password-required` for email change and deletion, as the spec already does for disconnect (`:66`), and is pointed to "Set a password", which proves the mailbox. ADR-0026 records this as the answer to ADR-0024 decision 16 and refines decision 11 (deletion confirmed by password and email), whose revisit condition names Google sign-in too. A step-up through `auth_time` can come later, once the app is verified with Google.

## What the critic cannot know

- No ticket files exist yet (`.scratch/google-sign-in/issues/` is absent), so `Blocked by:` lines could not be checked; the order was read from the spec's table.
- Whether Google honours the undocumented `max_age` parameter in practice, and whether the owner intends to put the OAuth app through Google's verification, could not be checked; the review relies on Google's published pages.
- There is no product analytics, so how many users would hold Google-only accounts and need email change or deletion is not known.
