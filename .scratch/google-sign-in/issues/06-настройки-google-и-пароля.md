# 06 — /settings: Connected accounts, Set a password, «Set a password first» (frontend)

Type: task
Status: done 2026-11-20T12:35Z
PR: #248
Blocked by: 04, 05
Source: ../spec.md (решение 4; разделы «Аккаунт без пароля», «/settings: Connected accounts», «Поток входа» (шаг 2, `intent: "link"`)); принятый ADR тикета 01

## Суть

Маршруты настроек готовы (тикет 04), обработчики потока Google — тоже (тикет 05). Тикет даёт
`/settings` новый раздел Connected accounts (привязка и отвязка Google), «Set a password» для
аккаунта без пароля и вместо полей разделов Email и Delete account у такого аккаунта — ссылку
на раздел Password.

## Срез работ

1. Серверные действия в `frontend/src/packages/users/` через `requestAccount`
   (`libs/helpers/request-account.helper.ts`): ответы проверяются схемами `shared`, новые коды
   (`password-required`, `identity-taken`, `already-linked`, `wrong-password`, 404 привязки, 429) — в `AccountFailure`, 401 — на `/session-expired?next=/settings`, как у остальных
   действий аккаунта. Сервер страницы читает `GET /account/google` (`identity`, `hasPassword`)
   для HTML.
2. Ветка `intent: "link"` в обработчиках тикета 05:
   - `start` с `/settings` просит `POST /auth/google/authorization {}` (тело то же, что у
     входа; `intent=link` только в куке `google-oauth` и приходит в `start` по ADR-0026);
   - `callback` при `intent: "link"` зовёт `POST /account/google/pending { code, codeVerifier,
nonce }` с сеансом, кладёт `linkToken` в куку `google-link` и ведёт на
     `/settings?google=confirm`; отказ и `access_denied` — `/settings?google=failed|cancelled`
     (по ADR-0026).
3. Раздел Connected accounts — после Email (`AccountSettings`): «Google» и адрес привязки или
   «Not connected».
   - Connect Google (аккаунт с паролем): ссылка на поток с `intent: "link"`. На
     `/settings?google=confirm` раздел просит текущий пароль (`PasswordInput`) и шлёт
     `POST /account/google { linkToken, password }` (действие читает куку `google-link` на
     сервере и удаляет её по итогу). Отказы — `role="alert"` с объяснением
     (`wrong-password`, `identity-taken`, `already-linked`, истёкшая привязка — начать заново),
     пароль в поле остаётся.
   - Disconnect (только с паролем): пароль и отвязка (`POST /account/google/disconnect`,
     ADR-0026); сообщение, что остальные сеансы завершены; список сеансов читается заново.
     Без пароля вместо кнопки — «Set a password first…» со ссылкой на раздел Password.
   - Строка статуса возврата `?google=confirm|failed|cancelled`; итог привязки и отвязки —
     только из ответа сервера, в вежливой строке `role="status"`; затем `router.refresh()`.
4. Раздел Password у аккаунта без пароля: «Set a password» и одна кнопка «Email me a link»
   (`POST /account/password/setup`); итог — строка статуса, отказ (429 и прочие по ADR-0026) —
   `role="alert"`. У аккаунта с паролем раздел как сегодня.
5. Разделы Email и Delete account у аккаунта без пароля вместо полей показывают «Set a
   password first to change your email» / «Set a password first to delete your account» со
   ссылкой на раздел Password. Если сервер всё же ответил 409 `password-required` (пароль
   убран в другой вкладке) — то же сообщение.
6. Все формы раздела — один запрос за раз (`aria-disabled`, второй submit игнорируется),
   фокус после изменения — на заголовок раздела, как в остальных разделах `/settings`.
7. `CLAUDE.md`: Connected accounts, Set a password и «Set a password first» в разделе
   «Account settings».

## Где в коде

- `frontend/src/_pages/settings/libs/components/` (`account-settings`, `password-section`,
  `email-section`, `delete-account-section`, новый раздел Connected accounts),
  `frontend/src/app/settings/page.tsx`.
- `frontend/src/packages/users/libs/actions/` (образцы — `account-password-change.action.ts`,
  `account-email-change.action.ts`), `libs/helpers/request-account.helper.ts`.
- Обработчики `frontend/src/app/api/auth/google/` — тикет 05.
- `frontend/src/libs/packages/session/` (чтение `google-link`, если ADR-0026 кладёт его туда).
- `shared/src/packages/account/` (схемы и коды тикета 04).
- `CLAUDE.md`.

## Тесты

Сначала падающие (vitest, поддельные действия):

- аккаунт с паролем без Google: «Not connected», Connect ведёт в поток с `intent: "link"`;
  `?google=confirm` — форма пароля; успех показывает адрес из ответа; `wrong-password`,
  `identity-taken`, `already-linked`, 404 — `role="alert"`, пароль сохранён;
- аккаунт с Google и паролем: Disconnect с паролем — «Not connected» только после ответа,
  сообщение о завершённых сеансах; отказ — `role="alert"`;
- аккаунт без пароля: Password — «Set a password» и «Email me a link»; Email и Delete
  account — «Set a password first…» со ссылкой, полей нет; Disconnect недоступен с той же
  ссылкой; 409 `password-required` от сервера показывает то же;
- `?google=failed` и `cancelled` — строка статуса;
- обработчик `callback` при `intent: "link"`: зовёт `pending` с сеансом, кладёт `google-link`,
  ведёт на `?google=confirm`; отказы — нужные статусы;
- один запрос за раз: второй submit во время запроса ничего не шлёт.

## Критерии приёмки

- [ ] Привязка Google на `/settings` — поток Google, затем пароль; отвязка — паролем; итог из
      ответа сервера.
  - evidence: test-run pass · `pnpm test` exit 0 · mac - · c8236364e82984edb580266453eefa3b8acca536
  - evidence: review pass · PR #248 · - - · 6336f0c473a5fc8c6f4c3577feacf6ab3d8f4fcf
- [ ] Аккаунт без пароля задаёт пароль письмом; Email, Delete account и Disconnect ведут к
      «Set a password».
  - evidence: test-run pass · `pnpm test` exit 0 · mac - · c8236364e82984edb580266453eefa3b8acca536
  - evidence: review pass · PR #248 · - - · 6336f0c473a5fc8c6f4c3577feacf6ab3d8f4fcf
- [ ] Ошибки — `role="alert"`, итоги — `role="status"`, как в остальных разделах.
  - evidence: test-run pass · `pnpm test` exit 0 · mac - · c8236364e82984edb580266453eefa3b8acca536
  - evidence: review pass · PR #248 · - - · 6336f0c473a5fc8c6f4c3577feacf6ab3d8f4fcf
- [ ] `CLAUDE.md` описывает раздел Connected accounts и Set a password.
  - evidence: commit pass · feat(google-sign-in): Connected accounts, Set a password and Set a password first in /settings (google-sign-in/06) · - - · c8236364e82984edb580266453eefa3b8acca536
  - evidence: review pass · PR #248 · - - · 6336f0c473a5fc8c6f4c3577feacf6ab3d8f4fcf

## Проверка

- `pnpm typecheck`, `pnpm lint`, `pnpm test` — exit 0 (backend-часть `pnpm test` требует
  `docker compose up -d`).
- Ручной прогон против локального backend с поддельным провайдером — снимки к PR.

## Вне тикета

- Аватар из Google (`picture`; спека, «Вне эпика»).
- Повторная аутентификация через Google перед опасными действиями (спека, «Вне эпика»).
- Сквозная проверка в браузере (тикет 07).

## Результат

Сделано во frontend, без изменений backend и без миграции (PR #248). На `/settings` после Email — раздел
Connected accounts: «Google» и адрес привязки или «Not connected». «Connect Google» ведёт в
`/api/auth/google/start?intent=link&next=/settings`; `start` с `intent=link` без сеанса ведёт на
`/sign-in?next=/settings`, намерение хранится только в куке `google-oauth`, и `callback` при `intent: "link"`
зовёт `POST /account/google/pending` с сеансом, кладёт `{ linkToken, email }` в куку `google-link` и ведёт на
`/settings?google=confirm`, где раздел просит пароль (`POST /account/google`). Отвязка — паролем, после неё
сообщение о завершённых сеансах и новое чтение списка сеансов. Аккаунт без пароля получает «Set a password» с
«Email me a link» (`POST /account/password/setup`), а Email, Delete account и Disconnect — строку «Set a
password first…» со ссылкой на раздел Password; тот же текст при 409 `password-required` от сервера. Статусы
возврата `?google=` — все семь по ADR-0026.

Отступления от текста тикета (решено без владельца, подтвердить): `requestApiStreamWithSession` получил
необязательный аргумент, оставляющий тело 401: на `POST /account/google/pending` backend отвечает 401 и на
мёртвый сеанс, и на `google-rejected`, и только первый ведёт на `/session-expired`. `requestAccount` теперь
считает `email-taken` только 409 без кода; 409 с неизвестным кодом — общая ошибка.

Ревью: раунд 1 — REJECTED за отсутствие теста ветки 409 `password-required` в действии удаления аккаунта
(PR #248, комментарий 7039321154); доработка добавила два теста, каждый краснеет на своём мутанте; раунд 2 —
VERIFIED (комментарий 7039675279). Проверяющий прошёл раздел вживую на своих портах с поддельным провайдером
и снял экраны: пароль без Google, `?google=failed`, подтверждение паролем, неверный пароль, привязанный
аккаунт, отвязка, аккаунт без пароля.

На рассмотрение (не исправлялось):

- [low] `frontend/src/_pages/settings/settings.tsx:42-49`: любой сбой `GET /account/google` (5xx, таймаут,
  ответ не по схеме) читается как «Google выключен» и «пароль есть»; правильнее считать выключенным только 404.
  Аккаунт без пароля до перезагрузки увидит формы Email и Delete account.

Замечено:

- [low] `connected-accounts-section.tsx`, `onLink`: при 409 `password-required` кука `google-link` не
  удаляется (привязка не потрачена, вреда нет); `?google=confirm` остаётся в адресе после привязки и
  отвязки (ни на что не влияет).
- Первый прогон gate fast доработки упал на гоночном backend-тесте пространств («a move and a member's join
  in parallel…», общая `driftless_test`), второй прошёл без изменений кода: нестабильный тест, к этому
  тикету не относится.

Что не проверено: вход и привязка настоящим Google; отправка письма «Email me a link» из интерфейса;
снимки статусов `already-linked`, `identity-taken`, `unavailable`. Сквозной прогон в браузере — тикет 07.
