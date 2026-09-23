# Передача контекста — снимок на 2026-09-23, main @ 7278900, prod отсутствует, в работе эпик registration

Файл переписывается целиком, а не дополняется снизу (ADR-0002). Форму проверяет
`node scripts/check-handoff.mjs`.

## Сейчас в работе

- Эпик `registration` — регистрация и вход на настоящей базе, решения в ADR-0005
  (PostgreSQL в Docker Compose, Drizzle, `Bun.password`, сессии в базе с одной httpOnly
  cookie `session`, тесты backend на `bun test`). Сделано 2 из 5: `01` (база, config,
  `bun test`, PR #6) и `02` (таблица `users`, entity, repository, `encrypt`, PR #7).
- Следующий — `03`: endpoint sign-up на базе и таблица `sessions`. Модель `sessions`
  импортирует `../users/user.model` напрямую, не barrel `users.ts`: barrel тянет клиент
  базы на `Bun.env`, а `drizzle-kit` исполняет модели в Node.
- Эпик `auth-aside` — 4 из 5. `05` (групповой layout через parallel routes, ADR-0004)
  влит PR #5; `03` (контраст и тёмная тема) отложен владельцем.

## Production

- Деплоя нет: проект не публикуется, окружение только локальное.
- CI нет: `.github/workflows` не существует, на PR работает только GitGuardian.
  Проверки запускает gate `~/.claude/hooks/gate.sh` и ручные `pnpm test`, `pnpm lint`,
  `pnpm typecheck`.

## Ждёт владельца

- `CLAUDE.md` в корне начинается с `TODO — describe what Driftless is`: продуктового
  описания нет, пуст и раздел «Предметная область» в `CONTEXT.md`.
- Merge PR делает владелец: `gh pr merge` из Claude Code запрещён правилами разрешений.
  Разрешить — добавить правило в settings.
- vitest закреплён на 4, vite на 7: пятому vitest нужен vite@8, а тому
  `lightningcss ^1.33.0`, которого нет в реестре. Снимать, когда lightningcss догонит.
- `@vitejs/plugin-react` не ставится при vite 7; JSX в тестах идёт через esbuild.

## Риски и долги

- `driftless_test` одна на все worktree. Строки тесты убирают за собой по `id`, но схема
  общая: ветки с разными миграциями не должны гонять backend-тесты одновременно — drizzle
  пропускает миграцию, чей `when` старше последней применённой. Миграции под
  `pg_advisory_lock`, гонку первого запуска это снимает, расхождение схем — нет.
- Корневой `pnpm test` теперь требует `docker compose up -d` и `backend/.env`
  (копия `backend/.env.example`); без них падает `bun test`.
- Корневой `pnpm lint` запускает `eslint --fix`, то есть проверка правит файлы.
- Рабочие деревья тикетов лежат в `.claude/worktrees/*`; линт и vitest их исключают
  (`eslint.config.js`, `vitest.config.ts`) — сменится путь, править оба.
- `text-muted-foreground` на `bg-muted` даёт 4.34:1 при пороге 4.5:1; тёмная тема
  полос не смотрелась. Долг принят владельцем, тикет `auth-aside/03` заблокирован.

## Дальше

- `registration/03` → `04` (sign-in, sign-out, `GET /auth/me`) → `05` (cookie на
  frontend, выход, защита `/`, правка раздела про токены в architecture.md).
- Rate limiting входа и подтверждение email в эпик не входят — заводить отдельно.

## Где остальное

- Договорённости о папках и слоях — `.claude/architecture.md`.
- Команды, стек, база и тесты — `CLAUDE.md` в корне репозитория.
- Решения — `docs/adr/`.
- Тикеты и эпики — `.scratch/<эпик>/issues/`, словарь — `~/.claude/bin/ТИКЕТЫ.md`;
  сводка всех эпиков — `~/.claude/bin/epic-board`.
- Что и куда ставил kit — `~/Downloads/Archive/kit/MANIFEST.md`.
