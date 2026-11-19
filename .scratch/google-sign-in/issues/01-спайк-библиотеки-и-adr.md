# 01 — Спайк библиотеки OIDC под Bun и ADR-0026: вход через Google (docs)

Type: task
Status: done 2026-11-19T16:27Z
PR: #238
Blocked by: —
Source: ../spec.md (решения 1–9; разделы «Поток входа», «Экран привязки», «Аккаунт без пароля», «/settings: Connected accounts», «Граница безопасности», «Связи с другими эпиками», «Риски», «Тикеты и порядок»); docs/product/critic/google-sign-in-2026-11-19.md

## Суть

Сначала запуском проверить библиотеку OIDC под Bun (спека, «Риски»: `jose` на WebCrypto,
`openid-client` 6 тянет `oauth4webapi`; так же ADR-0024 проверял `nodemailer`), затем записать
решения эпика в ADR, чтобы тикеты 02–07 не решали одни и те же развилки по-разному. Кода в
репозитории не остаётся: спайк — выброшенный код вне `src` (или в `/tmp`), в репозиторий идут
только ADR, числа спайка и правка спеки.

Номер ADR — 0026: в `docs/adr/` последний занятый 0025 (`0025-export-import.md`), 0026 свободен;
тикет подтверждает это при постановке в работу.

ADR неизменны: ADR-0024 не переписывается. ADR-0026 отвечает на его решение 16 и уточняет
решения 3 (виды писем) и 11 (удаление подтверждается паролем и email); в ADR-0024 допустима
только отметка-ссылка «Уточнено ADR-0026».

## Срез работ

1. Спайк. Каждый пункт — команда или скрипт с кодом выхода и числами, которые попадают в ADR:
   - каждый кандидат спеки (`openid-client`, `arctic`, `jose` + `fetch`) под Bun той версии, что
     требует `backend/package.json` (`engines.bun`), против маленького локального OIDC-сервера
     со своими ключами: discovery (`/.well-known/openid-configuration`), адрес авторизации с
     `code_challenge_method=S256`, `state`, `nonce`, `prompt=select_account`; обмен кода с
     `code_verifier` и секретом клиента; проверка ID-токена RS256 по JWKS (`iss`, `aud`, `azp`
     при нескольких аудиториях, `exp` с допуском 60 с, `nonce`);
   - кеш JWKS по `Cache-Control` и одно перечитывание на неизвестный `kid` (смена ключа на
     сервере); токен с `alg` не RS256 (в том числе `none` и HS256 с открытым ключом как
     секретом) отклоняется;
   - точные версии кандидатов и их зависимостей, лицензии.
2. ADR-0026 — пункты ниже.
3. Спека — раздел «Решения до реализации» в `.scratch/google-sign-in/spec.md`: что принято ADR,
   что заменено по итогам спайка.

## Где в коде

- Новый `docs/adr/0026-google-sign-in.md`. Образцы формы — `docs/adr/0024-account.md` (разделы
  «Контекст и границы», «Сверка с кодом», «Решения», «Отвергнуто целиком», «Влияние на прежние
  ADR», «Открытые вопросы») и `docs/adr/0025-export-import.md`.
- Сверить по коду (ADR ссылается только на существующее или помечает новое):
  - `backend/src/packages/users/user.model.ts:24` (`passwordHash … .notNull()`),
    `backend/src/packages/users/user.entity.ts:45` (`getPasswordHash(): string`);
  - `backend/src/packages/auth/auth.service.ts:149–157` (вход, `DUMMY_PASSWORD_HASH`),
    `backend/src/packages/auth/libs/constants/` (`SignInLimit`, `DUMMY_PASSWORD_HASH`);
  - `backend/src/packages/account/account.service.ts:164`, `:288`, `:372` (три `encrypt.verify`:
    смена пароля, смена email, удаление), `backend/src/packages/account/libs/constants/account-limit.constant.ts:8`
    (корзина `PASSWORD`, 5 в 15 минут);
  - `backend/src/packages/password-reset/password-reset.service.ts:221` (запрос сброса ищет
    аккаунт только по адресу), `:182` (подтверждение завершает все сеансы);
  - `backend/src/libs/packages/mailer/libs/constants/mail-kind.constant.ts:3–8` (четыре вида
    писем), `backend/src/packages/account/libs/helpers/mask-email.helper.ts:5` (`maskEmail`);
  - `backend/src/packages/collaboration/libs/packages/ticket-store/ticket-store.package.ts:23`
    (образец хранилища ожидающих привязок);
  - `shared/src/packages/auth/libs/enums/auth-api-path.enum.ts:1–9`,
    `shared/src/packages/account/libs/enums/account-api-path.enum.ts`,
    `shared/src/packages/account/libs/enums/account-error-code.enum.ts`;
  - `frontend/src/libs/packages/session/session.package.ts:108` (`startSession`),
    `frontend/src/_pages/(auth)/libs/components/sign-in-form/sign-in-form.tsx:85–99`
    (`writeLastUser`, `recordSessionMarker`), `frontend/src/libs/enums/app-route.enum.ts`
    (`APP_ROUTE_ACCESS`), `frontend/src/proxy.ts` (сопоставитель),
    `frontend/src/_pages/(auth)/libs/constants/sign-in-status.constant.ts:7–10` (`SignInStatus`).
- `CLAUDE.md` не меняется: кода ещё нет.

## Что должен решить ADR

1. Решения 1–9 спеки — принять как есть и записать с причинами; отвергнутые варианты назвать
   (автоматическая привязка по адресу, One Tap / Google Identity Services, конфиг во frontend,
   повторная аутентификация через Google).
2. Библиотека (решение 1) — по итогам спайка: точная версия, лицензия, что проверено под Bun.
3. Отказ от повторной аутентификации через Google (решение 4; замечание критика 1): ответ на
   решение 16 ADR-0024 и уточнение его решения 11 — подтверждение опасных действий остаётся
   паролем, аккаунт без пароля сначала задаёт его письмом.
4. Виды писем `password-setup`, `google-linked`, `google-unlinked` и их тексты (только адрес
   аккаунта, адрес Google маской как у `email-changed`, без имени) — уточнение решения 3
   ADR-0024.
5. Имена маршрутов в `AuthApiPath` и `AccountApiPath`, имена и место перечислений кодов
   (`link-required`, `email-unverified`, `google-rejected`, `identity-taken`, `already-linked`,
   `password-required`) и коды, которых спека не называет:
   - три отказа 409 `POST /auth/google/link` (адрес аккаунта с тех пор изменился; у аккаунта
     уже есть Google; `sub` уже привязан к другому аккаунту);
   - `DELETE /account/google` у аккаунта без личности Google;
   - `POST /account/password` (смена пароля) у аккаунта без пароля — спека говорит только, что
     раздел становится «Set a password»;
   - `POST /account/password/setup` у аккаунта с паролем;
   - что отвечает `password/setup`, когда пуста корзина по email (3 в час): запрос сброса в этом
     случае отвечает тем же 202 и ничего не шлёт.
6. `DELETE /account/google { password }`: в ADR-0024 есть правило «POST, а не DELETE с телом:
   некоторые прокси тело теряют» (`account-api-path.enum.ts:11–14`, `POST /account/delete`).
   Оставить `DELETE` с телом или заменить на `POST` — ADR решает и записывает причину.
7. Корзины: спека относит к корзине `PASSWORD` «маршруты `/account/google*`» — входит ли туда
   `GET /account/google` и `POST /account/google/pending`; `password/setup` тратит и `PASSWORD`,
   и корзину сброса по email — в каком порядке.
8. Порядок отказов каждого нового маршрута: спека даёт «413/422, 429, затем 401/403/404/409»,
   но 422 `email-unverified` и 401 `google-rejected` известны только после обмена кода, то есть
   после ограничителя.
9. Хранилище ожидающих привязок: ключ (хеш токена, как у `CollaborationTicketStore`), срок 10
   минут, одноразовость, что держит запись (`sub`, адрес Google, id найденного аккаунта; для
   `/settings` — id вызывающего), предел записей; тратит ли привязку неверный пароль (спека
   говорит «привязка тратится» только про отказы 409).
10. Конфиг: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ISSUER` (по умолчанию
    `https://accounts.google.com`, `http:` только вне `NODE_ENV=production`); что делает
    backend, когда задано только одно из двух значений. `GET /auth/google` отвечает
    `{ enabled: false }` без конфига, а не 404, как остальные маршруты Google.
11. Frontend:
    - откуда `/auth/complete` берёт `userId` и `email` для `writeLastUser` (в адресе есть только
      `next`);
    - входят ли `/auth/complete` и `/sign-in/link-google` в `APP_ROUTE_ACCESS` (спека: экран
      привязки — `SIGNED_OUT`);
    - как передаётся `intent` в `/api/auth/google/start` с `/settings`;
    - куда ведёт обработчик ответа с `intent: "link"` при отказе (`/settings?google=failed|cancelled`);
    - какой `status` на `/sign-in` получают 422 `email-unverified`, 401 `google-rejected` и
      отказы 409 экрана привязки (спека называет `google-failed`, `google-cancelled`,
      `google-unavailable`);
    - как адрес попадает в `/forgot-password` («с подставленным адресом»): сегодня форма
      начинает с пустого поля (`forgot-password-form.tsx:23`), а адрес в строке запроса попадёт
      в историю и журналы.
12. Поддельный OIDC-провайдер (решение 6): где лежит, как запускается отдельно от `bun test`
    (тикет 07 поднимает его для Playwright и для процесса backend на одном адресе
    `127.0.0.1`), какие отклонения умеет выдавать (чужая подпись, `aud`, `nonce`, истёкший
    срок, `email_verified: false`, `error=access_denied`, смена ключа).
13. Логи: только вид события и коды; ни кода, ни токенов, ни `sub`, ни адреса, ни имени
    (`toSafeLogEntry`).

## Тесты

Кода в репозитории нет. Проверка: каждая ссылка ADR на файл, интерфейс и маршрут существует
или помечена как новая; ADR не противоречит ADR-0010, 0014, 0023, 0024; числа спайка приложены
с командами и кодами выхода.

## Критерии приёмки

- [x] Спайк: выбранная библиотека под Bun прошла discovery, PKCE, обмен кода и проверку RS256
      по JWKS против локального провайдера — команды, коды выхода и версии записаны в ADR.
  - evidence: test-run pass · spike run.ts under Bun 1.4.4: 51 PASS, exit 0 (jose + fetch against a fake provider) · mac - · 5e951159717d63533bb9fbe432779b0817d958d8
  - evidence: test-run pass · spike run.ts (jose + fetch, 51 PASS) and rerun.ts (openid-client with enableNonRepudiationChecks, 34 PASS) under Bun 1.4.4, exit 0 · mac - · dbf0fd1432594ccf631929eeeea62c1cf89823b1
- [x] Спайк: неизвестный `kid` перечитывает JWKS один раз; токен с `alg` не RS256 отклонён.
  - evidence: test-run pass · spike run.ts and google-jwks-check.ts under Bun 1.4.4, exit 0 (versions, licences, timings in ADR-0026) · mac - · 5e951159717d63533bb9fbe432779b0817d958d8
  - evidence: test-run pass · rerun.ts and nostate.ts under Bun 1.4.4 exit 0: unknown kid rereads JWKS once, alg none and HS256 refused · mac - · dbf0fd1432594ccf631929eeeea62c1cf89823b1
- [x] ADR-0026 принят; каждое решение 1–9 спеки и каждый пункт выше принят или заменён, замена
      записана, отвергнутые варианты названы.
  - evidence: commit pass · docs/adr/0026-google-sign-in.md, commit 5e95115 · - - · 5e951159717d63533bb9fbe432779b0817d958d8
  - evidence: commit pass · docs(google-sign-in): choose openid-client with enableNonRepudiationChecks, align tickets with ADR-0026 (google-sign-in/01) · - - · dbf0fd1432594ccf631929eeeea62c1cf89823b1
- [x] ADR называет все маршруты, коды отказов (в том числе пункты 5–7) и порядок отказов
      каждого маршрута.
  - evidence: commit pass · docs/adr/0026-google-sign-in.md, commit 5e95115 · - - · 5e951159717d63533bb9fbe432779b0817d958d8
- [x] ADR записывает отказ от повторной аутентификации через Google как ответ на решение 16
      ADR-0024 и уточнение решений 3 и 11; в ADR-0024 — только отметка-ссылка.
  - evidence: commit pass · docs/adr/0026-google-sign-in.md, commit 5e95115 · - - · 5e951159717d63533bb9fbe432779b0817d958d8
- [x] `.scratch/google-sign-in/spec.md` («Решения до реализации») отражает принятое.
  - evidence: commit pass · docs/adr/0026-google-sign-in.md, commit 5e95115 · - - · 5e951159717d63533bb9fbe432779b0817d958d8
  - evidence: commit pass · docs(google-sign-in): choose openid-client with enableNonRepudiationChecks, align tickets with ADR-0026 (google-sign-in/01) · - - · dbf0fd1432594ccf631929eeeea62c1cf89823b1

## Проверка

- `pnpm lint` и `pnpm prettify` (Markdown через Prettier) — exit 0.
- Спайк: команды и коды выхода — в ADR.

## Вне тикета

- Любой код в `src`, зависимости в `package.json`, миграции, `CLAUDE.md` (тикеты 02–07).
- Создание OAuth-клиента в Google Cloud Console и проверка настоящим Google (владелец, спека,
  «Что нужно от владельца»).

## Результат

ADR: `docs/adr/0026-google-sign-in.md` (принят, 2026-11-19). Нумерация его решений 1–13 совпадает
с пунктами «Что должен решить ADR». В `.scratch/google-sign-in/spec.md` добавлен раздел «Решения до
реализации»: у каждого пункта записано, что принято и что заменено. В ADR-0024 в этом тикете ничего не
менялось (отметки-ссылки «Уточнено ADR-0026» ставит тикет 02).

Спайк (код вне репозитория, `/tmp/impl-01/` и повтор `/tmp/impl-01-r1/`, выброшены; Bun 1.4.4, macOS arm64):

- `bun run run.ts; echo "EXIT=$?"` — EXIT=0, 51 `PASS`, 0 `FAIL` (два запуска подряд), против
  поддельного OIDC-провайдера на `Bun.serve` с RS256, JWKS и PKCE.
- `bun run google-jwks-check.ts; echo "EXIT=$?"` — EXIT=0: `createLocalJWKSet` принял живой JWKS Google
  (два ключа RS256, `Cache-Control: public, max-age=21883, must-revalidate, no-transform`). Только
  публичные GET, токены не запрашивались.
- Первый запуск выбрал `jose` 6.2.17 и `fetch` по утверждению, что `openid-client` 6.9.0 не
  проверяет подпись (он принял испорченную подпись и токен неопубликованного ключа). Утверждение
  было неверно: проверка включается вызовом `enableNonRepudiationChecks(config)`, которого
  первый запуск не делал. Доработка, раунд 1: повтор под Bun 1.4.4 против того же поддельного
  провайдера (`/tmp/impl-01-r1/`, выброшен): `bun run rerun.ts; echo "EXIT=$?"` — EXIT=0, 34
  `PASS`, 0 `FAIL`; `bun run nostate.ts; echo "EXIT=$?"` — EXIT=0, 1 `PASS`. С вызовом
  `openid-client` отклоняет испорченную подпись, ключ вне JWKS, `aud`, `iss`, `exp`, `nonce`
  (токена и куки), `azp`, `alg: none` и HS256 с открытым ключом, принимает токен с `exp` на 30 с в
  прошлом при допуске 60 с. **Решение изменено: `openid-client` 6.9.0 с `enableNonRepudiationChecks`**
  (причины и принятая цена — ADR, решение 2); `arctic` 3.7.0 deprecated, держит адреса Google и
  подпись не проверяет; `jose` + `fetch` (51 `PASS`) остаётся запасным путём.
- Числа на петле (о задержке Google не говорят): весь поток медиана 0,70 мс (`jose` + `fetch`) и
  0,6 мс (`openid-client`) на 20 прогонах, проверка RS256 с кешированным ключом 0,02 мс (p95 0,04) на
  500 (`jose`), первый discovery 1–5 мс.
- Кеш JWKS у `openid-client` (повтор): срок фиксированный 300 с, `Cache-Control` не читается;
  неизвестный `kid` перечитывает JWKS один раз, если кеш старше 60 с (пять токенов с чужими `kid` —
  один запрос; смена ключа через 10 с после загрузки — отказ, через 61 с — успех); 20 параллельных
  проверок на холодном кеше — от 1 до 12 запросов; `alg` не RS256 (`none`, HS256 с открытым ключом как
  секретом) отклонён.

Заменено относительно спеки и тикетов (подтвердить, решено без владельца):

- Отвязка — `POST /account/google/disconnect { password }`, а не `DELETE /account/google` с телом
  (правило ADR-0024 «POST, а не DELETE с телом»; решение 6).
- `POST /auth/google/authorization` не принимает `intent`: он нужен только Next (решения 1 и 11).
- `password-required` отвечает и `POST /account/password` у аккаунта без пароля;
  `password-already-set` — `password/setup` у аккаунта с паролем; пустая корзина по email у
  `password/setup` — 429 с `Retry-After`, а не тихий 202 (решение 5).
- `POST /account/google/pending` тратит `PROFILE`, а не `PASSWORD`; `GET /account/google` без корзины
  (решение 7).
- Неверный пароль не тратит ожидающую привязку, любой 409 тратит (решение 9).
- Задано одно из двух `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` — backend не стартует; `GET /auth/google`
  отвечает `{ enabled }` всегда (решение 10).
- `GET /auth/me` несёт `user.hasPassword` (необязательное поле), чтобы настройки знали «аккаунт без
  пароля» и при выключенном Google (решение 2).
- Анонимный «Forgot password?» шлёт `password-setup` аккаунту без пароля (решение 4).

Оставлено открытым для следующих тикетов:

- Тексты спеки и тикетов 02, 04, 05 и 06 приведены к ADR в доработке (раунд 1): вместо
  `DELETE /account/google` — `POST /account/google/disconnect`, `intent` в теле `authorization`
  снят. Тикет 07 этих имён не содержал.
- Тикет 02: точная версия `openid-client` (6.9.0 или новее, прошедшая `minimumReleaseAge`) и `jose`
  в `devDependencies` для поддельного провайдера, вызов `enableNonRepudiationChecks` в `discover` и
  тесты `bad-signature` / `unknown-kid`, краснеющие без него, номер миграции из `db:generate`,
  отметки-ссылки в ADR-0024.
- Владелец, один раз после тикета 05: вход настоящим Google. Не проверено: `iss` без схемы у живого токена
  (`openid-client` его не примет), claim `hd`, ротация ключей и задержки Google.

Ревью (PR #238): раунд 1 — `REJECTED` (утверждение «`openid-client` не проверяет подпись» неверно;
тикеты расходились с ADR), раунд 2 — `VERIFIED`. Долги (не блокируют):

- debt: ADR-0026 (решение 2, `:212`) и история §2 ссылаются на `openid-client` `build/index.js:711`
  для вызова проверки подписи; вызов в `authorizationCodeGrant` стоит на `:984` (суть верна).
- debt: библиотека принимает callback с кодом без `state`, поэтому Next — единственная защита.
  Тикеты 05 и 07 проверяют отсутствующий, повторённый и не строковый `state` (дописано в тикет 05
  документами этого тикета).

Решено без владельца, подтвердить: библиотека — `openid-client` 6.9.0 с
`enableNonRepudiationChecks`, а не `jose` + `fetch` (ADR-0026, решение 2; `jose` + `fetch` записан
как запасной путь).
