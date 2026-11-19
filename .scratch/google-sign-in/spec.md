# google-sign-in — вход через Google, привязка и отвязка Google, аккаунт без пароля

## Зачем

Сегодня в Driftless входят только по email и паролю. ADR-0024 (решение владельца 2) отложил вход через Google в отдельный эпик, а его решение 16 оставило открытым вопрос: чем подтверждать опасные действия у аккаунта, у которого пароля нет. Что в коде мешает:

- Пароль обязателен: `passwordHash: text("password_hash").notNull()` (`backend/src/packages/users/user.model.ts:24`), `UserEntity.getPasswordHash(): string` (`backend/src/packages/users/user.entity.ts:45`). Внешних личностей (provider + subject) не хранит ни одна таблица; последняя миграция — `backend/drizzle/0022_natural_energizer.sql`.
- Маршруты входа — только пароль: `AuthApiPath` = `ME`, `SIGN_IN`, `SIGN_OUT`, `SIGN_UP`, два маршрута сброса (`shared/src/packages/auth/libs/enums/auth-api-path.enum.ts:1–9`).
- Пароль проверяют четыре места: вход (`backend/src/packages/auth/auth.service.ts:149–157`, с `DUMMY_PASSWORD_HASH` для неизвестного адреса), смена пароля, смена email и удаление аккаунта (`backend/src/packages/account/account.service.ts:164`, `:288`, `:372`). Аккаунту без пароля каждое из них нужно заменить.
- Сброс пароля ищет аккаунт только по адресу и пароль не проверяет (`backend/src/packages/password-reset/password-reset.service.ts:221`); подтверждение сброса завершает все сеансы (`:182`). Значит, «Forgot password?» уже умеет задать пароль любому аккаунту, у которого есть почтовый ящик.
- Писем ровно четыре вида (`backend/src/libs/packages/mailer/libs/constants/mail-kind.constant.ts:3–8`); о привязке Google писать нечем.
- Конфиг backend — один Zod-объект (`backend/src/libs/packages/config/libs/validation-schemas/environment.validation-schema.ts:19`); `GOOGLE_*` в нём нет. Frontend ходит в backend только с сервера (`API_BASE_URL`, `frontend/src/libs/packages/api/api.package.ts:74`).
- Куку `session` ставит только `startSession` (`frontend/src/libs/packages/session/session.package.ts:108`), её зовут действия входа и регистрации (`frontend/src/packages/users/libs/actions/user-sign-in.action.ts:44`).
- После входа форма сама, в браузере, пишет `meta.lastUser` поверх прежнего пользователя и копию маркера сеанса (`frontend/src/_pages/(auth)/libs/components/sign-in-form/sign-in-form.tsx:85–99`). `refreshLastUser` в `UserMenu` пишет только пустую запись или того же пользователя (`frontend/src/libs/packages/local-copies/libs/packages/local-copy-store/local-copy-store.package.ts:885`). Вход через перенаправление, минуя форму, оставил бы в `lastUser` прежнего человека.
- Прокси пропускает маршруты, которых нет в `APP_ROUTE_ACCESS` (`frontend/src/libs/enums/app-route.enum.ts:45–58`, `frontend/src/proxy.ts:35–37`), так что `/api/auth/google/*` правки сопоставителя не требуют.

Эпик даёт: вход и регистрацию через Google на `/sign-in` и `/sign-up`; привязку Google к существующему аккаунту паролем; привязку и отвязку на `/settings`; аккаунт только с Google, который задаёт пароль письмом перед опасными действиями.

Статус: принят владельцем 2026-11-19 (правки критика приняты; запуск на автопилоте)

Critic: docs/product/critic/google-sign-in-2026-11-19.md (Split; все три замечания приняты 2026-11-19)

## Решения (приняты до черновика, не пересматриваются)

1. **Протокол.** OpenID Connect, authorization code flow с PKCE, `state` и `nonce`, scopes `openid email profile`. Браузер не говорит с backend (правило проекта): обработчики маршрутов Next начинают поток (`/api/auth/google/start?next=`) и принимают ответ Google (`/api/auth/google/callback`). `state`, `nonce`, `code_verifier` и `next` лежат в короткоживущей куке httpOnly, SameSite=Lax. Обработчик ответа зовёт backend (`POST /auth/google`), backend меняет код у Google на токены, проверяет ID-токен (подпись по JWKS Google, `iss`, `aud`, `exp`, `nonce`, `email_verified`) и отвечает как вход: токен сеанса, который в куку `session` ставит только пакет сеанса. Библиотеку (`openid-client`, `arctic` или `jose` + `fetch`) выбирает ADR. Причина: секрет клиента и проверка токена остаются на сервере, браузеру нечего подделать.
2. **Хранение.** Новая таблица `user_identities`: `provider`, `subject` (`sub`), `user_id` (каскад), `email` на момент привязки, `created_at`; уникальны `(provider, subject)` и `(user_id, provider)` (не больше одной личности Google на аккаунт). Аккаунт после привязки ищется по `sub`, никогда по email. `users.password_hash` становится nullable. Причина: `sub` Google не меняется, адрес меняется.
3. **Совпадение адреса.** Неизвестный `sub` с подтверждённым адресом, равным адресу существующего аккаунта, **не привязывается сам**: адреса в Driftless не подтверждаются (ADR-0024, решение владельца 3), и кто-то мог заранее зарегистрировать адрес жертвы с паролем (захват аккаунта до регистрации). Человек попадает на экран привязки: пароль этого аккаунта привязывает Google; «Forgot password?» ведёт в существующий сброс (письмо на адрес, завершение всех сеансов). Новый адрес создаёт аккаунт с именем из Google (обрезанным по правилу 100 символов) без пароля и строку личности.
4. **Аккаунт без пароля.** Смена пароля превращается в «Set a password» через письмо на свой адрес (доказывает владение ящиком). Смена email, удаление аккаунта и отвязка Google у аккаунта без пароля — 409 `password-required`; интерфейс ведёт к «Set a password». Повторной аутентификации через Google нет: Google не поддерживает для такого клиента ни `prompt=login`, ни `max_age`, а `auth_time` даёт только проверенному приложению в production (замечание критика 1). ADR-0026 записывает это как ответ на решение 16 ADR-0024 и уточнение его решения 11 (удаление подтверждается паролем и email): подтверждение опасных действий остаётся паролем, а у кого его нет — сначала задаёт его. Точные потоки — раздел «Аккаунт без пароля».
5. **Смена email** аккаунта с личностью Google личность сохраняет (ключ — `sub`).
6. **Конфиг.** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, проверяемые Zod. Без них кнопки Google не рисуются, маршруты отвечают 404 — приложение работает ровно как сегодня. Тесты и e2e ходят в локальный поддельный OIDC-провайдер (небольшой HTTP-сервер со своими ключами и JWKS), никогда в Google; поэтому база провайдера настраивается (`GOOGLE_ISSUER`, только для тестов).
7. **Ограничители** на новых маршрутах — `RateLimiter`; логи не держат токенов, кодов, адресов и имён (`toSafeLogEntry`).
8. **Письма.** Привязка и отвязка Google шлют уведомление на адрес аккаунта (текст, через `notifyDetached`, как `password-changed`).
9. **Удаление аккаунта** каскадом удаляет личности.

## Вне эпика

- Другие провайдеры (Apple, GitHub, Microsoft). Таблица называется общо (`provider`), но код и интерфейс — только Google.
- Подтверждение email (ADR-0024, решение владельца 3 остаётся). Вход через Google не помечает адрес «подтверждённым»: столбца для этого нет и не появится.
- Автоматическая привязка по совпадению адреса (решение 3), в том числе для адресов Google Workspace.
- Двухфакторная аутентификация, passkeys, One Tap / Google Identity Services в браузере (нужен скрипт Google на странице и прямой ответ браузера).
- Чтение чего-либо из Google, кроме `sub`, `email`, `email_verified`, `name`: ни аватара (`picture`), ни контактов, ни refresh-токена (`access_type=offline` не просится, токены Google не хранятся).
- Повторная аутентификация через Google (step-up) перед опасными действиями: Google её не поддерживает (решение 4). Вернуться к ней можно после проверки приложения в Google, когда станет доступен `auth_time`.
- Ограничение частоты регистрации по паролю: сегодня у `POST /auth/sign-up` ограничителя нет (`backend/src/packages/auth/auth.controller.ts:130–158`), эпик этого не меняет.

## Поток входа

1. Кнопка «Continue with Google» — ссылка (не форма) на `/api/auth/google/start?next=<путь>`; на `/sign-up` та же ссылка.
2. Обработчик `start` проверяет `next` (`getSafeNextPath`), просит backend `POST /auth/google/authorization {}` (намерение входа или привязки живёт только в куке `google-oauth`, ADR-0026, решение 1) и получает `{ url, state, nonce, codeVerifier }`. Backend строит адрес из discovery-документа `GOOGLE_ISSUER` (`/.well-known/openid-configuration`), `redirect_uri` = `FRONTEND_ORIGIN` + `/api/auth/google/callback`, `code_challenge_method=S256`, `prompt=select_account`. Обработчик пишет куку `google-oauth` (`{ state, nonce, codeVerifier, next, intent }`, httpOnly, SameSite=Lax, `Path=/api/auth/google`, 10 минут, `Secure` вне разработки) и отвечает 302 на `url`.
3. Обработчик `callback` читает куку и удаляет её в любом исходе. Нет куки, `state` не совпал (сравнение без утечки по времени), `error` от Google — `/sign-in?status=google-failed` (`access_denied` — `google-cancelled`). Иначе `POST /auth/google { code, codeVerifier, nonce }` с пересланными `X-Driftless-Client-Address` и `X-Driftless-User-Agent`.
4. Backend меняет код на токены, проверяет ID-токен (решение 1), затем:
   - `sub` известен — сеанс его аккаунта (200, тело как у входа);
   - `sub` неизвестен, адрес свободен — в одной транзакции пользователь без пароля, личность и сеанс (201);
   - `sub` неизвестен, адрес занят — 409 `{ code: "link-required", linkToken }`: ожидающая привязка в памяти процесса (по образцу `CollaborationTicketStore`, `backend/src/packages/collaboration/libs/packages/ticket-store/ticket-store.package.ts:23`), 10 минут, одноразовая, держит `sub`, адрес Google и id найденного аккаунта; в базу ничего не пишется;
   - `email_verified` не `true` — 422 `email-unverified`; подпись, `aud`, `nonce`, срок не те или обмен не удался — 401 `google-rejected` без подробностей.
5. На успех обработчик ставит куку `session` через новый вход пакета сеанса (единственный писатель куки остаётся тем же пакетом) и ведёт на `/auth/complete?next=` — клиентскую страницу, которая делает то же, что форма входа после успеха: `writeLastUser` поверх прежнего пользователя, `recordSessionMarker`, затем `router.replace(next)` (факт про `lastUser` в «Зачем»). На `link-required` кука `google-link` (httpOnly, 10 минут, `Path=/`) с `linkToken` и переход на `/sign-in/link-google?next=`.
6. Имя нового аккаунта: `name` из токена, иначе адрес до `@`; управляющие символы убраны, обрезка до `FULL_NAME_MAX_LENGTH` = 100 по графемам; короче `FULL_NAME_MIN_LENGTH` = 2 (`shared/src/packages/users/libs/enums/user-validation-rule.enum.ts:2`, `:5`) — дополняется адресом. Адрес — `normalizeEmail`. Гонка за адрес (уникальный индекс `users_email_unique`) превращается в `link-required`.

## Экран привязки

`/sign-in/link-google` (`SIGNED_OUT`): «An account with <адрес Google> already exists. Enter its password to connect Google.» Поле пароля, «Connect Google», «Forgot password?» (на `/forgot-password` с подставленным адресом), «Cancel» (удаляет куку). Действие шлёт `POST /auth/google/link { linkToken, password }`: корзины входа (по адресу клиента и по email, `SignInLimit`), проверка пароля аккаунта из ожидающей привязки; неверный пароль — 401 с тем же телом, что у входа; адрес аккаунта с тех пор изменился, у аккаунта уже есть Google, `sub` уже привязан к другому аккаунту — 409 с `code`, привязка тратится. Успех: личность и сеанс в одной транзакции, письмо `google-linked`, затем `/auth/complete`. Показать адрес на экране можно: его подтвердил Google человеку, который им владеет.

## Аккаунт без пароля

- **Вход паролем** для такого аккаунта — тот же 401, что для неверного пароля: проверка идёт против `DUMMY_PASSWORD_HASH`, время ответа не отличается (`auth.service.ts:149–157`).
- **Set a password.** Раздел Password на `/settings` у аккаунта без пароля — «Set a password» и одна кнопка «Email me a link». `POST /account/password/setup` (за сеансом) делает то же, что запрос сброса для своего адреса (та же таблица токенов, корзина по email 3 в час), письмо нового вида `password-setup` («Set a password for your Driftless account»), ссылка `/reset-password#token=`. Подтверждение — существующий `POST /auth/password-reset/confirm` без изменений: он завершает все сеансы, человек входит снова паролем или Google. Причина: ящик доказан, новый маршрут подтверждения не нужен, и «Forgot password?» уже даёт ровно это.
- **Смена email, удаление аккаунта, отвязка Google** у аккаунта без пароля — 409 `{ code: "password-required" }` до любой записи, после ограничителя (решение 4). Проверка стоит в `AccountService` перед `encrypt.verify` (`account.service.ts:288`, `:372`), так что пустой хеш никогда не доходит до проверки пароля. Интерфейс в разделах Email и Delete account вместо полей показывает «Set a password first to change your email» / «…to delete your account» со ссылкой на раздел Password. Цена: человек с Google-аккаунтом сначала получает письмо и задаёт пароль; это одно письмо, и ящик тем самым доказан.

## /settings: Connected accounts

Новый раздел после Email: «Google» и адрес привязки или «Not connected». `GET /account/google` → `{ identity: { email, linkedAt } | null, hasPassword }`.

- **Connect Google** (аккаунт с паролем; решено автором черновика): сначала поток Google с `intent: "link"`; обработчик ответа зовёт `POST /account/google/pending { code, codeVerifier, nonce }` с сеансом, backend проверяет токен и кладёт личность в то же хранилище ожидающих привязок, что у входа (тикет 02; привязка помнит id вызывающего), и отвечает `{ linkToken }`; Next кладёт его в куку `google-link` и ведёт на `/settings?google=confirm`. Там раздел просит текущий пароль, `POST /account/google { linkToken, password }` (корзина `PASSWORD`, 403 `wrong-password`) привязывает. Пароль — после Google, а не до, чтобы не держать отметок на сеансе: украденный сеанс без пароля не добавит вход атакующего, который переживёт смену пароля. Отказы 409: `identity-taken` (этот Google у другого аккаунта), `already-linked`, привязка чужого сеанса или истёкшая — 404. Успех — письмо `google-linked`.
- **Disconnect** (только с паролем; без пароля — 409 `password-required`): пароль, `POST /account/google/disconnect { password }` (ADR-0026, решение 6), корзина `PASSWORD`; удаляет личность, завершает остальные сеансы (как смена пароля, 4401) и шлёт `google-unlinked`. Завершение сеансов решено автором черновика: если Google привязал атакующий, его сеанс иначе остался бы.
- Возврат из потока на `/settings?google=confirm|failed|cancelled` и строка статуса; итог привязки и отвязки — из ответа сервера; ошибки — `role="alert"`, как в остальных разделах.

## Граница безопасности

- **Конфиг только у backend** (решено автором черновика). `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_ISSUER` (по умолчанию `https://accounts.google.com`; `http:` допускается только вне `NODE_ENV=production`) читает только backend: он строит адрес авторизации и меняет код. Frontend узнаёт о включённости из `GET /auth/google` → `{ enabled }` (`cache()` на рендер; ошибка — кнопок нет). Без значений все маршруты Google — 404, кнопки не рисуются, `start` ведёт на `/sign-in?status=google-unavailable`. Секрет и id в один файл, без рассинхрона двух `.env`.
- **Проверка токена.** Подпись по JWKS проверяет библиотека (`enableNonRepudiationChecks`); JWKS кешируется на 300 с и перечитывается на неизвестный `kid`, если кеш старше 60 с (ADR-0026, решение 2); допуск часов 60 с; `iss` — ровно `GOOGLE_ISSUER`; `aud` — client id, `azp` при нескольких аудиториях; `nonce` из куки; алгоритм только RS256.
- **Ограничители.** `POST /auth/google` и `/auth/google/link` — корзины входа (по адресу клиента 20 в 15 минут, процесс — предупреждение; `link` ещё по email). `/auth/google/authorization` — 60 в минуту на адрес клиента. Маршруты `/account/google*` и `password/setup` — корзина `PASSWORD` (5 в 15 минут). 429 с `Retry-After`.
- **Логи.** Только вид события и коды; ни кода, ни токенов, ни `sub`, ни адреса, ни имени.
- **Письма.** Новые виды `password-setup`, `google-linked`, `google-unlinked`: только адрес аккаунта, без имени и адреса Google целиком (маска `a***@gmail.com`, как у `email-changed`). Это расширяет «ровно четыре вида» ADR-0024, решения 3; ADR этого эпика записывает уточнение.
- **Перебор адресов.** `link-required` говорит, что аккаунт есть, но только тому, кто владеет этим адресом в Google; принимается. Регистрация по-прежнему выдаёт адреса через 409.
- **Тела.** `z.strictObject`, до 4 KiB (413 до чтения), 422 на нарушение; порядок отказов: 413/422, 429, затем 401/403/404/409.

## Связи с другими эпиками

- **account (ADR-0024, выпущен).** Решение 16 закрывается этим эпиком; решение 3 (виды писем) уточняется; решение 11 (удаление подтверждается паролем и email) уточняется: у аккаунта без пароля смена email и удаление — 409 `password-required` до «Set a password» (решение 4). Удаление аккаунта удаляет личности каскадом, письмо `account-deleted` прежнее.
- **offline-first, offline-resilience (ADR-0023, ADR-0014).** Вход через Google проходит через `/auth/complete`, чтобы `lastUser` и маркер сеанса писались как после формы входа.
- **collaboration (ADR-0010).** Отвязка завершает остальные сеансы через `announceRevoked` (4401); больше ничего.
- **notifications, spaces, documents.** Не затронуты: аккаунт без пароля во всём остальном — обычный аккаунт.

## Риски

- Библиотека OIDC под Bun (`jose` использует WebCrypto; `openid-client` 6 тянет `oauth4webapi`): тикет 01 проверяет запуском, как `nodemailer` в ADR-0024.
- Человек с аккаунтом только через Google, потерявший доступ к почтовому ящику, не сменит email и не удалит аккаунт (нужен пароль, а пароль задаётся письмом). Принимается: без доступа к ящику аккаунт и так не восстановить.
- Поддельный провайдер должен быть доступен и браузеру Playwright (перенаправление), и backend (обмен кода): один адрес на `127.0.0.1`.
- `nullable password_hash` трогает все четыре места проверки пароля и `UserEntity`; пропущенное место — вход без пароля в чужой аккаунт или 500.
- Ожидающие привязки живут в памяти одного процесса (перезапуск — человек повторяет вход через Google), как остальные хранилища проекта.

## Что нужно от владельца

- Создать OAuth-клиент в Google Cloud Console: тип «Web application», authorized redirect URI `http://localhost:3000/api/auth/google/callback`, позже — production-адрес; экран согласия с scopes `openid email profile`.
- Вписать `GOOGLE_CLIENT_ID` и `GOOGLE_CLIENT_SECRET` в `backend/.env` (frontend их не читает).
- Один раз войти настоящим Google после тикета 05, чтобы проверить то, что поддельный провайдер не покажет.

Разработка и все тесты идут без этого: без значений кнопок нет, тесты используют поддельный провайдер.

## Тикеты и порядок

| Тикет | Результат | Зависит от |
| ----- | --------- | ---------- |
| 01 | ADR-0026: библиотека, маршруты и коды, хранилище ожидающих привязок, тексты трёх писем, отказ от повторной аутентификации через Google (ответ на решение 16 ADR-0024, уточнение решений 3 и 11) | — |
| 02 | Backend: миграция `user_identities` и nullable `password_hash`, конфиг `GOOGLE_*`, поддельный OIDC-провайдер для тестов, `GET /auth/google`, `POST /auth/google/authorization`, `POST /auth/google` (вход и регистрация), хранилище ожидающих привязок и его 409 `link-required` с `linkToken`, вход паролем без пароля — 401 | 01 |
| 03 | Backend: `POST /auth/google/link` (пароль, корзины входа, личность и сеанс в одной транзакции), письмо `google-linked` | 02 |
| 04 | Backend, маршруты настроек: `GET /account/google`, `POST /account/google/pending`, `POST /account/google` (привязка с паролем), `POST /account/google/disconnect`, `POST /account/password/setup`, письма `google-unlinked` и `password-setup` (и `google-linked` из 03), отказы 409 `password-required` в смене email, удалении и отвязке | 02 |
| 05 | Frontend: кнопки на `/sign-in` и `/sign-up`, обработчики `start` и `callback`, кука потока, `/auth/complete`, экран `/sign-in/link-google`, статусы `google-*` на `/sign-in` | 02, 03 |
| 06 | Frontend `/settings`: Connected accounts (connect, disconnect), Set a password, «Set a password first» в Email и Delete account | 04, 05 |
| 07 | Проверка эпика: `google-sign-in-process.test.ts` на отдельном процессе с поддельным провайдером и `pnpm e2e:google-sign-in` (Playwright, порты 3100/3101, пользователи `e2e-google-sign-in-<tag>-`, удаление в конце скриптом `backend/src/scripts/e2e-google-sign-in-database.ts`) | 01–06 |

Параллельно можно только 03 и 04: оба backend и оба зависят лишь от 02 (хранилище ожидающих привязок уже там), 03 трогает `auth`, 04 — `account` и `password-reset`. Общее у них — регистрация новых видов писем в `MAIL_KINDS` и `CLAUDE.md`: конфликт при слиянии ожидаем, его разрешает второй. Остальное последовательно: 02 меняет `users`, на который опираются все; 05 ждёт 03, потому что экран привязки без `POST /auth/google/link` проверить против настоящего backend нельзя (замечание критика 2); 06 нужны маршруты 04 и обработчики 05.

## Решения до реализации

Решения 1–9 выше приняты владельцем 2026-11-19. Остальное, что спека оставляла ADR, помечено
«решено без владельца» и подлежит подтверждению. Принято и заменено — в `docs/adr/0026-google-sign-in.md`
(тикет 01); при расхождении с текстом выше и в тикетах 02–07 верен ADR.

1. **Протокол** (решение 1): принят. Заменено: `POST /auth/google/authorization` не принимает
   `intent` (тело `{}`): намерение живёт в куке `google-oauth` и решает, какой маршрут backend зовёт
   `callback`; сбой провайдера — 502 `google-unavailable`, а не 401. Кука `session` ставится существующей
   `startSession`, нового входа в пакет сеанса не нужно. ADR-0026, решения 1 и 11.
2. **Библиотека:** `openid-client` 6.9.0 с `enableNonRepudiationChecks` и тонкая обёртка
   `backend/src/libs/packages/oidc-client/` (по запуску под Bun 1.4.4 и его повтору: с этим вызовом
   `openid-client` проверяет подпись по JWKS, без него — нет; `arctic` deprecated и без issuer; `jose` +
   `fetch` проверен и остаётся запасным). Решено по спайку. ADR-0026, решение 2.
3. **Хранение** (решение 2): принято; столбцы, `provider` как check, `UserEntity.getPasswordHash(): string | null`,
   `hasPassword` в `GET /auth/me`. ADR-0026, решение 1.
4. **Совпадение адреса** (решение 3): принято; найденный аккаунт с уже привязанным Google — 409
   `already-linked` без `linkToken`. ADR-0026, решение 1.
5. **Аккаунт без пароля** (решение 4): принято; ответ на решение 16 ADR-0024 и уточнение решения 11:
   подтверждение остаётся паролем, у аккаунта без пароля сначала «Set a password». Заменено: 409
   `password-required` отвечает и `POST /account/password` у аккаунта без пароля; `password/setup` у
   аккаунта с паролем — 409 `password-already-set`; пустая корзина по email у `password/setup` — 429, а не
   тихий 202. ADR-0026, решения 3 и 5.
6. **Письма** (решение 8): принято; тексты `password-setup`, `google-linked`, `google-unlinked`; анонимный
   «Forgot password?» шлёт `password-setup` аккаунту без пароля (ответ 202 тот же). Уточнение решения 3
   ADR-0024. ADR-0026, решение 4.
7. **Маршруты и коды:** `GET /auth/google`, `POST /auth/google/{authorization,link}`, `POST /auth/google`;
   `GET /account/google`, `POST /account/google/pending`, `POST /account/google`, `POST
/account/google/disconnect`, `POST /account/password/setup`. Заменено: отвязка — `POST …/disconnect`, а не
   `DELETE /account/google` с телом (правило ADR-0024 «POST, а не DELETE с телом»). Коды `GoogleSignInErrorCode`
   (`link-required`, `email-unverified`, `google-rejected`, `google-unavailable`, `already-linked`,
   `identity-taken`, `account-changed`, `link-expired`, `not-linked`) и два в `AccountErrorCode`
   (`password-required`, `password-already-set`). Решено без владельца. ADR-0026, решения 5 и 6.
8. **Ограничители** (решение 7): принято; `POST /account/google/pending` в `PROFILE`, а не `PASSWORD`,
   `GET /account/google` без корзины, `link` делит корзины входа; порядок отказов каждого маршрута —
   ADR-0026, решения 7 и 8. Решено без владельца.
9. **Ожидающие привязки:** память процесса, ключ — SHA-256 токена, 10 минут, одноразовы, вид `sign-in` или
   `settings`; неверный пароль запись не тратит, любой 409 тратит. Решено без владельца. ADR-0026,
   решение 9.
10. **Конфиг** (решение 6): принят; задано только одно из `GOOGLE_CLIENT_ID` и `GOOGLE_CLIENT_SECRET` —
    backend не стартует; пустая строка — «не задано»; `GET /auth/google` отвечает `{ enabled }` всегда.
    Решено без владельца. ADR-0026, решение 10.
11. **Frontend:** `/auth/complete` (`SIGNED_IN`) берёт `userId` и `email` на сервере через `getCurrentUser()`;
    `/sign-in/link-google` (`SIGNED_OUT`); `intent` — строка запроса `start?intent=link`; статусы `google-*` на
    `/sign-in` и `?google=` на `/settings`; адрес в `/forgot-password` из куки `google-link` по флагу
    `?source=google-link`. Решено без владельца. ADR-0026, решение 11.
12. **Поддельный провайдер** (решение 6): `backend/src/libs/packages/fake-oidc-provider/` и скрипт
    `google:fake-provider` на `127.0.0.1`, отклонения и управление — ADR-0026, решение 12.
13. **Журналы** (решение 7): только вид события и наши коды; ADR-0026, решение 13.
14. **Номер ADR:** 0026 (последний занятый был 0025); подтверждено тикетом 01.

## Готово, когда

- [ ] Принят ADR-0026.
- [ ] Без `GOOGLE_*` приложение не меняется: кнопок нет, маршруты 404, все прежние тесты зелёные.
- [ ] Новый адрес через Google создаёт аккаунт без пароля; известный `sub` входит, даже если адрес аккаунта с тех пор сменён.
- [ ] Занятый адрес не привязывается без пароля; экран привязки привязывает паролем, «Forgot password?» ведёт в сброс.
- [ ] Неверный `state`, `nonce`, `aud`, подпись, срок или `email_verified: false` — отказ без сеанса.
- [ ] Аккаунт без пароля: вход паролем — 401 как всегда; Set a password письмом; смена email, удаление и отвязка — 409 `password-required`, ничего не записано.
- [ ] Привязка и отвязка на `/settings` с паролем, письма на адрес аккаунта, отвязка завершает остальные сеансы.
- [ ] Удаление аккаунта удаляет его личности.
- [ ] В логах нет кодов, токенов, `sub`, адресов и имён.
- [ ] `pnpm e2e:google-sign-in` и тест на отдельном процессе проходят; `pnpm test`, `pnpm lint`, `pnpm typecheck` зелёные; `CLAUDE.md` описывает вход через Google.
