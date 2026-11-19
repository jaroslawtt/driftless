# Code story — google-sign-in 01: Спайк библиотеки OIDC под Bun и ADR-0026: вход через Google (docs)

Kind: pr · Epic: google-sign-in · Ticket: 01 · PR: - · Language: en

## 1. What was wrong

Tickets 02–07 of the Google sign-in epic would each have had to settle the same forks on their own:
which OIDC library works under Bun, the route and error-code names, the order of refusals, the
rate-limit buckets, what a pending link holds and whether a wrong password spends it, how the
frontend learns the user after a redirect. The spec left the library to a spike (run it, do not
read about it) and the rest to this ADR, and the gaps the ticket lists contradicted ADR-0024
(`DELETE` with a body). The ticket adds ADR-0026, a spike that was run under Bun 1.4.4, and a
"Решения до реализации" section in the spec. It changes no source code. Review of the first round
found that the library choice rested on a false claim, and that the tickets still named routes the ADR
replaced; the second round fixes both.

- Requirement: [Суть](../issues/01-спайк-библиотеки-и-adr.md#суть)

## 2. The first choice rested on a wrong claim about openid-client

Code: `docs/adr/0026-google-sign-in.md:206-212` · key lines: 206, 210, 211

```md
1. **`openid-client` без `enableNonRepudiationChecks` не проверяет подпись:** он принимает токен с
   испорченной подписью и токен неопубликованного ключа (OIDC Core 3.1.3.7 разрешает пропуск,
   когда токен пришёл прямо с token endpoint по TLS). Первая запись решения сочла это свойством
   библиотеки и вывела, что поверх неё нужны `jose` и свой кеш JWKS. Вывод был неверен:
   `enableNonRepudiationChecks(config)` (`build/index.js:767–780` пакета; `authorizationCodeGrant`
   зовёт его на `:711`) запускает `validateApplicationLevelSignature` из `oauth4webapi`, и тот сам
   ходит за JWKS и кеширует его; есть и `setJwksCache` / `getJwksCache`. Повтор с вызовом — ниже.
```

- What it does: corrects the first round's claim. `openid-client` 6.9.0 verifies the ID-token signature against the JWKS once `enableNonRepudiationChecks(config)` is called; it is off by default, and the first spike run did not call it.
- Why here: the ticket asks for the library by version, licence and what was verified under Bun ([Что должен решить ADR, item 2](../issues/01-спайк-библиотеки-и-adr.md#что-должен-решить-adr)); the verifier's finding named the library's source lines, and the spike was re-run with the call (34 PASS and 1 PASS, exit 0): forged signature and a key outside the JWKS refused, `aud`, `iss`, `exp`, both nonces, `azp`, `alg: none` and HS256 refused.
- Without it: the ADR would keep saying that `openid-client` cannot verify the signature, so tickets 02–07 would build their own JWKS cache and claim checks on a wrong premise.
- Requirement: [Критерии приёмки, items 1 and 2](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: the re-run is against a fake provider on loopback, so its timings say nothing about Google's latency; the real Google was only read (public discovery and JWKS) and a real sign-in is the owner's step; the spike code is thrown away, so ticket 02 rebuilds the client from the ADR's rules and its own tests.

## 3. The library is openid-client, and the opt-in call is the price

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
- Requirement: [Критерии приёмки, items 1 and 2](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: the protecting tests are ticket 02's and do not exist yet, so the statement that removing the call turns them red is a requirement, shown today only by the re-run's contrast block (without the call both tokens are accepted); the fixed 300 s cache and the 60 s reread rule were measured with a faked `Date.now`, not against Google.

## 4. Google re-authentication is refused, the password stays

Code: `docs/adr/0026-google-sign-in.md:330-340` · key lines: 332, 333, 334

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

## 5. Disconnecting Google is a POST, not a DELETE with a body

Code: `docs/adr/0026-google-sign-in.md:486-494` · key lines: 488, 489, 491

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
- Risks and test gaps: the replacement is carried by text only; no code or test uses the new path until ticket 04.

## 6. The tickets and the spec now name the ADR's routes

Code: `.scratch/google-sign-in/issues/04-маршруты-настроек-google-и-пароля.md:37-38` · key lines: 37

```md
4. Отвязка: `POST /account/google/disconnect { password }` (по ADR-0026, решение 6: правило «POST, а не
   DELETE с телом» записано в `account-api-path.enum.ts:11–14`). Без пароля — 409
```

- What it does: replaces `DELETE /account/google` with `POST /account/google/disconnect` in the spec and tickets 04 and 06, and drops `intent` from the body of `POST /auth/google/authorization` in the spec and tickets 02, 05 and 06 (the intent stays in the `google-oauth` cookie, as the ADR decides); ticket 07 held neither name.
- Why here: the verifier's finding listed the contradictions between the ADR and the ticket texts; the ADR's "Последствия" says the ADR wins, and the finding asked for minimal edits rather than leaving the choice to whoever picks the ticket up.
- Without it: an implementer who reads ticket 02, 04, 05 or 06 first would build the route and the body the ADR rejected.
- Requirement: [Критерии приёмки, item 6](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: a text edit only; nothing checks the tickets against the ADR except reading, and the cookie's `intent` field remains in tickets 05 and 06 on purpose.

## 7. A wrong password does not spend the pending link, a 409 does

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
- Why here: the ticket lists whether a wrong password spends the link as an open question ([Что должен решить ADR, item 9](../issues/01-спайк-библиотеки-и-adr.md#что-должен-решить-adr)); the spec only said a 409 spends it.
- Without it: a typo in the password would force a new round trip to Google, or two tickets would implement the link store with different rules.
- Requirement: [Критерии приёмки, item 4](../issues/01-спайк-библиотеки-и-adr.md#критерии-приёмки)
- Risks and test gaps: guessing is bounded only by in-process buckets (10 in 15 minutes per email, 20 per client address, 5 per user), which a restart resets; the pending store is one process's memory by design.

## 8. What was deliberately not changed

No source code, no `package.json`, no migration and no `CLAUDE.md`: the spike and its re-run live in
scratch directories outside the repository, and ticket 02 adds `openid-client`, `jose` (for the fake
provider only) and the migration. ADR-0024 is untouched; the "Уточнено ADR-0026" mark in it is ticket
02's. Other lines of the tickets and the spec were not reformatted: the spec's ticket table, which
Prettier would realign, is left as it was.

## 9. How it was checked

- Spike, in a scratch directory under Bun 1.4.4: `bun run run.ts; echo "EXIT=$?"` (first round,
  `jose` + `fetch`, 51 PASS) gave EXIT=0; `bun run google-jwks-check.ts; echo "EXIT=$?"` gave EXIT=0;
  `bun run rerun.ts; echo "EXIT=$?"` (`openid-client` with `enableNonRepudiationChecks`, 34 PASS, 0 FAIL)
  gave EXIT=0; `bun run nostate.ts; echo "EXIT=$?"` (a callback URL with a code and no state) gave EXIT=0.
- `pnpm exec prettier --check` of the ADR (the file Prettier formats) exit 0.
- `pnpm lint && pnpm typecheck && pnpm test` and `gate fast`: see the PR comment of this round.

## 10. What review found and what remains

> REJECTED (round 1): [med] ADR-0026 said openid-client v6 does not verify ID-token signatures; 6.9.0 does, as an opt-in (`enableNonRepudiationChecks`). [low] tickets 02, 05, 06 and the spec still named `POST /auth/google/authorization { intent }` and `DELETE /account/google`.
> VERIFIED (round 2); debt: [low] ADR-0026:212 and story §2 cite openid-client build/index.js:711 for the nonRepudiation call; it is at :984 inside authorizationCodeGrant (substance holds). [low] the library accepts a callback with a code and no state at all, so Next is the only guard; tickets 05 and 07 must test an absent, repeated or non-string state.
> Could not verify: the spike runs (their code was discarded); live Google behaviour (`iss` without a scheme, `hd`, key rotation); the `minimumReleaseAge` status of openid-client 6.9.0 and oauth4webapi 3.8.8 (left to ticket 02).

## Check yourself

1. Why does the ADR now call `enableNonRepudiationChecks` a price and not a detail, and what protects against forgetting it?
   - Answer: without it `openid-client` accepts a token with a forged signature, silently; the call sits in one place (`discover`), and ticket 02's tests must push `bad-signature` and `unknown-kid` through the real exchange and expect a refusal, so deleting the call turns them red.
   - Lines: `docs/adr/0026-google-sign-in.md:206-212`, `docs/adr/0026-google-sign-in.md:275-279`
2. A person types a wrong password on the link screen. What happens to the pending link, and why is that safe?
   - Answer: nothing, the link is not spent: the per-email (10 in 15 minutes) and per-address (20 in 15 minutes) buckets of `link` fire before the password check and bound the guessing, while spending the link would force a new Google round trip after every typo.
   - Lines: `docs/adr/0026-google-sign-in.md:603-612`
3. Why can a Google-only account not delete itself or change its email straight away?
   - Answer: Google cannot re-authenticate a person for this client, so the only confirmation left is the password; the account has none, so those routes answer 409 `password-required` and the interface leads to "Set a password".
   - Lines: `docs/adr/0026-google-sign-in.md:330-340`
