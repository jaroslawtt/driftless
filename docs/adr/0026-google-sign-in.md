# Вход через Google: библиотека OIDC, маршруты и коды, ожидающие привязки, аккаунт без пароля

Дата: 2026-11-19. Статус: принято (спека и её решения 1–9 приняты владельцем 2026-11-19; остальное решено без владельца там, где спека молчала — подтвердить).

## Контекст и границы

Это решение тикета `google-sign-in/01`, а не реализованная функция. Оно фиксирует выбор эпика
(`.scratch/google-sign-in/spec.md`), чтобы тикеты 02–07 не решали одни и те же развилки
по-разному. Спека принята владельцем 2026-11-19 вместе с правками критика
(`docs/product/critic/google-sign-in-2026-11-19.md`, вердикт Split; все три замечания приняты:
повторной аутентификации через Google нет, привязка при входе выделена в тикет 03 до frontend,
маршруты настроек — в тикет 04). Здесь они не обсуждаются заново, а решаются по существу.

Сегодня в Driftless входят только по email и паролю. ADR-0024 отложил вход через Google в
отдельный эпик (решение владельца 2) и оставил открытым, чем подтверждать опасные действия у
аккаунта без пароля (решение 16). Этот ADR отвечает на решение 16, уточняет решение 3 (виды
писем) и решение 11 (удаление подтверждается паролем и email) и записывает всё остальное, что
нужно тикетам 02–07: библиотеку (по запуску, а не по описанию), имена маршрутов и кодов, порядок
отказов, ограничители, ожидающие привязки, конфиг, поведение frontend, поддельный провайдер и
правила журналов.

Решения владельца 2026-11-19 (не пересматриваются): эпик нужен; вход и регистрация через
Google, привязка и отвязка в настройках, аккаунт без пароля; правки критика приняты; запуск на
автопилоте. Решения, которых владелец не давал, помечены «решено без владельца».

Нумерация решений ниже совпадает с пунктами списка «Что должен решить ADR» тикета 01: пункт 1 —
решения 1–9 спеки, пункт 2 — библиотека, и так до пункта 13.

Вне эпика (как в спеке): другие провайдеры, подтверждение email, автоматическая привязка по
адресу, 2FA и passkeys, One Tap / Google Identity Services, чтение чего-либо из Google кроме
`sub`, `email`, `email_verified`, `name`, refresh-токены, ограничитель регистрации по паролю.

## Сверка с кодом

Проверено на ветке `google-sign-in/01` (от `main`, `c353b46`). Что есть и на что опираются
решения. Всё, чего здесь нет, ниже помечено «новое».

- `backend/src/packages/users/user.model.ts:24`: `passwordHash: text("password_hash").notNull()`.
  Внешних личностей не хранит ни одна таблица; последняя миграция —
  `backend/drizzle/0022_natural_energizer.sql`.
- `backend/src/packages/users/user.entity.ts:45`: `getPasswordHash(): string`.
- `backend/src/packages/auth/auth.service.ts:149–157`: вход проверяет `user?.getPasswordHash() ??
DUMMY_PASSWORD_HASH`, так что `null` из `getPasswordHash()` уже даёт ту же ветку, что неизвестный
  адрес. `backend/src/packages/auth/libs/constants/`: `SignInLimit` (20 в 15 минут на адрес клиента,
  10 в 15 минут на email, 3000 в час процесс как сигнал), `DUMMY_PASSWORD_HASH`.
- `backend/src/packages/account/account.service.ts:164`, `:288`, `:372`: три `encrypt.verify`
  (смена пароля, смена email, удаление). В каждом порядок один: корзина `passwordLimiter`, чтение
  пользователя, затем проверки состояния (`SameEmailError`, `EmailMismatchError`), затем пароль.
  `backend/src/packages/account/libs/constants/account-limit.constant.ts:8`: `PASSWORD` 5 в 15 минут,
  там же `PROFILE` 20 в 15 минут.
- `backend/src/packages/password-reset/password-reset.service.ts:221`: запрос сброса ищет аккаунт
  по адресу и пароль не проверяет; `:182`: подтверждение сброса удаляет все сеансы пользователя.
- `backend/src/libs/packages/mailer/libs/constants/mail-kind.constant.ts:3–8`: `MAIL_KINDS` из
  четырёх видов. `backend/src/packages/account/libs/helpers/mask-email.helper.ts:5`: `maskEmail`
  (`a***@example.com`).
- `backend/src/packages/collaboration/libs/packages/ticket-store/ticket-store.package.ts:23`:
  `CollaborationTicketStore`, образец хранилища с ключом-хешем, сроком и одноразовостью.
- `backend/src/libs/packages/token/token.package.ts`: `generate()` (32 байта, base64url, 43
  символа) и `hash()` (SHA-256). `backend/src/libs/packages/rate-limiter/rate-limiter.package.ts`:
  `RateLimiter.take`, `peek`, `retryAfterSeconds`. `backend/src/libs/helpers/`: `notifyDetached`,
  `toSafeLogEntry` (имя ошибки, SQLSTATE и имя ограничения, больше ничего).
- `backend/src/libs/packages/config/libs/validation-schemas/environment.validation-schema.ts:19`:
  один Zod-объект; пустая строка в `.env` читается как «не задано» (`z.preprocess`).
- `shared/src/packages/auth/libs/enums/auth-api-path.enum.ts:1–9`: `AuthApiPath` (`ME`, `SIGN_IN`,
  `SIGN_OUT`, `SIGN_UP`, два пути сброса). `shared/src/packages/auth/libs/enums/
password-reset-error-code.enum.ts`: образец перечисления кодов в пакете `auth`.
  `shared/src/packages/account/libs/enums/account-api-path.enum.ts:12`: «A POST, not a DELETE with a
  body: some proxies drop it» (`DELETION_SUMMARY`, `DELETE: "/delete"`).
  `shared/src/packages/account/libs/enums/account-error-code.enum.ts`: `AccountErrorCode`.
- `frontend/src/libs/packages/session/session.package.ts:108`: `startSession` («Callable only from a
  server action or a route handler»: обработчик маршрута может звать её как есть). Единственный
  писатель куки `session`. `frontend/src/packages/users/libs/actions/user-sign-in.action.ts:44`
  зовёт её.
- `frontend/src/_pages/(auth)/libs/components/sign-in-form/sign-in-form.tsx:85–99`: после действия
  входа форма пишет `writeLastUser` и `recordSessionMarker` (каждое не дольше
  `LAST_USER_WRITE_TIMEOUT`), затем `router.replace(getSafeNextPath(next) ?? AppRoute.ROOT)`.
- `frontend/src/libs/enums/app-route.enum.ts`: `APP_ROUTE_ACCESS` сопоставляет путь целиком
  (`matchesRoute` в `get-access-redirect.helper.ts` сравнивает число сегментов), поэтому запись
  `/sign-in` не покрывает `/sign-in/link-google`. Маршрут, которого в карте нет, открыт всем.
  `frontend/src/proxy.ts`: сопоставитель исключает статические файлы, `sw.js` и два семейства
  обработчиков (вложения и аватары); `/api/auth/*` проходит через прокси, но правил для него нет.
- `frontend/src/_pages/(auth)/libs/constants/sign-in-status.constant.ts:7–10`: `SignInStatus`
  (`password-changed`, `account-deleted`) и тексты этих статусов.
  `frontend/src/_pages/(auth)/libs/components/forgot-password-form/forgot-password-form.tsx:23`:
  форма начинает с `DEFAULT_VALUES = { email: "" }`.
- Новое (в коде нет): таблица `user_identities`, пакет `backend/src/packages/google-sign-in/`,
  `backend/src/libs/packages/oidc-client/`, `backend/src/libs/packages/fake-oidc-provider/`, всё
  перечисленное в решениях 5 и 11.

## Решения

### 1. Решения 1–9 спеки: приняты, с уточнениями

Спека записала девять решений до черновика. Все принимаются; что ADR уточняет или заменяет по
итогам спайка и разбора кода:

1. **Протокол** — принято: OIDC, code flow, PKCE S256, `state`, `nonce`, scopes `openid email
profile`, `prompt=select_account`, `redirect_uri` = `FRONTEND_ORIGIN` + `/api/auth/google/callback`.
   Браузер не говорит с backend; обработчики Next начинают поток и принимают ответ. Уточнено:
   - `state` сверяет Next с копией в куке `google-oauth` постоянным по времени сравнением; в backend
     `state` не уходит (`POST /auth/google` получает `{ code, codeVerifier, nonce }`);
   - `POST /auth/google/authorization` **не принимает `intent`** (заменено): намерение входа или
     привязки нужно только Next, а не провайдеру и не backend, оно живёт в куке и решает, какой
     из двух маршрутов backend позвать в `callback` (решение 11); тело — пустой `z.strictObject({})`;
   - сбой самого провайдера (сеть, таймаут, 5xx, неверный клиент) — 502 `google-unavailable`, а не
     401: человек ничего не нарушил (решение 5);
   - кука `session` ставится существующей `startSession`: новый вход в пакет сеанса не нужен.
2. **Хранение** — принято: таблица `user_identities`, поиск только по `sub`, `users.password_hash`
   nullable. Уточнено (миграцию делает тикет 02 через `db:generate`):
   - столбцы: `id uuid primary key`, `user_id uuid not null` (каскад), `provider text not null`
     (check `provider in ('google')`, не pg enum, как роли), `subject text not null` (check
     `char_length(subject) between 1 and 255`), `email text not null` (check `char_length(email) <=
320`; нормализованный адрес Google на момент привязки, только для показа и для маски в письмах),
     `created_at timestamptz not null default now()`; уникальные `(provider, subject)` и
     `(user_id, provider)`;
   - `UserEntity.getPasswordHash(): string | null`, новый `hasPassword(): boolean`, `toNewObject()` и
     создание пользователя принимают `passwordHash: string | null`;
   - `GET /auth/me` получает `user.hasPassword` (необязательное поле в схеме, отсутствие читается
     как `true`): настройкам нужно знать «аккаунт без пароля» и при выключенном Google, а
     `GET /account/google` тогда 404 (решение 10);
   - база не держит «пароль или личность» (check между таблицами не выразить): правило держит
     сервис (отвязка без пароля — 409 `password-required`, решение 5).
3. **Совпадение адреса** — принято целиком (захват аккаунта до регистрации). Уточнено: если у
   найденного по адресу аккаунта уже есть личность Google (другой `sub`), `POST /auth/google` отвечает
   409 `already-linked` без `linkToken`: ввод пароля бессмыслен, а аккаунт без пароля его и не
   принимает.
4. **Аккаунт без пароля** — принято; ответ на решение 16 ADR-0024 в решении 3 ниже.
5. **Смена email сохраняет личность** — принято (ключ `sub`; `user_identities.email` не
   обновляется: он показывает адрес Google на момент привязки).
6. **Конфиг** — принято и дополнено в решении 10.
7. **Ограничители и журналы** — принято, числа и порядок — в решениях 7, 8 и 13.
8. **Письма** — принято, тексты — в решении 4.
9. **Удаление аккаунта каскадом удаляет личности** — принято (`user_identities.user_id` каскад, как
   `sessions`); письмо `account-deleted` и порядок удаления прежние. Тест тикета 04 или 07: после
   удаления строк личности нет.

### 2. Библиотека: `openid-client` 6 с `enableNonRepudiationChecks`

Принято по запуску (тикет 01, спайк ниже, и его повтор в раунде 1 доработки): **`openid-client`
6.9.0 (MIT; зависит от `oauth4webapi` 3.8.8 и `jose` ^6.2.15) с обязательным вызовом
`enableNonRepudiationChecks(config)`**. Первая запись этого решения выбрала `jose` + `fetch` по
утверждению, что `openid-client` не проверяет подпись ID-токена. Утверждение неверно: библиотека
проверяет подпись по JWKS, но только если вызвать `enableNonRepudiationChecks` (по умолчанию он
выключен, и первый запуск спайка шёл без него). Повтор с ним прошёл те же отказы (раздел «Повтор»
ниже). Discovery, адрес авторизации, обмен кода, подпись по JWKS и заявления ID-токена делает
библиотека; свой пакет `backend/src/libs/packages/oidc-client/` остаётся тонкой обёрткой (новое:
`discover`, `buildAuthorizationUrl`, `exchangeCode`; около 50 строк, правила ниже). Версия
пинуется точно в `backend/package.json`: тикет 02 берёт 6.9.0 или более новую версию, прошедшую
`minimumReleaseAge` pnpm. `jose` 6.2.17 тоже нужен backend, но не для проверки: им подписывает
токены поддельный провайдер (решение 12), поэтому он идёт в `devDependencies` с точной версией
(6.2.18 вышла 2026-11-18, меньше суток до первого запуска, поэтому спайк шёл на 6.2.17).

**Что запускали.** Каждый из трёх кандидатов спеки прошёл один сценарий против поддельного OIDC-
провайдера (HTTP-сервер на `Bun.serve`, `127.0.0.1`, свои ключи RS256, JWKS, discovery, `/authorize`,
`/token` с проверкой PKCE S256, секрета клиента, одноразового кода и `redirect_uri`). Код спайка
лежит вне репозитория (`/tmp/impl-01/`) и выброшен после тикета; его замысел — решение 12.

```
bun add openid-client arctic jose && bun add jose@6.2.17     # EXIT=0
bun run run.ts; echo "EXIT=$?"                               # EXIT=0, 51 PASS, 0 FAIL (два запуска подряд)
bun run google-jwks-check.ts; echo "EXIT=$?"                 # EXIT=0 (только чтение публичного JWKS Google)
```

Это первый запуск. `openid-client` в нём шёл **без** `enableNonRepudiationChecks`; повтор с ним —
в разделе «Повтор».

Среда: Bun 1.4.4 (`engines.bun` backend — `>=1.4.0`), macOS arm64. Версии: `jose` 6.2.17 (222 KB
распакованный, 0 зависимостей), `openid-client` 6.9.0 (MIT; зависимости `jose` ^6.2.15 и
`oauth4webapi` 3.8.8, 326 KB), `arctic` 3.7.0 (MIT; `@oslojs/crypto` 1.0.1, `@oslojs/encoding` 1.1.0,
`@oslojs/jwt` 0.2.0 и их зависимости). Все лицензии MIT.

| Проверка                                                                       | `jose` + `fetch`                                   | `openid-client` 6                                                                                                              | `arctic` 3.7.0                                             |
| ------------------------------------------------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------- |
| Работает под Bun (discovery, адрес авторизации, обмен кода, PKCE S256, секрет) | да                                                 | да (для `http:` нужен `allowInsecureRequests`)                                                                                 | только общий `OAuth2Client`                                |
| Любой `GOOGLE_ISSUER` (поддельный провайдер)                                   | да                                                 | да                                                                                                                             | нет: класс `Google` держит адреса Google, опции issuer нет |
| Подпись ID-токена по JWKS                                                      | проверяет                                          | без `enableNonRepudiationChecks` принял испорченную подпись и токен чужого ключа (первый запуск); **с ним проверяет** (повтор) | **не проверяет**: `decodeIdToken` только декодирует        |
| `iss`, `aud`, `exp`, `nonce`, `azp` при нескольких `aud`                       | проверяет (`azp` и `nonce` — свой код, три строки) | проверяет                                                                                                                      | нет                                                        |
| `alg: none`, HS256 с открытым ключом как секретом                              | отклонены (`JOSEAlgNotAllowed`)                    | отклонены по заголовку `alg` (сверка со списком провайдера)                                                                    | не применимо                                               |
| Состояние на npm                                                               | поддерживается                                     | поддерживается                                                                                                                 | **deprecated** («Package no longer supported»)             |

Что проверено на `jose` + `fetch` в первом запуске (путь, который не выбран), каждый пункт — строка `PASS`:

- discovery: документ с `issuer`, равным запрошенному (OIDC Discovery 4.3), тремя адресами;
  адрес авторизации с `code_challenge_method=S256`, `state`, `nonce`, `prompt=select_account`,
  `scope=openid email profile`; обмен кода с `code_verifier` и секретом клиента; неверный
  `code_verifier` и повтор того же кода провайдер отклонил (400), `error=access_denied` дошёл
  до `redirect_uri`;
- проверка RS256 по JWKS: принят верный токен, токен с несколькими `aud` и верным `azp`, токен с
  `exp` на 30 с в прошлом (допуск 60 с); отклонены (каждый — отдельная ошибка): испорченная
  подпись, чужой `aud`, чужой `iss`, чужой `nonce` (и пустой `nonce`), `exp` на 120 с в
  прошлом, `alg: none`, HS256 с открытым ключом как секретом, `email_verified: false`, `aud` из
  двух значений без `azp` и с чужим `azp`, токен ключа, которого нет в JWKS;
- кеш JWKS по `Cache-Control`: десять проверок при `max-age=3600` — один запрос; за миллисекунду
  до конца срока перечитывания нет, сразу после — одно; без `Cache-Control` срок по умолчанию 5
  минут; **неизвестный `kid` перечитывает JWKS ровно один раз** (смена ключа на сервере: новый
  ключ добавлен, старый ещё опубликован, после перечитывания оба `kid` проверяются без новых
  запросов); пять токенов со случайными неизвестными `kid` дали одно перечитывание, а не пять
  (перерыв 30 с); двадцать параллельных проверок на холодном кеше — один запрос;
- числа (петля `127.0.0.1`, без сети, поэтому о задержке Google они ничего не говорят): весь
  поток (редирект `/authorize`, обмен кода, проверка) медиана 0,70 мс на 20 прогонах; проверка
  RS256 2048 бит с кешированным ключом медиана 0,02 мс (p95 0,04 мс) на 500; первый discovery 1–5
  мс.

Что показал первый запуск кроме «работает»:

1. **`openid-client` без `enableNonRepudiationChecks` не проверяет подпись:** он принимает токен с
   испорченной подписью и токен неопубликованного ключа (OIDC Core 3.1.3.7 разрешает пропуск,
   когда токен пришёл прямо с token endpoint по TLS). Первая запись решения сочла это свойством
   библиотеки и вывела, что поверх неё нужны `jose` и свой кеш JWKS. Вывод был неверен:
   `enableNonRepudiationChecks(config)` (`build/index.js:767–780` пакета; `authorizationCodeGrant`
   зовёт его на `:711`) запускает `validateApplicationLevelSignature` из `oauth4webapi`, и тот сам
   ходит за JWKS и кеширует его; есть и `setJwksCache` / `getJwksCache`. Повтор с вызовом — ниже.
2. **`arctic` отвергнут трижды:** deprecated на npm; `Google` с зашитыми `accounts.google.com` и
   `oauth2.googleapis.com` не умеет `GOOGLE_ISSUER`, то есть поддельный провайдер (решение 6 спеки)
   невозможен; `decodeIdToken` подписи не проверяет. Общий `OAuth2Client` обменивает код, но это
   то же, что `fetch`.
3. **Цена пути `jose` + `fetch` (не выбран):** `createRemoteJWKSet` из `jose` не читает
   `Cache-Control` (при `max-age=1` через 1,5 с перечитывания нет, срок фиксированный) и отказывает,
   если ключ сменился в пределах `cooldownDuration` (30 с по умолчанию) после предыдущей загрузки;
   значит, кеш JWKS пришлось бы писать самому поверх `createLocalJWKSet`.
4. Единственный `FAIL` первого запуска был ошибкой ожидания самого спайка (он считал, что
   `openid-client` примет HS256-токен; тот отклоняет его по заголовку `alg`); ожидание исправлено,
   запуск 51/51. Это замечание о спайке, не о библиотеке.

**Повтор: `openid-client` с `enableNonRepudiationChecks` (доработка, раунд 1).** Тот же поддельный
провайдер, Bun 1.4.4, macOS arm64; код — вне репозитория (`/tmp/impl-01-r1/`), выброшен после
тикета. Версии: `openid-client` 6.9.0, `oauth4webapi` 3.8.8, `jose` 6.2.17.

```
bun run rerun.ts; echo "EXIT=$?"      # EXIT=0, 34 PASS, 0 FAIL
bun run nostate.ts; echo "EXIT=$?"    # EXIT=0, 1 PASS
```

- **Без вызова** (контраст, как в первом запуске): токен с испорченной подписью и токен
  неопубликованного ключа приняты. **С вызовом** оба отклонены (`OAUTH_INVALID_RESPONSE` и
  `OAUTH_KEY_SELECTION_FAILED` в поле `code` ошибки `ClientError`).
- С вызовом приняты верный токен, токен с несколькими `aud` и верным `azp` и токен с `exp` на 30 с
  в прошлом при `clockTolerance` 60 с (`{ client_secret, [clockTolerance]: 60 }` в метаданных
  клиента; по умолчанию допуск 30 с). Отклонены, каждый отдельным запуском: испорченная подпись,
  ключ вне JWKS, `aud`, `iss`, `exp` (час и 120 с назад), `alg: none`, HS256 с открытым ключом как
  секретом, чужой `azp`, несколько `aud` без `azp`, `nonce` токена не тот, нет `nonce`, `nonce` из
  куки другой. Отклонены также: discovery-документ с чужим `issuer`, `http:` issuer без
  `allowInsecureRequests`, token endpoint, отвечающий 302 (запросы идут с `redirect: "manual"`,
  3xx — ошибка); все как `ClientError`.
- Библиотека **не** проверяет `email_verified` (`false` дошёл до вызывающего): это свой код при
  любом выборе, как и форма `sub` и `email`.
- `state` в backend не уходит (решение 1): адрес ответа, собранный из `redirect_uri` и одного
  `code`, без `state`, `authorizationCodeGrant` принимает без `expectedState` (`nostate.ts`).
- Кеш JWKS (`oauth4webapi`, `build/index.js:1036` и `:1091–1094`): десять проверок — один запрос;
  **`Cache-Control` не читается** (`max-age=1`: через 1,5 с перечитывания нет), срок фиксированный
  300 с (на 299 с — кеш, на 301 с — одно перечитывание; время подменялось в `Date.now`);
  неизвестный `kid` перечитывает JWKS, только если кеш старше 60 с (смена ключа через 10 с после
  загрузки — отказ, через 61 с — один запрос и успех, дальше запросов нет); пять токенов с чужими
  `kid` при кеше старше 60 с — один запрос; двадцать параллельных проверок на холодном кеше — от 1
  до 12 запросов JWKS в разных запусках (одиночного запроса нет).
- `config.timeout` по умолчанию 30 с, ставится на 5. Весь поток (редирект, обмен кода, проверка
  подписи) на петле — медиана 0,6 мс на 20 прогонах: о задержке Google это ничего не говорит.

**Решение заново.** Выбран `openid-client` с `enableNonRepudiationChecks`. Причины:

1. **Меньше собственного кода, от которого зависит безопасность входа.** Путь `jose` + `fetch`
   требует своего `JwksCache` (срок, предел перечитывания, одиночный запрос, параллельные вызовы:
   самая рискованная часть, ей нужны отдельные тесты на гонки) и своего `verifyIdToken` (`alg`,
   `iss`, `aud`, `azp`, `exp`, `nonce`). Всё это делает `oauth4webapi`, на котором стоит
   библиотека. Своими остаются около 50 строк: кеш discovery, настройка, `email_verified`, форма
   `sub` и `email`.
2. **Матрица отказов та же.** Каждый отказ решения 5, который давал путь `jose`, даёт и путь
   `openid-client` (повтор выше).
3. **Зависимости.** `jose` в дереве есть при обоих путях (поддельному провайдеру он нужен для
   подписи); новое — `openid-client` и `oauth4webapi` (около 330 KB, обе MIT, обе
   поддерживаются; `arctic` — нет).

**Принятая цена** (что путь `jose` + `fetch` делал бы лучше):

- **`enableNonRepudiationChecks` — выключатель, а не режим по умолчанию:** забытый вызов молча
  отключает проверку подписи, это и случилось в первом запуске. Защита: вызов стоит в одном месте
  (`discover`), а тесты тикета 02 пропускают `bad-signature` и `unknown-kid` через настоящий
  `exchangeCode` и требуют отказа; если убрать вызов, оба краснеют (без него токены приняты:
  контрастный блок повтора).
- Срок JWKS фиксирован 300 с и не следует за `Cache-Control` Google (`max-age` порядка шести
  часов): до 12 запросов в час на процесс вместо одного; при входах порядка десятков в сутки это
  безразлично.
- Неизвестный `kid` перечитывает JWKS не чаще раза в 60 с жизни кеша (на пути `jose` было бы 30 с):
  смена ключа Google в пределах минуты после загрузки даёт одному входу 401 `google-rejected`,
  повторный вход проходит; Google публикует новый ключ заранее и меняет ключи редко.
- На холодном кеше параллельные входы могут запросить JWKS по разу каждый: на старте процесса и
  после истечения 300 с.
- `iss` сверяется точно с `issuer` discovery-документа: форма `accounts.google.com` без схемы,
  которую документация Google называет допустимой, не принимается. Токены потока с кодом несут
  `https://accounts.google.com`; живым Google это проверяет владелец (открытые вопросы).
- `allowInsecureRequests` нужен для `http:` поддельного провайдера: включается только когда
  `GOOGLE_ISSUER` — `http:` (допустим вне production, решение 10), для `https:` никогда.

Путь `jose` + `fetch` (первый запуск, 51 PASS) остаётся запасным: если принятая цена окажется
неприемлемой (нужен `Cache-Control` или `iss` без схемы), переход к нему не требует нового спайка.

**Реальный Google, только публичные GET (токены не запрашивались).** Документ discovery
(`https://accounts.google.com/.well-known/openid-configuration`): `issuer` `https://accounts.google.com`,
`id_token_signing_alg_values_supported` — `RS256`, `code_challenge_methods_supported` — `plain`,
`S256`, `token_endpoint_auth_methods_supported` — `client_secret_post`, `client_secret_basic`,
`Cache-Control: public, max-age=3600`. JWKS (`https://www.googleapis.com/oauth2/v3/certs`): два
ключа `RS256`/`RSA`/`sig`, `Cache-Control: public, max-age=21883, must-revalidate, no-transform`
(второй запрос — 24518) и заголовок `Age`; `createLocalJWKSet` принял живой JWKS (первый запуск).
Выбор ключа в `oauth4webapi` по живому JWKS не пробовали: токенов не запрашивали. Вход настоящим
Google не пробовали: это шаг владельца (спека, «Что нужно от владельца»).

**Правила пакета `oidc-client`** (то, что тикет 02 реализует и покрывает тестами по матрице
выше):

- `discover`: `discovery(new URL(GOOGLE_ISSUER), clientId, { client_secret, [clockTolerance]: 60 },
undefined, { timeout: 5, execute: [...] })`, где `execute` держит `allowInsecureRequests` только
  при `http:`-issuer; библиотека сверяет `issuer` документа с настроенным точно (проверено).
  **Сразу после** `discovery` идёт `enableNonRepudiationChecks(config)`, в этом одном месте.
  `Configuration` кешируется в памяти на час (у Google `max-age=3600`; кеш JWKS живёт внутри
  неё); сбой не кешируется; один запрос на одновременные вызовы (свой код);
- каждый запрос к провайдеру: `timeout` 5 с (`config.timeout`), 3xx — ошибка (библиотека), никаких
  запросов по адресам вне discovery-документа;
- `buildAuthorizationUrl`: `redirect_uri`, `scope` `openid email profile`, `code_challenge` S256 от
  `randomPKCECodeVerifier()`, `state` от `randomState()`, `nonce` от `randomNonce()`,
  `prompt=select_account`;
- `exchangeCode`: `authorizationCodeGrant(config, <redirect_uri с одним code>, { pkceCodeVerifier,
expectedNonce, idTokenExpected: true })` (клиентская аутентификация библиотеки по умолчанию —
  `client_secret_post`); ответ без `id_token`, подпись, `iss`, `aud`, `exp`, `nonce`, `azp` при
  нескольких `aud` библиотека отклоняет сама, все её ошибки — `ClientError`;
- после обмена свой код: `sub` непустая строка до 255 символов, `email` строка, `email_verified`
  строго `true` (иначе отдельная ошибка для 422 `email-unverified`);
- журнал (решение 13): `reason` — `code` ошибки `ClientError` (`OAUTH_JWT_CLAIM_COMPARISON_FAILED`,
  `OAUTH_INVALID_RESPONSE`, …), не текст.

### 3. Отказ от повторной аутентификации через Google

Решение 4 спеки (замечание критика 1) принимается. Ответ на решение 16 ADR-0024 («Нужен ли после
появления входа через Google иной способ подтверждения») — **нет, подтверждение опасных действий
остаётся паролем; у аккаунта без пароля сначала задаётся пароль**. Причины:

- Google не поддерживает для такого клиента ни `prompt=login`, ни `max_age`; `auth_time` приходит
  только у проверенного приложения в production. Без них повторный поток при открытой сессии
  Google возвращает новый токен, ничего не спросив: свежий `iat` ничего не доказывает, и украденный
  токен сеанса Driftless по-прежнему мог бы удалить аккаунт. Повторная проверка через Google
  дала бы вид защиты и не дала бы защиты.
- Пароль, заданный письмом, доказывает владение ящиком (`POST /account/password/setup`, решение 5);
  потом опасные действия идут по тем же трём проверкам пароля, что и сегодня, без нового вида
  подтверждения. Ничего не добавляется в сеанс (нет отметок «подтверждено Google» в памяти).
- Цена принята: человек с аккаунтом только через Google, который хочет сменить email, удалить
  аккаунт или отвязать Google, сначала получает письмо и задаёт пароль (одно письмо).

**Уточнение решения 11 ADR-0024** («Подтверждение: пароль и ввод своего email»): у аккаунта без
пароля `POST /account/delete` отвечает 409 `password-required` до любой записи и до проверки
email; смена email и отвязка Google — так же. Остальное в решении 11 (порядок удаления,
каскады, сводка, действия после коммита) не меняется. Вернуться к повторной аутентификации
можно после проверки приложения в Google, когда станет доступен `auth_time` (условия
пересмотра).

### 4. Письма: три новых вида

Уточнение решения 3 ADR-0024: к четырём видам добавляются три — **`password-setup`**,
**`google-linked`**, **`google-unlinked`** (`MAIL_KINDS`, тикеты 03 и 04 добавляют каждый свой;
конфликт слияния ожидаем, второй его разрешает). Правила решения 3 те же: текст без HTML, на
английском, на адрес самого аккаунта, без имени и текста документов; в логи попадает только вид.
Адрес Google в письме — только маской `maskEmail` (`a***@gmail.com`): он может отличаться от адреса
аккаунта, и полный адрес не нужен ни для чего.

`password-setup` (ссылка и срок те же, что у сброса: `FRONTEND_ORIGIN` + `/reset-password#token=`,
один час, один раз; та же таблица `password_reset_tokens`; подтверждение — прежний
`POST /auth/password-reset/confirm`, который, как всегда, завершает все сеансы):

```
Subject: Set a password for your Driftless account

Someone asked to set a password for the Driftless account with this email address.
The account signs in with Google today. A password lets you also change the email
address or delete the account.

To choose a password, open this link within an hour. It works once:

<link>

When you set it, every device signed in to the account is signed out. Sign in again
with your password or with Google.

If you didn't ask for this, ignore this email: nothing changes.
```

`google-linked`:

```
Subject: Google was connected to your Driftless account

The Google account a***@gmail.com was connected to your Driftless account. You can now sign in
with Google as well as with your password.

If you didn't do this, open Driftless on a device that is still signed in, disconnect Google in
Settings and change your password. If you can't sign in, reset your password from the sign-in page.
```

`google-unlinked`:

```
Subject: Google was disconnected from your Driftless account

The Google account a***@gmail.com was disconnected from your Driftless account, and every other
device that was signed in to it was signed out. Signing in with Google no longer works for this
account; sign in with your password.

If you didn't do this, reset your password from the sign-in page now.
```

**Какой вид уходит при запросе сброса** (решено без владельца): `PasswordResetService.request`
(анонимный «Forgot password?», ответ 202 тот же) выбирает вид по состоянию аккаунта: без пароля —
`password-setup`, с паролем — `password-reset`. Тело ответа и корзины не меняются, поэтому
различия снаружи не видно; человек получает письмо с верным текстом («задайте», а не «сбросьте»).
Письма `google-linked` и `google-unlinked` идут через `notifyDetached` после коммита, как
`password-changed`.

### 5. Маршруты и коды отказов

Каждый маршрут Google, кроме `GET /auth/google`, отвечает 404, когда Google не настроен
(решение 10). Всё за `sessionPlugin`, кроме маршрутов `/auth/google*` (нет сеанса).

Новые пути (новое в `AuthApiPath`, `AccountApiPath`):

| Маршрут                                             | Путь в shared (новое)                                        | Тело                            | Успех                                                                                     |
| --------------------------------------------------- | ------------------------------------------------------------ | ------------------------------- | ----------------------------------------------------------------------------------------- |
| `GET /auth/google`                                  | `AuthApiPath.GOOGLE` = `/google`                             | —                               | 200 `{ enabled }`, всегда, без ограничителя                                               |
| `POST /auth/google/authorization`                   | `AuthApiPath.GOOGLE_AUTHORIZATION` = `/google/authorization` | `{}`                            | 200 `{ url, state, nonce, codeVerifier }`                                                 |
| `POST /auth/google`                                 | `AuthApiPath.GOOGLE`                                         | `{ code, codeVerifier, nonce }` | 200 вход известного `sub`; 201 новый аккаунт; тело как у входа (`AuthSessionResponseDto`) |
| `POST /auth/google/link`                            | `AuthApiPath.GOOGLE_LINK` = `/google/link`                   | `{ linkToken, password }`       | 200, тело как у входа                                                                     |
| `GET /account/google`                               | `AccountApiPath.GOOGLE` = `/google`                          | —                               | 200 `{ identity: { email, linkedAt } \| null, hasPassword }`                              |
| `POST /account/google/pending`                      | `AccountApiPath.GOOGLE_PENDING` = `/google/pending`          | `{ code, codeVerifier, nonce }` | 200 `{ linkToken, email }`                                                                |
| `POST /account/google`                              | `AccountApiPath.GOOGLE`                                      | `{ linkToken, password }`       | 200 `{ identity: { email, linkedAt } }`                                                   |
| `POST /account/google/disconnect` (вместо `DELETE`) | `AccountApiPath.GOOGLE_DISCONNECT` = `/google/disconnect`    | `{ password }`                  | 204                                                                                       |
| `POST /account/password/setup`                      | `AccountApiPath.PASSWORD_SETUP` = `/password/setup`          | `{}`                            | 202 `{ message }`                                                                         |

Тела — `z.strictObject`, до 4 KiB (413 до чтения), 422 `{ message }` на нарушение схемы. Границы
полей: `code` 1–2048 символов; `codeVerifier` 43–128 символов из `[A-Za-z0-9._~-]` (RFC 7636);
`nonce` 1–256; `linkToken` ровно 43 символа base64url (как у ссылок доступа: другая форма —
422 без обращения к памяти); `password` — по длине, как у входа и других проверок пароля.
Ответ `201` нового аккаунта и `200` известного одной формы, чтобы Next писал куку одним кодом.

Перечисления кодов — **в `shared/src/packages/auth/libs/enums/google-sign-in-error-code.enum.ts`**
(`GoogleSignInErrorCode`, рядом с `PasswordResetErrorCode`: коды, которыми отвечают и
`/auth/google*`, и `/account/google*`, лежат в одном перечислении, чтобы `identity-taken` и
`already-linked` не имели двух копий); коды состояния пароля — в существующем
`AccountErrorCode`. Каждый 409 и 404 с кодом отвечает `{ code, message }`; 401 `google-rejected` и
422 `email-unverified` — тоже; 404 «Google не настроен» — без кода.

`GoogleSignInErrorCode`:

| Код                  | Статус | Где                                                                                                                                    | Что значит                                                                                                                             |
| -------------------- | ------ | -------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `link-required`      | 409    | `POST /auth/google`                                                                                                                    | Адрес занят аккаунтом без Google: тело `{ code, message, linkToken, email }` (`email` — Google, он же адрес аккаунта)                  |
| `email-unverified`   | 422    | `POST /auth/google`, `POST /account/google/pending`                                                                                    | `email_verified` не `true`                                                                                                             |
| `google-rejected`    | 401    | те же                                                                                                                                  | Подпись, `iss`, `aud`, `azp`, `exp`, `nonce`, `alg`, обязательные поля не те или провайдер ответил 400 на обмен кода; без подробностей |
| `google-unavailable` | 502    | `POST /auth/google/authorization`, `POST /auth/google`, `POST /account/google/pending`                                                 | Провайдер недоступен: сеть, таймаут, 5xx, отказ клиента (наш неверный секрет), неразборчивый ответ                                     |
| `already-linked`     | 409    | `POST /auth/google` (найденный аккаунт уже с Google), `POST /auth/google/link`, `POST /account/google/pending`, `POST /account/google` | У аккаунта уже есть личность Google                                                                                                    |
| `identity-taken`     | 409    | `POST /auth/google/link`, `POST /account/google/pending`, `POST /account/google`                                                       | Этот `sub` уже привязан к другому аккаунту                                                                                             |
| `account-changed`    | 409    | `POST /auth/google/link`                                                                                                               | Аккаунта из ожидающей привязки нет, либо его адрес с тех пор изменился                                                                 |
| `link-expired`       | 404    | `POST /auth/google/link`, `POST /account/google`                                                                                       | Нет такой ожидающей привязки: неизвестный, истёкший, потраченный, другого вида или чужого вызывающего                                  |
| `not-linked`         | 409    | `POST /account/google/disconnect`                                                                                                      | У аккаунта нет личности Google                                                                                                         |

`AccountErrorCode` получает два кода:

- **`password-required`** (409) — **любой маршрут, которому для работы нужен пароль аккаунта, у
  аккаунта без пароля**: `POST /account/password` (смена пароля: у аккаунта без пароля нет
  «текущего»; интерфейс показывает «Set a password» и ведёт к `password/setup`), `/account/email`,
  `/account/delete`, `/account/google/disconnect` и, по защитной ветке, `POST /account/google`.
  Один код и одна проверка в `AccountService` (`requirePassword`): пустой хеш никогда не доходит до
  `encrypt.verify`. Решено без владельца: спека называла код только для email, удаления и отвязки;
  одно значение для всех мест проще, чем ещё один код для смены пароля.
- **`password-already-set`** (409) — `POST /account/password/setup` у аккаунта с паролем: письмо
  с текстом «задайте пароль» ему не нужно, а смена идёт по `POST /account/password` с текущим
  паролем; «забыл пароль» — анонимный сброс.

`password/setup` при пустой корзине по email (3 в час) отвечает **429 с `Retry-After`**, а не
тем же 202, что запрос сброса (решено без владельца). Тот 202 нужен, чтобы анонимный запрос не
выдавал существование аккаунта; здесь аккаунт — сам вызывающий, и молчаливый 202 без письма оставил
бы человека ждать письма, которого нет. Корзина общая с анонимными запросами по этому адресу:
чужой человек мог её исчерпать, и честный 429 в этом случае лучше обмана. Прежний токен при этом
не удаляется (как в запросе сброса), корзина процесса (1000 в час) отвечает так же.

Название `GET /account/google` в тикетах 04 и 06 сохраняется. `DELETE /account/google` из спеки и
тикетов 04 и 06 заменено на `POST /account/google/disconnect` (решение 6); `intent` в теле
`authorization` из спеки и тикетов 02, 05 и 06 снято (решение 1, пункт 1). Тексты исправлены в
доработке тикета 01 (раунд 1).

### 6. Отвязка: `POST`, а не `DELETE` с телом

Принято: **`POST /account/google/disconnect { password }`**. ADR-0024 записал правило «POST, а не
DELETE с телом: некоторые прокси тело теряют» (`account-api-path.enum.ts:12`, `POST
/account/delete`). Сохранить `DELETE /account/google` с телом значило бы завести в проекте второе
исключение из правила, у которого одна причина существования: красивое имя. RFC 9110 не определяет
смысла у тела `DELETE`, и тот же прокси, который теряет тело у удаления аккаунта, потеряет его и
здесь: правильный запрос получил бы 422 из-за пропавшего пароля. Цена: имя менее «REST-ное»;
принимается.

### 7. Ограничители

Все — `RateLimiter` (`backend/src/libs/packages/rate-limiter/`), в памяти одного процесса,
429 `{ message: "Too many attempts. Try again later." }` с `Retry-After` в секундах до следующего
токена. Числа — новые константы `GoogleSignInLimit` (тикет 02) и существующие
`SignInLimit`, `AccountLimit`, `PasswordResetLimit`:

| Маршрут                                   | Корзины и порядок                                                                                                                                                                   |
| ----------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /auth/google`, `GET /account/google` | нет (чтение)                                                                                                                                                                        |
| `POST /auth/google/authorization`         | `GoogleSignInLimit.AUTHORIZATION_PER_CLIENT_ADDRESS`: 60 в минуту на адрес клиента (429 по ней)                                                                                     |
| `POST /auth/google`                       | `SignInLimit.PER_CLIENT_ADDRESS` (20 в 15 минут) — **та же корзина, тот же экземпляр, что у входа паролем**; `PER_PROCESS` — только предупреждение                                  |
| `POST /auth/google/link`                  | `PER_CLIENT_ADDRESS`, затем **`SignInLimit.PER_EMAIL`** (10 в 15 минут по адресу аккаунта из ожидающей привязки, та же карта, что у входа паролем); `PER_PROCESS` — предупреждение  |
| `POST /account/google/pending`            | `AccountLimit.PROFILE` (20 в 15 минут на пользователя)                                                                                                                              |
| `POST /account/google`                    | `AccountLimit.PASSWORD` (5 в 15 минут на пользователя; неверный пароль считается, как в смене email)                                                                                |
| `POST /account/google/disconnect`         | `AccountLimit.PASSWORD`                                                                                                                                                             |
| `POST /account/password/setup`            | `AccountLimit.PASSWORD`, затем корзина сброса по email (`PasswordResetLimit`, 3 в час), затем корзина процесса запросов сброса (1000 в час, тратится только письмом, которое уйдёт) |

Причины отклонений от спеки (она относила «`/account/google*`» ко всем `PASSWORD`):

- **`GET /account/google`** без корзины: чтение без побочного действия, как `GET /account/sessions`.
- **`POST /account/google/pending`** в `PROFILE`, а не `PASSWORD`: маршрут не проверяет пароль и не
  стоит argon2id, а звонит Google; корзина `PASSWORD` расходуется неверными паролями, и человек,
  трижды ошибившийся в смене email, не должен терять возможность заново пройти Google. Эти же
  запросы не открывают ничего, чего не открыл бы сам поток Google.
- **`password/setup`** тратит корзину `PASSWORD` **первой**, а корзину по email **последней и
  только если состояние позволяет письмо** (аккаунт без пароля): корзина по email общая с
  анонимными запросами по этому адресу, поэтому запрос, который кончится 409
  `password-already-set` или будет отклонён по корзине пользователя, не должен тратить её токен
  (корзину `PASSWORD` он при этом тратит, как три существующих маршрута).
- **`link`** делит корзины с обычным входом сознательно: пароль аккаунта угадывается и там, и там,
  и бюджет попыток один; корзина по email требует адрес, который известен только по ожидающей
  привязке, поэтому она идёт после её чтения (решение 8).
- **Корзина процесса** у входа по-прежнему сигнал, а не отказ (ADR-0024, решение 7): один скрипт,
  меняющий адрес клиента, не запирает вход всем.

Адрес клиента — тот же заголовок `X-Driftless-Client-Address` и тот же `getClientAddress`
(ADR-0024, решение 6); подделываемость адреса — тот же принятый риск. Обработчики Next
(`start`, `callback`, действие привязки) пересылают оба заголовка через
`getForwardedClientHeaders`.

### 8. Порядок отказов

Общее правило ADR-0024 («413 и 422, затем ограничитель, затем состояние») расширяется: то, что
зависит от ответа Google, и то, что зависит от состояния аккаунта, идёт **после** ограничителя, и
**ограничитель тратит каждый запрос, прошедший схему**, включая те, что кончаются 401/409/502
(иначе перебор шёл бы мимо него). `404 Google не настроен` — первый ответ маршрута: он стоит до
`sessionPlugin`, так что выключенный маршрут без сеанса тоже 404, а не 401.

Порядок по маршрутам (каждый шаг — «если не прошёл, ответ»):

- **`POST /auth/google/authorization`**: 404 не настроено → 413 → 422 → 429 (корзина адреса) → 502
  `google-unavailable` (discovery) → 200.
- **`POST /auth/google`**: 404 → 413 → 422 → 429 (вход, адрес) → обмен кода и проверка токена:
  502 `google-unavailable` | 401 `google-rejected` → 422 `email-unverified` (известен только
  после проверки токена, потому стоит после ограничителя) → по базе: 200 известный `sub`; 409
  `already-linked` (адрес занят аккаунтом с другой личностью); 409 `link-required`; иначе 201 новый
  аккаунт (гонка за адрес по уникальному индексу — снова поиск и один из двух 409).
- **`POST /auth/google/link`**: 404 → 413 → 422 → 429 (адрес клиента) → 404 `link-expired`
  (ожидающая привязка вида «вход») → 429 (email аккаунта из записи) → 409 `account-changed`
  (аккаунта нет или его адрес не равен адресу записи; запись потрачена) → 401 неверный пароль (то же
  тело, что у входа; аккаунт без пароля идёт по ветке `DUMMY_PASSWORD_HASH` и тоже 401) → запись
  потрачена → в транзакции 409 `already-linked` → 409 `identity-taken` → 200. Две 429 разделены чтением записи
  неизбежно: адрес для второй корзины лежит в ней.
- **`GET /account/google`**: 404 → 401 → 200.
- **`POST /account/google/pending`**: 404 → 401 → 413 → 422 → 429 (`PROFILE`) → 409 `already-linked`
  (до обращения к Google: нечего обменивать) → 502 | 401 `google-rejected` → 422
  `email-unverified` → 409 `identity-taken` (известен сразу: нет смысла просить пароль для привязки,
  которая откажет) → запись вида «настройки» → 200.
- **`POST /account/google`**: 404 → 401 → 413 → 422 → 429 (`PASSWORD`) → 401 аккаунт исчез
  (`AccountGoneError`) → 409 `password-required` → 404 `link-expired` (запись вида «настройки» этого
  вызывающего) → 403 `wrong-password` → запись потрачена → в транзакции 409 `already-linked` → 409
  `identity-taken` → 200.
- **`POST /account/google/disconnect`**: 404 → 401 → 413 → 422 → 429 (`PASSWORD`) → 401 аккаунт
  исчез → 409 `password-required` → 409 `not-linked` → 403 `wrong-password` → транзакция (личность,
  остальные сеансы) → 204.
- **`POST /account/password/setup`**: 401 → 413 → 422 → 429 (`PASSWORD`) → 401 аккаунт исчез → 409
  `password-already-set` → 429 (корзина по email) → 429 (корзина процесса) → 202.
- **Существующие `POST /account/password`, `/email`, `/delete`**: после 429 и чтения пользователя
  первым состоянием проверяется 409 `password-required`, раньше `SameEmailError` и
  `EmailMismatchError` (они 422 и касаются тела, а это — состояния аккаунта, при котором запрос не
  имеет смысла) и раньше `encrypt.verify`. Корзина `PASSWORD` расходуется до него, как сегодня.

Состояния, известные до пароля (`password-required`, `not-linked`, `password-already-set`),
проверяются раньше его: их видит только владелец сеанса про свой же аккаунт, а argon2id на
запрос, который в любом случае откажет, не нужен (так уже стоит `EmailMismatchError` перед паролем
в удалении).

### 9. Хранилище ожидающих привязок

Новое: `PendingGoogleLinkStore` (`backend/src/packages/google-sign-in/libs/packages/
pending-link-store/`, по образцу `CollaborationTicketStore`), в памяти одного процесса, не в базе.

- **Ключ** — SHA-256 токена (`Token.generate()`, 43 символа; сам токен в памяти не лежит, дамп
  кучи не даёт рабочей привязки). Токен уходит один раз, в ответе 409 `link-required` и в ответе
  `pending`, и дальше живёт в куке `google-link` (решение 11).
- **Что держит запись**: `kind` (`"sign-in"` или `"settings"`), `sub`, адрес Google (нормализованный),
  `expiresAt`; для `sign-in` — id найденного аккаунта; для `settings` — id вызывающего. Вид записи
  не даёт применить токен не там: `link` принимает только `sign-in`, `POST /account/google` — только
  `settings` и только своего вызывающего; иначе одинаковый 404 `link-expired`.
- **Срок** 10 минут (`GoogleSignInRule.PENDING_LINK_LIFETIME_MS`), **одноразовость**: `take`
  удаляет запись атомарно (синхронно в памяти), `peek` читает без удаления. Просроченные
  удаляются при каждой выдаче (они в начале карты, как у билетов).
- **Предел**: одна запись на пару `(kind, sub)` (новая вытесняет прежнюю), всего
  `PENDING_LINK_MAX` = 1000, при переполнении уходят самые старые. Записи создаёт только прошедший
  проверку токен Google и не быстрее корзин входа, так что рост ограничен и без этого; предел —
  страховка.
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
- **Перезапуск** процесса теряет записи: человек повторяет вход через Google. Принимается (ADR-0010:
  состояние в памяти одного процесса; условие пересмотра — несколько процессов).
- Запись не пишется в журнал и не содержит ничего, кроме перечисленного.

### 10. Конфиг

Переменные `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ISSUER` читает **только backend**
(Zod, как остальные; `config.google`: `null` или `{ clientId, clientSecret, issuer,
redirectUri }`). Пустая строка — «не задано» (как у `PORT`): в `.env.example` значения пустые, и
`GOOGLE_CLIENT_ID=` не включает Google.

- Заданы оба значения — Google включён. Не задано ни одного — выключен: кнопок нет, все маршруты
  Google (кроме `GET /auth/google`) — 404, приложение работает как сегодня.
- **Задано только одно из двух — backend не стартует** (ошибка проверки среды, как любая неверная
  переменная). Решено без владельца: молчаливое выключение скрыло бы опечатку в имени
  переменной, и человек искал бы, почему нет кнопки; громкий отказ при запуске дешевле. `GOOGLE_ISSUER`
  без пары не ошибка: он ничего не включает.
- `GOOGLE_ISSUER`: по умолчанию `https://accounts.google.com`; URL без хвостового `/`, без
  запроса и фрагмента; схема `https:`, а `http:` — только вне `NODE_ENV=production` (тесты и e2e
  ходят на `http://127.0.0.1:<порт>`). Списка допустимых `iss` нет: библиотека сверяет
  `iss` токена с `issuer` discovery-документа (решение 2).
- `redirectUri` = `FRONTEND_ORIGIN` + `/api/auth/google/callback` (путь — константа shared: его
  используют backend для адреса и обмена и frontend для маршрута). Секрет и client id никогда не
  попадают в журнал, ответы и frontend.
- **`GET /auth/google` → `{ enabled }`** отвечает всегда (200, `enabled: false` без конфига), потому
  что frontend решает по нему, рисовать ли кнопки; 404, как у остальных маршрутов, оставил бы его
  неотличимым от упавшего backend. Ошибка запроса на frontend — кнопок нет.

### 11. Frontend

Новый пакет `frontend/src/packages/google-sign-in/` (обработчики, кука потока, действия);
`libs/packages/session/` по-прежнему единственный писатель куки `session`.

**Куки.** `google-oauth` (спека, шаг 2): `{ state, nonce, codeVerifier, next, intent }`, httpOnly,
SameSite=Lax (callback — навигация верхнего уровня с другого сайта, куку Lax на ней браузер
присылает, Strict — нет), `Path=/api/auth/google`, 10 минут, `Secure` вне разработки;
`callback` удаляет её в любом исходе. `google-link`: `{ linkToken, email }` (JSON, проверяется Zod
при чтении; битая — как отсутствующая), httpOnly, Lax, `Path=/`, 10 минут, `Secure` вне
разработки; его удаляют «Cancel», успех, любой 409 и 404 привязки.

**`intent` попадает в `start` строкой запроса**: `/api/auth/google/start?intent=link&next=/settings`;
кроме значения `link` любое — обычный вход (`intent` в куке окончателен: `callback` читает его
из куки, не из запроса). `start` с `intent=link` без куки `session` ведёт на
`/sign-in?next=/settings`, как прокси. `start` и `callback` — `GET`, правило `Sec-Fetch-Site`
к ним не применяется (`callback` по природе приходит с другого сайта; от подделки отклика
защищает `state`, а `start` ничего не меняет, кроме куки `google-oauth`).

**`/auth/complete` получает `userId` и `email` на сервере.** Это серверный компонент
(страница `/auth/complete`): берёт пользователя через `getCurrentUser()` (`GET /auth/me`
с кукой, которую только что поставил `callback`) и отдаёт клиентскому компоненту `{ userId, email,
next }` пропсами; сам клиентский компонент делает то же, что форма входа: `writeLastUser`, затем
`recordSessionMarker(userId)` (оба в границах `LAST_USER_WRITE_TIMEOUT`), затем
`router.replace(getSafeNextPath(next) ?? AppRoute.ROOT)`. Ни id, ни адрес в строке запроса не
передаются (в адресе только `next`, проверенный `getSafeNextPath`). Нет сеанса или 401 — редирект
на `/sign-in`.

**Карта доступа** (`APP_ROUTE_ACCESS`, новые значения `AppRoute`): `AUTH_COMPLETE` =
`/auth/complete` — `SIGNED_IN` (кука уже поставлена `callback`; без неё прокси отправит на вход
с `next`, и после входа страница просто сделает своё); `SIGN_IN_LINK_GOOGLE` =
`/sign-in/link-google` — `SIGNED_OUT` (запись `/sign-in` её не покрывает). `/api/auth/google/*` в карту
не входят (правки сопоставителя не нужны, обработчики проверяют куки сами).

**Статусы `/sign-in?status=`** (`SignInStatus`, тексты в `SIGN_IN_STATUS_MESSAGES`, тикет 05
пишет сами тексты; ни один не называет причину подробнее нужного):

| Статус                    | Когда                                                                                                                               |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| `google-failed`           | нет куки потока, `state` не совпал, `error` от Google кроме `access_denied`, 401 `google-rejected`, любой неожиданный ответ backend |
| `google-cancelled`        | `error=access_denied`                                                                                                               |
| `google-unavailable`      | Google не настроен (`start`), 502 `google-unavailable`                                                                              |
| `google-email-unverified` | 422 `email-unverified`                                                                                                              |
| `google-already-linked`   | 409 `already-linked` от `POST /auth/google` или экрана привязки                                                                     |
| `google-identity-taken`   | 409 `identity-taken` экрана привязки                                                                                                |
| `google-link-expired`     | 404 `link-expired` и 409 `account-changed` экрана привязки (начать заново)                                                          |

Ошибки экрана привязки до траты записи (неверный пароль, 429, 422) остаются на самом экране
(`role="alert"`, текст и поле сохранены); 404 и 409 потратили запись, поэтому экран очищает
`google-link` и уводит на `/sign-in?status=…`. Возврат из потока привязки в настройках — на
`/settings?google=…` (тикет 06 рисует): `confirm` (получен `linkToken`), `failed`, `cancelled`,
`unavailable`, `email-unverified`, `already-linked`, `identity-taken`; 401 вызова `pending`
(сеанс кончился) — на `/session-expired?next=/settings`.

**Адрес в `/forgot-password` без адреса в URL.** Ссылка «Forgot password?» экрана привязки —
`/forgot-password?source=google-link` (флаг, не адрес). Страница `/forgot-password` — серверный
компонент: при `source=google-link` читает куку `google-link` на сервере и передаёт форме
`defaultEmail` (поле остаётся редактируемым); без флага или с битой кукой поле пустое, как сегодня
(`DEFAULT_VALUES`). Адрес не попадает ни в историю браузера, ни в `Referer`, ни в журналы
серверов; он есть в HTML этой же страницы как значение поля, как любое введённое человеком.
Решено без владельца; отвергнуты адрес в запросе и `sessionStorage` (форма — серверная, а
`sessionStorage` не виден серверному рендеру, и первый кадр прыгал бы).

**Куда ведут ответы `callback`** (`intent=sign-in`): 200/201 → `/auth/complete?next=`; 409
`link-required` → кука `google-link` и `/sign-in/link-google?next=`; остальные исходы — статусы
таблицы выше. Адрес Next → backend: заголовки `X-Driftless-Client-Address` и
`X-Driftless-User-Agent` пересылаются.

### 12. Поддельный OIDC-провайдер

Новое: пакет `backend/src/libs/packages/fake-oidc-provider/` (рядом с `mailer`, у которого есть
`InMemoryMailer` для тестов) и скрипт `backend/src/scripts/fake-oidc-provider.ts` для отдельного
запуска (`pnpm --filter @driftless/backend google:fake-provider`, порт `FAKE_OIDC_PORT`, по
умолчанию 3102 рядом с 3100/3101 e2e). Это не часть `bun test`: тикет 07 поднимает скрипт для
Playwright и для процесса backend, а `bun test` может создать провайдер в процессе тем же
пакетом (`createFakeOidcProvider()`, порт 0). Слушает только `127.0.0.1`: тот самый адрес, на
который браузер Playwright уходит перенаправлением и с которого backend меняет код
(`GOOGLE_ISSUER=http://127.0.0.1:<порт>`, `http:` допустим вне production, решение 10). Подпись
ID-токенов — `jose` (`devDependencies` backend, решение 2). Его замысел проверен спайком (решение 2).

Устройство спайка, которое повторяет тикет 02: `/.well-known/openid-configuration`
(`issuer`, три адреса, `RS256`, `S256`), `/authorize` (проверяет `client_id`, `response_type=code`,
`code_challenge_method=S256`, `state`, `scope` с `openid`, запоминает `code_challenge`, `nonce`,
`redirect_uri` и сразу отвечает 302 на `redirect_uri?code=…&state=…`, без экрана: пользователь
настроен заранее), `/token` (секрет клиента в теле или Basic, одноразовый код, тот же
`redirect_uri`, проверка `code_verifier` по `S256`), `/jwks` (с настраиваемым `Cache-Control`).
Управление — методами объекта в процессе и HTTP-маршрутами `/__control/*` в скрипте (только
петля, тот же код): назначить пользователя следующего входа `{ sub, email, email_verified, name }`,
назначить **отклонение**, назначить `error` для `/authorize`, сменить ключ, прочитать
журнал запросов (параметры последнего `/authorize`, счётчики discovery, JWKS, `/token`).

Отклонения, которые умеет выдавать (каждое покрывает отказ из решения 5): `bad-signature`
(подпись испорчена), `wrong-aud`, `wrong-iss`, `wrong-nonce`, `no-nonce`, `expired` (и с допуском
и сверх него), `alg-none`, `alg-hs256` (HS256 с открытым ключом как секретом), `unknown-kid`
(подписан неопубликованным ключом), `email-unverified` (`email_verified: false`), `azp-wrong` и
`aud-two-no-azp`, `token-unavailable` (`/token` отвечает 503: путь 502 `google-unavailable`) и
`error=access_denied` на `/authorize`. Смена ключа: добавляет новый ключ, подписывает им,
оставляет старый опубликованным (как Google), затем отдельным вызовом убирает старый. Отличия от
настоящего Google, которых провайдер не воспроизводит: экран выбора аккаунта и согласия, claim
`hd`, заголовок `Age` у JWKS, `iss` без схемы; их проверяет владелец один раз настоящим Google
после тикета 05.

### 13. Журналы

Журнал эпика хранит **только вид события и наши коды**: ни кода авторизации, ни токенов, ни
`codeVerifier`, ни `nonce`, ни `state`, ни `sub`, ни адреса (Google или аккаунта), ни имени.
Запись — `{ event, status?, reason? }` и `toSafeLogEntry(error)`: `event` — фиксированная строка
из списка (`discovery-failed`, `jwks-failed`, `token-exchange-failed`, `id-token-rejected`,
`provider-unavailable`, `link-store-full`, …), `status` — HTTP-статус ответа провайдера, `reason` —
поле `code` ошибки `ClientError` библиотеки (`OAUTH_JWT_CLAIM_COMPARISON_FAILED`,
`OAUTH_JWT_TIMESTAMP_CHECK_FAILED`, `OAUTH_KEY_SELECTION_FAILED`, `OAUTH_INVALID_RESPONSE`) и имя
заявления (`aud`, `nonce`), но не его значение. Текст сообщения ошибки провайдера и библиотеки не
пишется. Frontend пишет только вид события и никогда не
пишет `searchParams` (в запросе `callback` лежит одноразовый код). Принимается остаточное: dev-сервер
Next может напечатать адрес `callback` с запросом; код одноразовый и без `codeVerifier` (он
в httpOnly-куке, а не в адресе) бесполезен. Письма — только вид (ADR-0024). Тест тикета 07 ищет в
журналах процесса backend и в выводе frontend код, токены, `sub`, адреса и имя, как у писем и вложений.

## Отвергнуто целиком

- **`arctic`** — см. решение 2 (deprecated, без `GOOGLE_ISSUER`, не проверяет подпись).
- **`jose` + `fetch` со своим пакетом** — см. решение 2: проверен и работает (51 PASS), но требует
  своего кеша JWKS и своей проверки заявлений; остаётся запасным путём.
- **Автоматическая привязка по совпадению адреса**, в том числе для адресов Google Workspace: адреса
  в Driftless не подтверждаются, так что это тот самый захват аккаунта до регистрации (спека,
  решение 3).
- **One Tap / Google Identity Services**: нужен скрипт Google на странице и прямой ответ браузера;
  браузер не говорит с backend, а секрет и проверка токена должны оставаться на сервере.
- **Конфиг во frontend** (`NEXT_PUBLIC_GOOGLE_CLIENT_ID`, второй `.env`): рассинхрон двух файлов;
  frontend узнаёт о включённости из `GET /auth/google`.
- **Повторная аутентификация через Google** — решение 3.
- **Ожидающие привязки в базе или подписанным токеном без состояния** (HMAC, JWT): подписанный токен
  нельзя потратить (одноразовости нет без хранилища), а таблица ради записи на 10 минут — лишняя
  миграция и уборщик. Память одного процесса — как у билетов и ограничителей.
- **`DELETE /account/google` с телом** — решение 6.
- **Хранить `state`, `nonce` и `codeVerifier` на backend**: backend не помнил бы, кто начал поток; кука
  httpOnly привязывает их к тому браузеру, что начал.
- **Хранить токены Google** (access, refresh, ID): ничего, кроме `sub`, адреса и имени на момент входа,
  не читается (спека, «Вне эпика»).
- **Помечать адрес Google «подтверждённым»** в Driftless: столбца нет и не появится (ADR-0024,
  решение владельца 3).

## Влияние на прежние ADR

Прежние ADR не переписываются; в ADR-0024 допустима только отметка-ссылка «Уточнено ADR-0026» у
решений 3, 11 и 16 (её ставит тикет 02, не этот).

- **ADR-0024 (аккаунт):** решение 16 закрыто решением 3 этого ADR; решение 3 (виды писем)
  уточнено решением 4 (три новых вида); решение 11 (удаление) уточнено решением 3 (у аккаунта
  без пароля — 409 `password-required` до email и пароля). Решение 7 (ограничители) не меняется:
  новые корзины в решении 7 этого ADR, существующие `SignInLimit` и `AccountLimit` разделяются, а
  не копируются. Решения 5 и 15 (маршруты, порядок отказов) продолжены, не заменены.
- **ADR-0010 (коллаборация):** отвязка завершает остальные сеансы через `announceRevoked`
  (4401), больше ничего; коды закрытия не меняются.
- **ADR-0014 (локальные копии) и ADR-0023 (без сети):** вход через Google проходит через
  `/auth/complete`, чтобы `meta.lastUser` и копия маркера сеанса писались как после формы входа;
  решение 7 ADR-0014 (Sign out стирает копии) не меняется.
- **ADR-0008, 0020, 0021:** не затронуты; аккаунт без пароля во всём остальном обычный аккаунт.

## Последствия

- Backend получает пакет `google-sign-in` (сервис, репозиторий личностей, хранилище ожидающих
  привязок, маршруты `/auth/google*`; маршруты `/account/google*` живут в контроллере `account`),
  `libs/packages/oidc-client/` и `libs/packages/fake-oidc-provider/`, таблицу `user_identities`,
  nullable `password_hash`, зависимость `openid-client` (точная версия; `jose` — в `devDependencies`), переменные `GOOGLE_*`, три вида писем,
  `user.hasPassword` в `GET /auth/me`.
- Миграция одна, в тикете 02 (номер даёт `db:generate`; на момент ADR следующий после `0022`).
- Тикеты: 02 (личности, конфиг, `oidc-client`, поддельный провайдер, `GET /auth/google`,
  `authorization`, `POST /auth/google`, хранилище, `link-required`, вход без пароля — 401), 03
  (`link`, `google-linked`), 04 (маршруты настроек, `google-unlinked`, `password-setup`,
  `password-required` в email, удалении, смене пароля и отвязке, `password-already-set`), 05 и 06
  frontend, 07 проверка. Порядок и зависимости прежние (спека, «Тикеты и порядок»).
- **Тексты спеки и тикетов 02–07 приведены к ADR** (доработка тикета 01, раунд 1):
  `DELETE /account/google` → `POST /account/google/disconnect`, `intent` в теле `authorization`
  снят (он остался в куке `google-oauth`). При новом расхождении верен ADR.
- **Выкладка без порядка:** `user.hasPassword` необязателен, отсутствие читается как `true`;
  кнопок нет, пока `GET /auth/google` не ответил `enabled: true`; backend и frontend можно
  выкладывать в любом порядке.
- `CLAUDE.md` описывает вход через Google в тех же изменениях, что его строят (тикеты 02–07); этот
  тикет его не меняет.
- Тесты каждого отказа решения 8 проверяют статус, код и то, что ничего не записано и письмо
  не ушло; «неизвестный адрес не отличим» проверяет тело и статус, не время (как у ADR-0024).

## Открытые вопросы

- Вход настоящим Google не проверен: владелец создаёт OAuth-клиент, вписывает `GOOGLE_*` и входит
  один раз после тикета 05 (спека). Не проверено: `Age`/`iss` без схемы у живого токена, claim `hd`,
  поведение при ротации ключей, задержки Google.
- Число `GoogleSignInLimit.AUTHORIZATION_PER_CLIENT_ADDRESS` (60 в минуту) спека назвала, измерения
  нет: шаг без записи, ограничитель защищает discovery, а не базу.
- Раздел «Google» в настройках при выключенном Google не рисуется; аккаунт, у которого личность
  есть, а конфиг убрали, не может её отвязать до включения. Принимается: конфиг убирает
  администратор.
- Нужен ли `iss` в ответе `callback` (RFC 9207; Google его присылает и объявляет
  `authorization_response_iss_parameter_supported`): провайдер один, подмены не бывает, не
  проверяется.

## Условия пересмотра

- Google проверил приложение и стал выдавать `auth_time` (повторная проверка через Google вместо
  «сначала пароль», решение 3).
- Появился второй провайдер: `provider` check становится списком, а `GoogleSignInErrorCode` и пути
  — общими (`provider` в таблице уже общий).
- Появилось несколько процессов backend: ожидающие привязки и ограничители переносятся в общее
  хранилище (как у остальных ограничителей проекта, ADR-0024).
- Перед Next появился доверенный прокси: адрес клиента читается оттуда (ADR-0024, решение 7).
- Появилось подтверждение email: решения 2 и 3 пересматриваются вместе с ADR-0024.
