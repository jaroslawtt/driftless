# 01 — PostgreSQL в Docker Compose, пакеты config и database, `bun test` для backend

Type: task
Status: done — 2026-09-23, PR #6
Blocked by: none
Source: [ADR-0005](../../../docs/adr/0005-postgres-drizzle-and-db-sessions.md)

## Суть

Фундамент эпика: база поднимается одной командой, backend читает настройки через
проверенный config и умеет подключиться к базе, у backend появляются тесты.

## Срез работ

1. `docker-compose.yml` в корне: сервис `postgres` (актуальный major), volume, healthcheck,
   две базы — рабочая и `driftless_test` (вторую создаёт init-скрипт в
   `/docker-entrypoint-initdb.d`: образ сам создаёт только базу из `POSTGRES_DB`). `backend/.env.example` с `DATABASE_URL`,
   `TEST_DATABASE_URL`, `PORT`.
2. `backend/src/libs/packages/config/` — env валидируется Zod-схемой при старте,
   неверное окружение роняет процесс с понятным сообщением. Разбор — чистая функция
   `parse(env)`, чтобы её можно было тестировать без падения процесса.
   `server-application.ts:11`
   читает `PORT` отсюда, а не из `Bun.env` напрямую.
3. `backend/src/libs/packages/database/` — клиент Drizzle на драйвере `postgres`,
   `backend/drizzle.config.ts`, скрипты `db:generate` и `db:migrate` в
   `backend/package.json`. Таблиц ещё нет. `drizzle-kit` исполняет
   `drizzle.config.ts` и `*.model.ts` в Node: config читает `process.env`, а model не
   импортирует ничего Bun-зависимого (пакет `config`, barrel `database`).
   Новые зависимости backend: `zod`, `drizzle-orm`, `postgres`, `drizzle-kit`.
4. `bun test` для backend: скрипт `test` в `backend/package.json`. Корневой `pnpm test`
   запускает vitest и `pnpm --filter @driftless/backend test` — не голый `bun test` из
   корня, иначе он подхватит vitest-тесты `shared` и `frontend`. Preload для `bun test`
   подставляет `TEST_DATABASE_URL` вместо `DATABASE_URL` и прогоняет миграции на
   `driftless_test`, чтобы тесты тикетов 02–04 не трогали рабочую базу. Первый тест — config отвергает окружение без
   `DATABASE_URL`.
5. `CLAUDE.md`: команды базы, `bun test`, строка «База» в Overview.

## Готово, когда

- `docker compose up -d` поднимает базу, `pnpm --filter @driftless/backend db:migrate`
  проходит с кодом 0 на пустой базе.
- `pnpm test` зелёный и запускает оба раннера.
