# 02 — Вход и регистрация через Google на backend, nullable пароль, поддельный провайдер (backend)

Type: task
Status: done 2026-11-19T17:29Z
PR: #240
Blocked by: 01
Source: ../spec.md (решения 1, 2, 3, 6, 7, 9; разделы «Поток входа» (шаги 2, 4, 6), «Аккаунт без пароля» (вход паролем), «Граница безопасности»); принятый ADR тикета 01

## Суть

Сегодня пароль обязателен (`backend/src/packages/users/user.model.ts:24`,
`backend/src/packages/users/user.entity.ts:45`), а внешних личностей не хранит ни одна таблица.
Тикет даёт backend входа и регистрации через Google: таблицу личностей, nullable
`password_hash`, конфиг `GOOGLE_*`, три маршрута потока, хранилище ожидающих привязок и
поддельный OIDC-провайдер, на котором держатся все тесты эпика. Интерфейса тикет не добавляет
(тикет 05); привязки паролем (тикет 03) и маршрутов настроек (тикет 04) тоже.

## Срез работ

1. Миграция (только через `pnpm --filter @driftless/backend db:generate`; следующая после
   `backend/drizzle/0022_natural_energizer.sql`):
   - новая таблица `user_identities`: `provider`, `subject`, `user_id` (каскад при удалении
     пользователя), `email` на момент привязки, `created_at`; уникальны `(provider, subject)` и
     `(user_id, provider)`. Модель — файл `*.model.ts`, импортирующий модель `users` напрямую
     (правило `drizzle-kit` из `CLAUDE.md`); место пакета — по ADR-0026;
   - `users.password_hash` становится nullable.
2. Пароль, которого может не быть, — во всех четырёх местах проверки (спека, «Риски»: пропущенное
   место — вход в чужой аккаунт или 500):
   - `UserEntity.getPasswordHash()` отвечает `string | null`;
   - вход паролем (`backend/src/packages/auth/auth.service.ts:149–157`): аккаунт без пароля
     получает тот же 401 `INVALID_CREDENTIALS`, проверка идёт против `DUMMY_PASSWORD_HASH`, и
     совпадение с ним не считается верным паролем (иначе пароль от `DUMMY_PASSWORD_HASH` открыл
     бы любой аккаунт без пароля);
   - смена пароля, смена email, удаление (`backend/src/packages/account/account.service.ts:164`,
     `:288`, `:372`): `null` никогда не доходит до `encrypt.verify` и не считается верным
     паролем; отказ без записи — по ADR-0026 (окончательный 409 `password-required` — тикет 04).
3. Конфиг (`backend/src/libs/packages/config/libs/validation-schemas/environment.validation-schema.ts`):
   `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ISSUER` (по умолчанию
   `https://accounts.google.com`, `http:` только вне `NODE_ENV=production`); плохое значение
   останавливает старт, как остальные. Без значений Google выключен. `backend/.env.example` —
   пустые строки с комментарием.
4. Маршруты под `/auth` (имена в `AuthApiPath`, `shared/src/packages/auth/libs/enums/auth-api-path.enum.ts`;
   схемы и коды в `shared`; тела `z.strictObject`, до 4 KiB, 413 до чтения, 422 на нарушение;
   порядок отказов — по ADR-0026):
   - `GET /auth/google` → `{ enabled }`; без конфига `{ enabled: false }`;
   - `POST /auth/google/authorization {}` (тело пустое, без `intent`: ADR-0026, решение 1) → `{ url, state, nonce,
codeVerifier }`: адрес из discovery-документа `GOOGLE_ISSUER`, `redirect_uri` =
     `FRONTEND_ORIGIN` + `/api/auth/google/callback`, `code_challenge_method=S256`,
     `prompt=select_account`, scopes `openid email profile`, без `access_type=offline`.
     Ограничитель — 60 в минуту на адрес клиента (`getClientAddress`);
   - `POST /auth/google { code, codeVerifier, nonce }`: обмен кода, проверка ID-токена (`openid-client` 6.9.0
     с `enableNonRepudiationChecks`, ADR-0026, решение 2: подпись по JWKS, только RS256, `iss`
     ровно `GOOGLE_ISSUER`, `aud` — client id, `azp` при нескольких аудиториях, `exp` с допуском
     60 с, `nonce`), затем:
     - `sub` известен — сеанс его аккаунта, 200, тело как у `POST /auth/sign-in`;
     - `sub` неизвестен, адрес свободен — в одной транзакции пользователь без пароля, личность
       и сеанс, 201;
     - `sub` неизвестен, адрес занят — 409 `{ code: "link-required", linkToken }`, в базу
       ничего не пишется; гонка за адрес (`users_email_unique`) — тоже `link-required`;
     - `email_verified` не `true` — 422 `email-unverified`;
     - подпись, `aud`, `nonce`, срок не те или обмен не удался — 401 `google-rejected` без
       подробностей.
       Ограничители — корзины входа `SignInLimit` по адресу клиента (20 в 15 минут) и процесса
       (предупреждение); 429 с `Retry-After`. Новый сеанс хранит `X-Driftless-User-Agent`, как
       вход паролем.
   - Без конфига все маршруты, кроме `GET /auth/google`, отвечают 404.
5. Имя нового аккаунта: `name` из токена, иначе адрес до `@`; управляющие символы убраны,
   обрезка до `FULL_NAME_MAX_LENGTH` = 100 по графемам, короче `FULL_NAME_MIN_LENGTH` = 2 —
   дополняется адресом (`shared/src/packages/users/libs/enums/user-validation-rule.enum.ts`).
   Адрес — `normalizeEmail`. Из токена читаются только `sub`, `email`, `email_verified`, `name`.
6. Хранилище ожидающих привязок в памяти процесса по образцу `CollaborationTicketStore`
   (`backend/src/packages/collaboration/libs/packages/ticket-store/ticket-store.package.ts:23`):
   10 минут, одноразовое, держит `sub`, адрес Google и id найденного аккаунта; устройство и
   пределы — по ADR-0026. Тикеты 03 и 04 им пользуются.
7. Поддельный OIDC-провайдер (решение 6): небольшой HTTP-сервер со своими ключами, discovery,
   JWKS, страницей авторизации, которая сразу отвечает перенаправлением с кодом, и обменом
   кода; умеет отклонения, нужные тестам (по ADR-0026). Запускается и из `bun test`, и отдельно
   (тикет 07: Playwright и отдельный процесс backend). В Google тесты не ходят никогда.
8. Логи: только вид события и коды; ни кода, ни токенов, ни `sub`, ни адреса, ни имени.
9. Удаление аккаунта удаляет личности каскадом (решение 9) — тест.
10. `CLAUDE.md`: раздел о входе через Google на backend (таблица, nullable пароль, конфиг,
    маршруты, коды, хранилище, поддельный провайдер), упоминание `GOOGLE_*` в описании
    `backend/.env.example`.

## Где в коде

- `backend/src/packages/users/user.model.ts`, `user.entity.ts`, `user.repository.ts` (`create`,
  `:43`), новая модель личности и её репозиторий; `backend/drizzle/` (сгенерированная миграция).
- `backend/src/packages/auth/auth.service.ts`, `auth.controller.ts` (образец маршрута входа —
  `:96`), `libs/constants/` (`SignInLimit`, `DUMMY_PASSWORD_HASH`), `libs/helpers/`
  (`getClientAddress`).
- `backend/src/packages/account/account.service.ts` (три места проверки пароля).
- `backend/src/packages/sessions/session.service.ts` (`create`, `:80`).
- `backend/src/libs/packages/config/`, `backend/src/libs/packages/rate-limiter/`.
- `shared/src/packages/auth/` (пути, схемы тел и ответов, коды).
- `CLAUDE.md`, `backend/.env.example`; зависимость из ADR-0026 в `backend/package.json`,
  `pnpm-lock.yaml`.

## Тесты

Сначала падающие (`bun test` на `driftless_test`, поддельный провайдер):

- новый адрес — 201, пользователь без пароля, строка личности, сеанс; имя из `name`, без `name`
  — из адреса, длинное обрезано до 100 графем, короткое дополнено;
- известный `sub` — 200 и сеанс того же аккаунта, в том числе после смены адреса аккаунта;
- `sub` неизвестен, адрес занят (в любом регистре) — 409 `link-required` с `linkToken`, в
  `users` и `user_identities` ничего не добавлено; гонка двух регистраций за один адрес — одна
  201, другая `link-required`;
- неверные подпись, `aud`, `iss`, `nonce`, истёкший `exp`, `alg` не RS256 — 401
  `google-rejected`, сеанса нет; `email_verified: false` — 422 `email-unverified`;
- неизвестный `kid` перечитывает JWKS один раз (кеш старше 60 с), а токены `bad-signature` и
  `unknown-kid` отклонены через настоящий `exchangeCode`: удаление `enableNonRepudiationChecks`
  из `discover` краснит оба теста;
- вход паролем в аккаунт без пароля — 401 тем же телом, что неверный пароль, в том числе с
  паролем, которому соответствует `DUMMY_PASSWORD_HASH`;
- смена пароля, смена email и удаление у аккаунта без пароля ничего не записывают и не дают 500;
- без конфига: `GET /auth/google` — `{ enabled: false }`, остальные маршруты — 404;
- 413, 422 и 429 с `Retry-After` в порядке ADR-0026;
- удаление аккаунта удаляет его личности;
- вывод логов прогона не содержит кода, токенов, `sub`, адреса и имени из поддельного токена.

## Критерии приёмки

- [ ] Миграция создаёт `user_identities` с двумя уникальными индексами и делает
      `password_hash` nullable; применяется к `driftless_test` preload-ом.
  - evidence: gate pass · `gate fast` exit 0 · mac - · dee29240e95d6ba012d7dc3072c07cd7f3526279
- [ ] Новый адрес через Google создаёт аккаунт без пароля и личность; известный `sub` входит,
      даже если адрес аккаунта сменён.
  - evidence: gate pass · `gate fast` exit 0 · mac - · dee29240e95d6ba012d7dc3072c07cd7f3526279
- [ ] Занятый адрес даёт 409 `link-required` и не пишет в базу.
  - evidence: gate pass · `gate fast` exit 0 · mac - · dee29240e95d6ba012d7dc3072c07cd7f3526279
- [ ] Неверный `nonce`, `aud`, подпись, срок или `email_verified: false` — отказ без сеанса.
  - evidence: gate pass · `gate fast` exit 0 · mac - · dee29240e95d6ba012d7dc3072c07cd7f3526279
- [ ] Вход паролем в аккаунт без пароля — 401 как всегда; ни одно место проверки пароля не
      пропускает `null` в `encrypt.verify`.
  - evidence: gate pass · `gate fast` exit 0 · mac - · dee29240e95d6ba012d7dc3072c07cd7f3526279
- [ ] Без `GOOGLE_*` прежние тесты зелёные, маршруты Google — 404, `GET /auth/google` —
      `{ enabled: false }`.
  - evidence: gate pass · `gate fast` exit 0 · mac - · dee29240e95d6ba012d7dc3072c07cd7f3526279
- [ ] Поддельный провайдер запускается из тестов и отдельно.
  - evidence: gate pass · `gate fast` exit 0 · mac - · dee29240e95d6ba012d7dc3072c07cd7f3526279
- [ ] `CLAUDE.md` описывает вход через Google на backend.
  - evidence: commit pass · feat(google-sign-in): backend sign-in and sign-up through Google, nullable password, fake provider (google-sign-in/02) · - - · dee29240e95d6ba012d7dc3072c07cd7f3526279

## Проверка

- `docker compose up -d` (PostgreSQL), затем `pnpm --filter @driftless/backend test` — exit 0.
- `pnpm typecheck`, `pnpm lint`, `pnpm test` — exit 0.

## Вне тикета

- `POST /auth/google/link` и письмо `google-linked` (тикет 03).
- Маршруты `/account/google*`, `password/setup`, окончательный 409 `password-required`
  (тикет 04).
- Обработчики Next, кука потока, кнопки, `/auth/complete` (тикет 05).
- Ограничитель регистрации паролем (спека, «Вне эпика»).

## Результат

Сделано на backend, без интерфейса: миграция `0023` (`user_identities`, nullable
`users.password_hash`), конфиг `GOOGLE_*`, `GET /auth/google`, `POST /auth/google/authorization`,
`POST /auth/google`, хранилище ожидающих привязок в памяти, клиент OIDC на `openid-client` 6.9.0
и поддельный провайдер (`createFakeOidcProvider`, отдельный запуск `google:fake-provider`).

Где ADR-0026 победил тикет:

- `intent` убран из тела `POST /auth/google/authorization` (решение ADR: намерение живёт в cookie
  `google-oauth`, его ведёт Next).
- Проигравший гонку за новый адрес получает `already-linked`, потому что у победителя уже есть
  личность Google (решение 1, пункт 3); `link-required` остаётся для аккаунта без личности.
- 409 `password-required` сделан сразу во всех трёх маршрутах аккаунта (пароль, email, удаление), а не
  оставлен тикету 04: иначе `null` дошёл бы до `encrypt.verify`.

Что не проверено: вход через настоящий Google (шаг владельца); все тесты идут на поддельном
провайдере.

Ревью (PR #240, VERIFIED, без доработок). Отмечено, не блокирует:

- [low] тест не закрепляет порядок 422 → 429 → провайдер (закреплён только 413 → 422,
  `backend/src/packages/google-sign-in/google-sign-in.test.ts:608`); код следует ADR-0026 §8.
- [low] тест `password-required` (`google-sign-in.test.ts:771`) не проверяет, что `/account/email` и
  `/account/delete` отвечают 409, а не зависящим от тела 422, когда тело тоже неверно; код это делает
  (`account.service.ts:299`, `:387`).
