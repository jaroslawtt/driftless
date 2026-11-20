# 05 — Вход через Google в интерфейсе: кнопки, обработчики потока, /auth/complete, экран привязки (frontend)

Type: task
Status: done 2026-11-19T23:59Z
PR: #246
Blocked by: 02, 03
Source: ../spec.md (решения 1, 3, 6; разделы «Поток входа», «Экран привязки», «Граница безопасности» (конфиг только у backend); «Связи с другими эпиками» (offline-first, offline-resilience)); принятый ADR тикета 01

## Суть

Backend входа через Google и привязки паролем готов (тикеты 02, 03). Тикет даёт браузерную
часть: кнопку «Continue with Google» на `/sign-in` и `/sign-up`, обработчики маршрутов Next,
которые начинают поток и принимают ответ Google (браузер с backend не говорит), страницу
`/auth/complete`, которая пишет `lastUser` и маркер сеанса, как форма входа, и экран
`/sign-in/link-google`. Ветка `intent: "link"` для `/settings` — тикет 06.

Почему `/auth/complete`: после входа форма сама пишет `meta.lastUser` поверх прежнего
пользователя и копию маркера сеанса
(`frontend/src/_pages/(auth)/libs/components/sign-in-form/sign-in-form.tsx:85–99`), а
`refreshLastUser` в `UserMenu` пишет только пустую запись или того же пользователя; вход через
перенаправление, минуя форму, оставил бы в `lastUser` прежнего человека.

## Срез работ

1. Включённость: `GET /auth/google` → `{ enabled }` через `requestApi`, `cache()` на рендер;
   ошибка — как `enabled: false`. Без Google кнопок нет, страницы как сегодня.
2. Кнопка «Continue with Google» на `/sign-in` и `/sign-up` — ссылка (не форма) на
   `/api/auth/google/start?next=<путь>` с `next` страницы.
3. `GET /api/auth/google/start` (route handler; `/api/*` прокси пропускает, правка
   сопоставителя `frontend/src/proxy.ts` не нужна): `next` через `getSafeNextPath`;
   `POST /auth/google/authorization {}` (без `intent`: ADR-0026); кука `google-oauth`
   (`{ state, nonce, codeVerifier, next, intent }`, httpOnly, SameSite=Lax,
   `Path=/api/auth/google`, 10 минут, `Secure` вне разработки); 302 на `url`. Google выключен
   (404 backend) — `/sign-in?status=google-unavailable`.
4. `GET /api/auth/google/callback`: кука читается и удаляется в любом исходе. Нет куки,
   `state` не совпал (сравнение без утечки по времени), `error` от Google —
   `/sign-in?status=google-failed` (`access_denied` — `google-cancelled`). Иначе
   `POST /auth/google { code, codeVerifier, nonce }` с `X-Driftless-Client-Address` и
   `X-Driftless-User-Agent` (`getForwardedClientHeaders`,
   `frontend/src/packages/users/libs/helpers/get-forwarded-client-headers.helper.ts`); ответ
   проверяется схемой `shared`.
   - Успех (200, 201): кука `session` через новый вход пакета сеанса
     (`frontend/src/libs/packages/session/`, рядом со `startSession`, `session.package.ts:108`;
     он же ставит `session-expires`) — пакет остаётся единственным писателем куки; переход на
     `/auth/complete?next=`.
   - 409 `link-required`: кука `google-link` (httpOnly, 10 минут, `Path=/`) с `linkToken`,
     переход на `/sign-in/link-google?next=`.
   - 422, 401, 429 и прочее — статус `/sign-in` по ADR-0026.
5. `/auth/complete` — клиентская страница: `writeLastUser` поверх прежнего пользователя,
   `recordSessionMarker`, затем `router.replace(next)` (`next` через `getSafeNextPath`, иначе
   `/`); каждый шаг ограничен по времени, как в форме входа (`settleWithin`). Откуда страница
   берёт `userId` и `email` и входит ли она в `APP_ROUTE_ACCESS` — по ADR-0026.
6. `/sign-in/link-google` (`SIGNED_OUT` в `APP_ROUTE_ACCESS`,
   `frontend/src/libs/enums/app-route.enum.ts`; макет `(auth)` с боковой частью входа):
   «An account with <адрес Google> already exists. Enter its password to connect Google.»,
   поле пароля (`PasswordInput`), «Connect Google», «Forgot password?» (на `/forgot-password`
   с подставленным адресом, способ — по ADR-0026; сегодня форма начинает с пустого поля,
   `forgot-password-form.tsx:23`), «Cancel» (удаляет куку `google-link`, возврат на
   `/sign-in`). Адрес для экрана — по ADR-0026 (из ожидающей привязки; показать его можно:
   его подтвердил Google). Без куки — возврат на `/sign-in`.
   - Серверное действие шлёт `POST /auth/google/link { linkToken, password }` с пересылаемыми
     заголовками; успех — кука `session` новым входом пакета сеанса, удаление `google-link`,
     `/auth/complete?next=`; неверный пароль — ошибка в форме, введённое остаётся; 409 —
     сообщение по `code` и кука удалена; 429 — сообщение. Один запрос за раз
     (`aria-disabled`), ошибки — `role="alert"`.
7. Статусы `/sign-in`: `google-failed`, `google-cancelled`, `google-unavailable` (и прочие по
   ADR-0026) в `SignInStatus` и `SIGN_IN_STATUS_MESSAGES`
   (`frontend/src/_pages/(auth)/libs/constants/sign-in-status.constant.ts:7–10`).
8. Сервис-воркер: `/api/*` и `/auth/*` он не перехватывает (`frontend/sw/get-request-route.ts:14`,
   `:17`) — проверить тестом, что `/auth/complete` и оба обработчика идут в сеть.
9. `CLAUDE.md`: раздел о входе через Google в интерфейсе (кнопки, обработчики, куки,
   `/auth/complete`, экран привязки, статусы).

## Где в коде

- `frontend/src/app/(auth)/sign-in/page.tsx`, `sign-up/page.tsx`, новый
  `frontend/src/app/(auth)/sign-in/link-google/` (и его `@aside`); новый
  `frontend/src/app/auth/complete/`; новые `frontend/src/app/api/auth/google/start/route.ts`,
  `callback/route.ts` (образец обработчика — `frontend/src/app/api/session/expiry/`).
- `frontend/src/_pages/(auth)/libs/components/` (`sign-in-form`, `sign-up-form`,
  `forgot-password-form`), `libs/constants/sign-in-status.constant.ts`.
- `frontend/src/libs/packages/session/session.package.ts`.
- `frontend/src/packages/users/` (действия, `api/` для обработчиков, помощники).
- `frontend/src/libs/helpers/get-safe-next-path.helper.ts`, `get-path-with-next.helper.ts`.
- `frontend/src/libs/packages/local-copies/` (`writeLastUser`),
  `frontend/src/libs/packages/offline-snapshots/` (`recordSessionMarker`).
- `frontend/src/libs/enums/app-route.enum.ts`, `CLAUDE.md`.

## Тесты

Сначала падающие (vitest):

- кнопки есть при `enabled: true`, нет при `false` и при ошибке запроса;
- `start`: небезопасный `next` отброшен; кука с нужными атрибутами (httpOnly, SameSite=Lax,
  `Path=/api/auth/google`, 10 минут, `Secure` вне разработки); 302 на адрес backend; выключенный
  Google — `google-unavailable`;
- `callback`: кука удалена во всех исходах; нет куки, чужой `state`, `error`, `access_denied` —
  нужные статусы, backend не вызван; успех — кука `session` поставлена пакетом сеанса и
  переход на `/auth/complete`; `link-required` — кука `google-link` и экран привязки;
  заголовки клиента пересланы;
- `/auth/complete`: `writeLastUser` записывает нового пользователя поверх прежнего,
  `recordSessionMarker` вызван, затем `router.replace(next)`; зависшая запись не держит
  переход дольше предела;
- экран привязки: успех ведёт на `/auth/complete`; неверный пароль — `role="alert"`, пароль в
  поле; 409 по `code`; «Cancel» удаляет куку; «Forgot password?» ведёт на `/forgot-password`
  с адресом;
- кука `session` нигде, кроме пакета сеанса, не пишется (существующие тесты пакета).

## Критерии приёмки

- [ ] Без Google на `/sign-in` и `/sign-up` ничего не меняется; с Google — ссылка «Continue
      with Google».
  - evidence: test-run pass · `vitest run` sign-in and sign-up page tests exit 0 · mac - · 2a37f2a4e9316b16162ed85cb42731405dff589d
  - evidence: review pass · PR #246 · - - · ed6566b285ee133f18ae62ff5f7e0f95dc633e5e
- [ ] Поток проходит против backend тикетов 02–03 с поддельным провайдером: новый адрес
      входит, `lastUser` и маркер сеанса записаны через `/auth/complete`.
  - evidence: test-run pass · `vitest run` callback handler and auth-complete tests exit 0 · mac - · 2a37f2a4e9316b16162ed85cb42731405dff589d
  - evidence: review pass · PR #246 · - - · ed6566b285ee133f18ae62ff5f7e0f95dc633e5e
- [ ] Неверный, отсутствующий, повторённый или не строковый `state` (библиотека `state` не проверяет: ADR-0026, решение 1), отсутствие куки, `error` — отказ без сеанса и нужный статус.
  - evidence: test-run pass · `vitest run` callback handler tests exit 0 · mac - · 2a37f2a4e9316b16162ed85cb42731405dff589d
  - evidence: review pass · PR #246 · - - · ed6566b285ee133f18ae62ff5f7e0f95dc633e5e
- [ ] Занятый адрес ведёт на экран привязки; привязка паролем входит; «Forgot password?»
      ведёт в сброс.
  - evidence: test-run pass · `vitest run` link-google and google-link action tests exit 0 · mac - · 2a37f2a4e9316b16162ed85cb42731405dff589d
  - evidence: review pass · PR #246 · - - · ed6566b285ee133f18ae62ff5f7e0f95dc633e5e
- [ ] Кука `session` по-прежнему пишется только пакетом сеанса.
  - evidence: test-run pass · `vitest run` session package tests exit 0 · mac - · 2a37f2a4e9316b16162ed85cb42731405dff589d
  - evidence: review pass · PR #246 · - - · ed6566b285ee133f18ae62ff5f7e0f95dc633e5e
- [ ] `CLAUDE.md` описывает вход через Google в интерфейсе.
  - evidence: commit pass · feat(google-sign-in): Continue with Google, flow handlers, /auth/complete and link screen (google-sign-in/05) · - - · 2a37f2a4e9316b16162ed85cb42731405dff589d
  - evidence: review pass · PR #246 · - - · ed6566b285ee133f18ae62ff5f7e0f95dc633e5e

## Проверка

- `pnpm typecheck`, `pnpm lint`, `pnpm test` — exit 0 (backend-часть `pnpm test` требует
  `docker compose up -d`).
- Ручной прогон против локального backend с поддельным провайдером (тикет 02) — снимки к PR.

## Вне тикета

- `/settings`: Connected accounts, ветка `intent: "link"` в обработчиках, Set a password
  (тикет 06).
- One Tap / Google Identity Services (спека, «Вне эпика»).
- Проверка настоящим Google (владелец, после этого тикета).

## Результат

Сделано во frontend, без изменений backend и без миграции (PR #246). Кнопка «Continue with Google» на
`/sign-in` и `/sign-up` — ссылка на `/api/auth/google/start?next=`, видна только при `GET /auth/google` →
`{ enabled: true }` (ошибка и ответ не по схеме — как выключено). Обработчики `start` и `callback`,
действие привязки и кука потока живут в новом пакете `frontend/src/packages/google-sign-in/` (ADR-0026);
кука `session` ставится существующей `startSession` (ADR-0026 вместо «нового входа» из текста тикета).
`/auth/complete` — серверная страница с `getCurrentUser()` и клиентской частью, которая пишет `lastUser` и
маркер сеанса и уходит на безопасный `next`; экран `/sign-in/link-google` с паролем, «Forgot password?»
(`/forgot-password?source=google-link`, адрес подставлен из куки `google-link`) и «Cancel». Семь статусов
`google-*` на `/sign-in` по ADR-0026. Ответ 409 `link-required` обработчик читает через `requestApiStream`:
`requestApi` отбрасывает все поля тела, кроме `message` и `code`, и `linkToken` потерялся бы.

Ревью: VERIFIED с первого раунда, замечаний нет (PR #246, комментарий 7025701002). Проверяющий прошёл поток
вживую на своих портах с поддельным провайдером: новый адрес, занятый адрес, неверный и верный пароль,
сброс с подставленным адресом, `access_denied`, подделанный `state`, `next=//evil.com`.

Замечено (не исправлялось):

- GitGuardian помечает PR #246 красным: тестовая строка `"wrong-one"`
  (`frontend/src/_pages/(auth)/link-google/link-google.test.tsx:115`) — неверный пароль, набранный в тесте
  против подменённого действия; ложная тревога, не секрет. Инцидент 40638229 владелец может закрыть в
  панели GitGuardian как false positive.
- `requestApi` (`frontend/src/libs/packages/api/api.package.ts:80-96`) теряет поля тела ошибки, кроме
  `message` и `code`; маршрутам, которым нужно больше, приходится обходить его.

Что не проверено: вход настоящим Google; запись `lastUser` и маркера в IndexedDB в браузере (покрыта
модульными тестами); атрибут `Secure` вне разработки; страница входа при выключенном Google в браузере
(покрыта модульными тестами). Полный `pnpm test` у проверяющего дал три таймаута в процессных тестах backend
(`collaboration-history-process`, `collaboration-attachments-process`) при параллельной нагрузке на общую
`driftless_test`; поодиночке оба файла зелёные, а у реализатора и в gate fast весь `pnpm test` — exit 0.
