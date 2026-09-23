# Пользователи в PostgreSQL через Drizzle, пароли через `Bun.password`, сессии в базе

Дата: 2026-09-23. Статус: принят.

Номер 0004 зарезервирован тикетом `auth-aside/05` (групповой layout через parallel routes),
поэтому этот ADR — 0005.

## Контекст

Экраны sign-up и sign-in готовы, server actions уже шлют запросы в backend, но
`backend/src/packages/auth/auth.controller.ts` отвечает заглушкой: «Nothing is persisted
yet». Базы нет, как и пакетов `config`, `database`, `encrypt`, `token`, которые
`.claude/architecture.md` §1 перечисляет как инфраструктурные модули. Чтобы регистрация
заработала, нужно решить, где хранить пользователей, как хешировать пароли и как держать
вход между запросами.

## Решения

### 1. PostgreSQL, локально в Docker Compose

Реляционная база под слои `controller → service → repository → model` (entity сбоку
от repository) из architecture.md §1 и §4. Локально — `docker-compose.yml` в корне,
сервис `postgres`, две базы: рабочая и `*_test` для тестов. Где база будет жить в production, не решаем: деплоя нет.

### 2. Drizzle ORM и `drizzle-kit`

Таблица описывается в TypeScript (`*.model.ts`), типы строк выводятся из неё — без
кодогенерации и без ручного дублирования. Миграции генерирует `drizzle-kit` и они
коммитятся в репозиторий. Драйвер — `postgres` (postgres.js): работает и в Bun, и в Node,
которым пользуется сам `drizzle-kit`.

Отвергнуты:

- **Prisma** — кодогенерация и отдельный движок запросов, с Bun работает хуже;
- **Knex + Objection.js** (так в референсном `simpleland`) — Objection почти не
  поддерживается, типы слабее;
- **Better Auth** — готовая библиотека сама владеет таблицами и роутами, и слои из
  architecture.md §4 для авторизации становятся лишними. Вернуться к ней стоит, если
  понадобится вход через внешних провайдеров (Google, GitHub).

### 3. Пароли — `Bun.password` (argon2id)

Встроен в Bun, внешних зависимостей нет. Живёт в `backend/src/libs/packages/encrypt/`.

### 4. Сессии в базе, одна cookie `session`

При входе backend создаёт случайный токен (32 байта), в таблицу `sessions` пишет только его
SHA-256 hash, пользователя и срок жизни (30 дней), а сам токен возвращает в теле ответа.
Браузер с backend напрямую не общается: запрос идёт из Next server action, и `Set-Cookie`
от backend до браузера не дошёл бы. Поэтому cookie ставит server action — httpOnly,
`Secure` вне development, `SameSite=Lax`.

Это **отклонение от architecture.md** (раздел про авторизацию, пара cookie
`access_token` + `refresh_token`). Причины:

- сессию в базе можно отозвать сразу — выход и «выйти на всех устройствах» это просто
  `DELETE`; JWT живёт до истечения срока;
- нет механизма refresh, а значит, нет гонок при одновременном обновлении токена из
  нескольких server actions;
- один backend, горизонтального масштабирования нет — главное преимущество JWT
  (проверка без базы) здесь ничего не даёт.

Что из architecture.md остаётся в силе: токен только в httpOnly cookie, никогда не в
`localStorage`; server actions не трогают cookie сами, а зовут один helper. Раздел
architecture.md обновляется в тикете, который вводит cookie на frontend.

### 5. Тесты backend — `bun test`

Код backend опирается на API Bun (`Bun.password`, `Bun.env`), а vitest исполняет тесты в
Node, где этих API нет. Поэтому backend тестируется встроенным `bun test`, отдельно от двух
проектов vitest (`shared`, `frontend`). Корневой `pnpm test` запускает оба.
Тесты репозиториев и endpoint'ов ходят в настоящую тестовую базу, а не в mock.

## Следствия

- Для локальной разработки backend теперь нужен запущенный `docker compose up`.
- Email хранится в нижнем регистре, уникальность — индексом по нему. Повторная
  регистрация отвечает 409 — это раскрывает, что адрес занят, и для sign-up мы это
  принимаем. Sign-in на неверные email и пароль отвечает одинаково (401).
- Ограничение частоты попыток входа (rate limiting) и подтверждение email в этот ADR не
  входят и заводятся отдельно, когда понадобятся.
- Backend отвечает на sign-in и sign-up новым DTO с пользователем и сессией. Server action
  не отдаёт его клиенту как есть: он сопоставляет его с прежним клиентским DTO
  `{ message, email }`, и токен остаётся на сервере Next.
- `drizzle-kit` исполняет `drizzle.config.ts` и `*.model.ts` в Node, поэтому эти файлы не
  импортируют ничего, что зависит от Bun (пакет `config`, barrel `database`).
