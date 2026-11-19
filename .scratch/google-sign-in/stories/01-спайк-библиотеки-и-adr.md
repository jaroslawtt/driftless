# Code story — google-sign-in 01: Спайк библиотеки OIDC под Bun и ADR-0026: вход через Google (docs)

Kind: pr · Epic: google-sign-in · Ticket: 01 · PR: - · Language: en

## 1. What was wrong

Tickets 02–07 of the Google sign-in epic would each have had to settle the same forks on their own:
which OIDC library works under Bun, the route and error-code names, the order of refusals, the
rate-limit buckets, what a pending link holds and whether a wrong password spends it, how the
frontend learns the user after a redirect. The spec left the library to a spike (run it, do not
read about it) and the rest to this ADR, and the gaps the ticket lists contradicted ADR-0024
(`DELETE` with a body). The ticket adds ADR-0026, a spike that was run under Bun 1.4.4, and a
"Решения до реализации" section in the spec. It changes no source code.

- Requirement: [Суть](../issues/01-спайк-библиотеки-и-adr.md#суть)

## 2. The library was chosen by running it: jose + fetch

Code: `docs/adr/0026-google-sign-in.md:197-205` · key lines: 197, 202

```md
1. **`openid-client` не проверяет подпись** (токен с испорченной подписью и токен, подписанный
   неопубликованным ключом, он принимает; OIDC Core 3.1.3.7 разрешает пропуск, когда токен пришёл
   прямо с token endpoint по TLS). Спека требует подпись по JWKS как вторую линию защиты;
   значит, поверх `openid-client` пришлось бы ставить тот же `jose`, который он и так тянет, и
   всё равно писать кеш JWKS. Отвергнут: цена выше, чем у `jose` + `fetch`, без выигрыша.
2. **`arctic` отвергнут трижды:** deprecated на npm; `Google` с зашитыми `accounts.google.com` и
   `oauth2.googleapis.com` не умеет `GOOGLE_ISSUER`, то есть поддельный провайдер (решение 6 спеки)
   невозможен; `decodeIdToken` подписи не проверяет. Общий `OAuth2Client` обменивает код, но это
   то же, что `fetch`.
```

- What it does: records what the spike showed about the two rejected candidates: `openid-client` accepted a token with a broken signature and a token of an unpublished key, and `arctic` is deprecated, hard-codes Google's addresses and only decodes the ID token.
- Why here: the ticket asks for the library by version, licence and what was verified under Bun, and the spec says the ADR picks it ([Что должен решить ADR, item 2](../issues/01-спайк-библиотеки-и-adr.md#что-должен-решить-adr)); why each candidate was rejected is the spike's own result.
- Without it: tickets 02–07 would have kept `openid-client`, the spec's first candidate, whose answer to a forged signature is to trust TLS, and the fake provider for tests (spec decision 6) would have been impossible with `arctic`.
- Requirement: [Критерии приёмки, items 1 and 2](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: the spike ran against a fake provider on loopback, so its timings say nothing about Google's latency; the real Google was only read (public discovery and JWKS), a real sign-in is the owner's step; the spike code is thrown away, so ticket 02 rebuilds the client from the ADR's rules and its own tests.

## 3. Google re-authentication is refused, the password stays

Code: `docs/adr/0026-google-sign-in.md:243-253` · key lines: 245, 246, 247

```md
### 3. Отказ от повторной аутентификации через Google

Решение 4 спеки (замечание критика 1) принимается. Ответ на решение 16 ADR-0024 («Нужен ли после
появления входа через Google иной способ подтверждения») — **нет, подтверждение опасных действий
остаётся паролем; у аккаунта без пароля сначала задаётся пароль**. Причины:

- Google не поддерживает для такого клиента ни `prompt=login`, ни `max_age`; `auth_time` приходит
  только у проверенного приложения в production. Без них повторный поток при открытой сессии
  Google возвращает новый токен, ничего не спросив: свежий `iat` ничего не доказывает, и украденный
  токен сеанса Driftless по-прежнему мог бы удалить аккаунт. Повторная проверка через Google
  дала бы вид защиты и не дала бы защиты.
```

- What it does: answers ADR-0024 decision 16: dangerous actions stay confirmed by the password, and an account with no password first gets one by an email link.
- Why here: the ticket asks for exactly this answer and the refinement of ADR-0024 decisions 3 and 11 ([Что должен решить ADR, item 3](../issues/01-спайк-библиотеки-и-adr.md#что-должен-решить-adr)); the facts about `prompt=login`, `max_age` and `auth_time` come from the critic review, which cites Google's pages.
- Without it: the epic would build a Google re-authentication that returns a fresh token without asking the person anything, so a stolen session token could still delete the account.
- Requirement: [Критерии приёмки, item 5](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: the Google claims are the critic's reading of Google's documentation, not something this ticket tested; the cost is accepted in the ADR: a Google-only user gets one email before changing the email address or deleting the account.

## 4. Disconnecting Google is a POST, not a DELETE with a body

Code: `docs/adr/0026-google-sign-in.md:398-406` · key lines: 400, 401, 403

```md
### 6. Отвязка: `POST`, а не `DELETE` с телом

Принято: **`POST /account/google/disconnect { password }`**. ADR-0024 записал правило «POST, а не
DELETE с телом: некоторые прокси тело теряют» (`account-api-path.enum.ts:12`, `POST
/account/delete`). Сохранить `DELETE /account/google` с телом значило бы завести в проекте второе
исключение из правила, у которого одна причина существования: красивое имя. RFC 9110 не определяет
смысла у тела `DELETE`, и тот же прокси, который теряет тело у удаления аккаунта, потеряет его и
здесь: правильный запрос получил бы 422 из-за пропавшего пароля. Цена: имя менее «REST-ное»;
принимается.
```

- What it does: replaces the spec's `DELETE /account/google { password }` with `POST /account/google/disconnect { password }`.
- Why here: ADR-0024 recorded the rule "POST, not DELETE with a body" in `account-api-path.enum.ts`, and the ticket asks the ADR to decide and give the reason ([Что должен решить ADR, item 6](../issues/01-спайк-библиотеки-и-adr.md#что-должен-решить-adr)).
- Without it: the project would carry a second exception to the rule, and a proxy that drops the body of `DELETE` would turn a correct request into a 422.
- Requirement: [Критерии приёмки, item 4](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: tickets 04, 06 and 07 still name `DELETE /account/google` in their text; the ADR says the ADR wins, but their text is not edited here.

## 5. A wrong password does not spend the pending link, a 409 does

Code: `docs/adr/0026-google-sign-in.md:515-524` · key lines: 515, 516, 517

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
- Why here: the ticket lists whether a wrong password spends the link as an open question ([Что должен решить ADR, item 9](../issues/01-спайк-библиотеки-и-adr.md#что-должен-решить-adr)); the spec only said a 409 spends it.
- Without it: a typo in the password would force a new round trip to Google, or two tickets would implement the link store with different rules.
- Requirement: [Критерии приёмки, item 4](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: guessing is bounded only by in-process buckets (10 in 15 minutes per email, 20 per client address, 5 per user), which a restart resets; the pending store is one process's memory by design.

## 6. What was deliberately not changed

No source code, no `package.json`, no migration and no `CLAUDE.md`: the spike lives in a scratch directory
outside the repository, and ticket 02 adds `jose` and the migration. ADR-0024 is untouched; the "Уточнено
ADR-0026" mark in it is ticket 02's. The text of tickets 02–07, which still names `DELETE /account/google`
and an `intent` in the body of `authorization`, was not edited; the ADR's "Последствия" says to take the
names from the ADR. Those tickets are outside this ticket's trail.

## 7. How it was checked

- Spike, in a scratch directory under Bun 1.4.4: `bun run run.ts; echo "EXIT=$?"` gave EXIT=0 with 51
  PASS and 0 FAIL (two runs); `bun run google-jwks-check.ts; echo "EXIT=$?"` gave EXIT=0.
- `pnpm lint && pnpm typecheck && pnpm test` exit 0 (930 backend tests pass).
- `gate fast` exit 0, `[gate] green (fast)`.

## Check yourself

1. Why does the ADR refuse to build the JWKS cache on `createRemoteJWKSet` from `jose`, and what does its own cache still cost?
   - Answer: `createRemoteJWKSet` ignores `Cache-Control` and refuses a key rotation within its 30 s cooldown after the previous load; the own `JwksCache` honours `max-age` but keeps the same 30 s cooldown for an unknown `kid`, so a rotation inside it gives one sign-in a 401 `google-rejected`.
   - Lines: `docs/adr/0026-google-sign-in.md:206-209`, `docs/adr/0026-google-sign-in.md:232-236`
2. A person types a wrong password on the link screen. What happens to the pending link, and why is that safe?
   - Answer: nothing, the link is not spent: the per-email (10 in 15 minutes) and per-address (20 in 15 minutes) buckets of `link` fire before the password check and bound the guessing, while spending the link would force a new Google round trip after every typo.
   - Lines: `docs/adr/0026-google-sign-in.md:515-524`
3. Why can a Google-only account not delete itself or change its email straight away?
   - Answer: Google cannot re-authenticate a person for this client, so the only confirmation left is the password; the account has none, so those routes answer 409 `password-required` and the interface leads to "Set a password".
   - Lines: `docs/adr/0026-google-sign-in.md:243-253`
