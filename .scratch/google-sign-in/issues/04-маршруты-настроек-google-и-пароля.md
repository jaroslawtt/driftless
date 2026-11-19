# 04 — Маршруты настроек: Google в аккаунте, Set a password, отказ password-required (backend)

Type: task
Status: done 2026-11-19T22:46Z
PR: #244
Blocked by: 02
Source: ../spec.md (решения 4, 5, 7, 8; разделы «Аккаунт без пароля», «/settings: Connected accounts», «Граница безопасности», «Связи с другими эпиками» (account, collaboration)); принятый ADR тикета 01

## Суть

Аккаунту нужно привязать и отвязать Google из настроек, а аккаунту без пароля — задать пароль
и не пройти мимо подтверждения опасных действий. Сегодня смена пароля, смена email и удаление
проверяют пароль (`backend/src/packages/account/account.service.ts:164`, `:288`, `:372`), а
повторной аутентификации через Google нет и не будет (решение 4). Тикет даёт маршруты
`account` для Google, «Set a password» письмом и отказ 409 `password-required`. Интерфейс —
тикет 06.

## Срез работ

Все маршруты — за `sessionPlugin`, под `ApiPath.ACCOUNT` (имена в `AccountApiPath`,
`shared/src/packages/account/libs/enums/account-api-path.enum.ts`, коды в `AccountErrorCode`);
тела `z.strictObject`, до 4 KiB, 413 до чтения, 422 на нарушение; порядок отказов 413/422,
429, затем 401/403/404/409 (точный — по ADR-0026); корзины — `AccountLimit.PASSWORD`
(5 в 15 минут, `backend/src/packages/account/libs/constants/account-limit.constant.ts:8`), 429
с `Retry-After`. Без конфига Google маршруты `/account/google*` — 404.

1. `GET /account/google` → `{ identity: { email, linkedAt } | null, hasPassword }`. Тратит ли он
   корзину — по ADR-0026.
2. `POST /account/google/pending { code, codeVerifier, nonce }`: обмен кода и проверка
   ID-токена тем же кодом, что `POST /auth/google` (тикет 02); личность кладётся в хранилище
   ожидающих привязок с id вызывающего; ответ `{ linkToken }`. `email_verified` не `true` и
   отказ проверки — те же 422 `email-unverified` и 401 `google-rejected`.
3. `POST /account/google { linkToken, password }` (аккаунт с паролем): корзина `PASSWORD`;
   неверный пароль — 403 `wrong-password`; привязка чужого сеанса или истёкшая — 404; 409
   `identity-taken` (этот Google у другого аккаунта, в том числе гонка на уникальном индексе)
   и 409 `already-linked`; успех — строка личности и письмо `google-linked` после коммита.
   Аккаунт без пароля — 409 `password-required`.
4. Отвязка: `POST /account/google/disconnect { password }` (по ADR-0026, решение 6: правило «POST, а не
   DELETE с телом» записано в `account-api-path.enum.ts:11–14`). Без пароля — 409
   `password-required`; корзина `PASSWORD`; неверный пароль — 403 `wrong-password`; без
   личности — отказ по ADR-0026. Успех в одной транзакции: удаление личности и завершение
   остальных сеансов (`SessionService.revokeOthersOfUser`,
   `backend/src/packages/sessions/session.service.ts:171`); после коммита `announceRevoked`
   (их соединения закрываются 4401) и письмо `google-unlinked`.
5. `POST /account/password/setup` (без тела или с пустым — по ADR-0026): то же, что запрос
   сброса для своего адреса (`backend/src/packages/password-reset/password-reset.service.ts:212`
   `request`): та же таблица токенов, корзина сброса по email (3 в час), письмо нового вида
   `password-setup` («Set a password for your Driftless account»), ссылка
   `FRONTEND_ORIGIN/reset-password#token=`. Подтверждение — существующий
   `POST /auth/password-reset/confirm` без изменений (он завершает все сеансы). Ответ у
   аккаунта с паролем и при пустой корзине по email — по ADR-0026.
6. Отказ 409 `{ code: "password-required" }` у аккаунта без пароля в смене email
   (`account.service.ts:267`) и удалении (`:351`) — после ограничителя, до любой записи, перед
   `encrypt.verify` (`:288`, `:372`); у смены пароля (`:148`) — по ADR-0026. Заменяет
   временный отказ тикета 02.
7. Смена email аккаунта с личностью Google личность сохраняет (решение 5) — тест.
8. Письма: виды `google-unlinked` и `password-setup` (и `google-linked`, если тикет 03 ещё не
   слит) в `MAIL_KINDS`; тексты по ADR-0026; только адрес аккаунта, адрес Google маской
   (`maskEmail`), без имени; после коммита через `notifyDetached`.
9. Логи: только вид события и коды; ни кода Google, ни токенов, ни `sub`, ни адресов, ни имени.
10. `CLAUDE.md`: маршруты `account` для Google и Set a password в разделах «Account settings» и
    «Mail», 409 `password-required`.

Параллельно с тикетом 03 (спека, «Тикеты и порядок»): общие `MAIL_KINDS` и `CLAUDE.md`,
конфликт при слиянии разрешает второй.

## Где в коде

- `backend/src/packages/account/account.controller.ts`, `account.service.ts`,
  `libs/constants/account-limit.constant.ts`, `libs/helpers/` (тексты писем; образец —
  `get-email-changed-mail.helper.ts`, `mask-email.helper.ts`).
- `backend/src/packages/password-reset/password-reset.service.ts` (`request`; текст письма —
  `libs/helpers/get-password-reset-mail.helper.ts`).
- `backend/src/packages/sessions/session.service.ts` (`revokeOthersOfUser`, `announceRevoked`).
- Хранилище ожидающих привязок, проверка токена, репозиторий личностей — тикет 02.
- `backend/src/libs/packages/mailer/libs/constants/mail-kind.constant.ts`.
- `shared/src/packages/account/` (пути, схемы, `AccountErrorCode`).
- `CLAUDE.md`.

## Тесты

Сначала падающие (`bun test`, поддельный провайдер, `InMemoryMailer`):

- `GET /account/google`: без личности и с ней, `hasPassword` у обоих видов аккаунта;
- привязка: `pending`, затем верный пароль — личность, письмо `google-linked`; неверный — 403
  `wrong-password`, ничего не записано; `linkToken` другого пользователя и истёкший — 404;
  `identity-taken`, `already-linked`;
- отвязка: верный пароль — личности нет, остальные сеансы удалены и сообщены (открытое
  соединение другого сеанса закрыто 4401), текущий жив, письмо `google-unlinked`; без пароля —
  409 `password-required`, ничего не записано;
- Set a password: токен в `password_reset_tokens`, письмо `password-setup` со ссылкой
  `#token=`; подтверждение существующим маршрутом задаёт пароль и завершает все сеансы; после
  этого вход паролем работает;
- аккаунт без пароля: смена email и удаление — 409 `password-required`, ничего не записано,
  `encrypt.verify` не вызван;
- смена email аккаунта с Google: после неё тот же `sub` входит в тот же аккаунт;
- корзина `PASSWORD`: 429 с `Retry-After`; 413 и 422 раньше 429;
- логи прогона не содержат кода, токенов, `sub`, адресов и имени.

## Критерии приёмки

- [ ] Привязка и отвязка Google в настройках — только с паролем; письма на адрес аккаунта.
  - evidence: test-run pass · `pnpm lint && pnpm typecheck && pnpm test` exit 0 · mac - · 4c655860d5cae394bd3a2e99dd129b7d77da21c7
  - evidence: review pass · PR #244 · - - · 50c5b0fc2321ab8454b1b2f42c4c7ed2ce00b9f7
- [ ] Отвязка завершает остальные сеансы (4401), текущий остаётся.
  - evidence: test-run pass · `pnpm lint && pnpm typecheck && pnpm test` exit 0 · mac - · 4c655860d5cae394bd3a2e99dd129b7d77da21c7
  - evidence: review pass · PR #244 · - - · 50c5b0fc2321ab8454b1b2f42c4c7ed2ce00b9f7
- [ ] Аккаунт без пароля задаёт пароль письмом `password-setup` через существующее
      подтверждение сброса.
  - evidence: test-run pass · `pnpm lint && pnpm typecheck && pnpm test` exit 0 · mac - · 4c655860d5cae394bd3a2e99dd129b7d77da21c7
  - evidence: review pass · PR #244 · - - · 50c5b0fc2321ab8454b1b2f42c4c7ed2ce00b9f7
- [ ] Смена email, удаление и отвязка у аккаунта без пароля — 409 `password-required`,
      ничего не записано.
  - evidence: test-run pass · `pnpm lint && pnpm typecheck && pnpm test` exit 0 · mac - · 4c655860d5cae394bd3a2e99dd129b7d77da21c7
  - evidence: review pass · PR #244 · - - · 50c5b0fc2321ab8454b1b2f42c4c7ed2ce00b9f7
- [ ] Смена email сохраняет личность Google.
  - evidence: test-run pass · `pnpm lint && pnpm typecheck && pnpm test` exit 0 · mac - · 4c655860d5cae394bd3a2e99dd129b7d77da21c7
  - evidence: review pass · PR #244 · - - · 50c5b0fc2321ab8454b1b2f42c4c7ed2ce00b9f7
- [ ] `CLAUDE.md` описывает новые маршруты, письма и `password-required`.
  - evidence: commit pass · docs(google-sign-in): CLAUDE.md for the Google settings routes, Code story of ticket 04 · - - · 4c655860d5cae394bd3a2e99dd129b7d77da21c7
  - evidence: review pass · PR #244 · - - · 50c5b0fc2321ab8454b1b2f42c4c7ed2ce00b9f7

## Проверка

- `docker compose up -d`, затем `pnpm --filter @driftless/backend test` — exit 0.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` — exit 0.

## Вне тикета

- Раздел Connected accounts, «Set a password» и «Set a password first» на `/settings`,
  обработчик ответа Google с `intent: "link"` (тикет 06).
- Повторная аутентификация через Google (спека, «Вне эпика»).

## Результат

Сделано на backend, без интерфейса и без миграции. Маршруты `account` (`AccountApiPath.GOOGLE`,
`GOOGLE_PENDING`, `GOOGLE_DISCONNECT`, `PASSWORD_SETUP`): `GET /account/google`, `POST
/account/google/pending`, `POST /account/google`, `POST /account/google/disconnect`, `POST
/account/password/setup`; методы `AccountService.getGoogle`, `createGooglePending`, `linkGoogle`,
`disconnectGoogle`, `requestPasswordSetup`; `PasswordResetService.requestSetup`;
`UserIdentityRepository.deleteByUserId`; виды писем `google-unlinked` и `password-setup`
(`getGoogleUnlinkedMail`, `getPasswordSetupMail`, тексты решения 4 ADR-0026). Порядок отказов и корзины — по
ADR-0026 (решения 5, 7–9): `GET` без корзины; `pending` в `PROFILE`; привязка, отвязка и `setup` в `PASSWORD`
(общей со сменой пароля, email и удалением); `setup` у аккаунта с паролем — 409 `password-already-set`, при
пустой корзине по email или процесса — 429 с `Retry-After` (прежний токен жив); без личности отвязка — 409
`not-linked`. Четыре маршрута `/account/google*` без конфига Google — 404 до чтения сеанса; `password/setup` от
конфига не зависит. Анонимный `POST /auth/password-reset/request` теперь выбирает вид письма по состоянию
аккаунта (без пароля — `password-setup`), ответ и корзины прежние. 409 `password-required` в смене пароля,
email и удалении уже стоял с тикета 02; здесь он закрыт тестом и описан в `CLAUDE.md`. В `CLAUDE.md`
добавлен раздел «Google in the account settings», обновлён список видов писем.

Тесты (`account-google.test.ts`, 25 новых, поддельный провайдер и `InMemoryMailer`): `GET` у обоих видов
аккаунта, без корзины, 401 и 404 при выключенном Google; привязка (письмо с маской, неверный пароль 403 с
живой привязкой, чужая, неизвестная, истёкшая и привязка вида «вход» — 404, `identity-taken` и
`already-linked` на `pending` и в гонке, `password-required` без `encrypt.verify`, 429 и 413/422 до него);
отвязка (сеансы удалены и сообщены, текущий жив, письмо; 403; 409 `password-required`; 409 `not-linked`);
Set a password (токен, письмо со ссылкой `#token=`, подтверждение существующим маршрутом, вход с новым
паролем, пустое тело и `{}`, 409 `password-already-set`, 429 на четвёртом запросе с токеном на месте, вид
письма у анонимного запроса); смена email с сохранением личности; журнал без кода, токенов, `sub`, адресов и
имени.

Что не проверено: вход настоящим Google и настоящий SMTP; настоящее закрытие веб-сокета с 4401 при отвязке
(слушателю отзыва передаются хеши, соединение не открывается). Полный `pnpm test` при первом прогоне дал
таймауты процессных тестов из-за блокировок общей `driftless_test` (параллельные прогоны других сеансов);
затронутые файлы (`account`, `account-google`, `password-reset`) в одиночном прогоне зелёные.

Замечание: `assertGoogleFree` в транзакции привязки читает через общий клиент, а не через `executor`
(как и `assertIdentityFree` тикета 03); гонку решают уникальные индексы.

Code story: `../stories/04-маршруты-настроек-google-и-пароля.md`.

Ревью (PR #244). Раунд 1 — REJECTED: [med] не было теста на то, что отзыв остальных сеансов при
отвязке идёт в одной транзакции с удалением личности (мутант без `executor` оставлял все 25 тестов
зелёными); [low] комментарий `findBySubject` стоял над `deleteByUserId`. Доработка (50c5b0f): тест
«a failure after the session revoke rolls the whole disconnect back» (500, личность и оба сеанса
на месте, никто не уведомлён, письма нет; на мутанте падает), комментарий возвращён. Раунд 2 —
VERIFIED. Отмечено, не блокирует:

- [low] `backend/src/packages/account/account-google.test.ts` — 1153 строки (предупреждение gate
  свыше 1000); разделить на привязку, отвязку и Set a password.
- [low] зелёный gate второго раунда — попадание в кеш того же дерева, а не свежий прогон.
