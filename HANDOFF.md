# Передача контекста — снимок на 2026-09-25, main @ f8f8e1e, prod отсутствует, новый эпик не выбран

Файл переписывается целиком, а не дополняется снизу (ADR-0002). Форму проверяет
`node scripts/check-handoff.mjs`.

## Сейчас в работе

- Регистрация и вход работают на настоящей базе (эпик `registration`, PR #6–#10, ADR-0005):
  PostgreSQL в Docker Compose, Drizzle, `Bun.password`, сессии в базе и одна httpOnly cookie
  `session`, которую ставит только `frontend/src/libs/packages/session`; `proxy.ts` закрывает
  `/`, `/documents/:id`, `/documents/new`.
- Документы хранятся в базе (эпик `document-storage`, PR #16–#19, ADR-0007): таблица
  `documents` (Tiptap JSON в `jsonb`, `title`, `excerpt`, `version`), endpoint'ы
  `POST/GET/PATCH /documents/:id` и `GET /documents?page=&pageSize=`; доступ только
  владельцу, чужой id — 404; `PATCH` с устаревшей версией — 409. Сервер проверяет
  содержимое схемой и нормализует ссылки перед записью.
- Экраны (эпик `documents`, PR #11–#15, по макету «Syncpad», исходники
  `.scratch/documents/design-*.dc.html`): `/` — список документов пользователя (карточки
  «Recently edited» или `?view=table` с пагинацией по `&page=N`, empty state без
  документов); `/documents/[id]` — редактор на Tiptap (ADR-0006) с автосохранением через ~1 с,
  статусом Saving/Saved/Couldn't save и сообщением о конфликте с Reload; «New document» —
  `/documents/new?draft=<uuid>`, документ создаётся первой правкой, адрес меняется через
  `history.replaceState` без перемонтирования редактора.
- Нового эпика нет. Эпик `auth-aside` — 4 из 5, `03` (контраст и тёмная тема) отложен
  владельцем.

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

- Совместного редактирования нет (ADR-0007): две вкладки одного документа получают 409 и
  Reload, слияния правок нет. Переход на Yjs — отдельный эпик, JSON в `jsonb`
  переводится в Y.Doc миграцией.
- Схема содержимого на сервере (`documentContentValidationSchema`) должна меняться вместе с
  расширениями редактора; `document-schema-sync.test.ts` ловит расхождение.
- Даты в редакторе и списках считаются в UTC; у читателя далеко от UTC дата может сдвинуться
  на день.
- Документ больше лимита server action (2 МБ) отклоняется до вызова action — пользователь
  видит «Couldn't save» с Retry, а не «too large».
- `driftless_test` одна на все worktree. Строки тесты убирают за собой по `id`, но схема
  общая: ветки с разными миграциями не должны гонять backend-тесты одновременно — drizzle
  пропускает миграцию, чей `when` старше последней применённой. Миграции под
  `pg_advisory_lock`, гонку первого запуска это снимает, расхождение схем — нет.
- Корневой `pnpm test` и сам frontend требуют `docker compose up -d`, запущенный backend и
  `backend/.env` (копия `backend/.env.example`). Рабочая база `driftless` мигрирована.
- Страница ошибки `error.tsx` (повтор и выход при недоступном backend) покрыта unit-тестом,
  но в живом браузере после hydration не проверена — вход требует ввода пароля.
- Корневой `pnpm lint` запускает `eslint --fix`, то есть проверка правит файлы.
- Рабочие деревья тикетов лежат в `.claude/worktrees/*`; линт и vitest их исключают
  (`eslint.config.js`, `vitest.config.ts`) — сменится путь, править оба.
- `text-muted-foreground` на `bg-muted` даёт 4.34:1 при пороге 4.5:1; тёмная тема
  полос не смотрелась. Долг принят владельцем, тикет `auth-aside/03` заблокирован.

## Дальше

- Выбрать следующий эпик: совместное редактирование (Yjs + сервер синхронизации), Share и
  доступ для других людей, диалог «New document» и меню `/` из макета, экран Version
  history; либо rate limiting входа, подтверждение email, пакет `logger`, CI в GitHub
  Actions.
- Убрать рабочие деревья влитых тикетов в `.claude/worktrees/`.

## Где остальное

- Договорённости о папках и слоях — `.claude/architecture.md`.
- Команды, стек, база и тесты — `CLAUDE.md` в корне репозитория.
- Решения — `docs/adr/`.
- Тикеты и эпики — `.scratch/<эпик>/issues/`, словарь — `~/.claude/bin/ТИКЕТЫ.md`;
  сводка всех эпиков — `~/.claude/bin/epic-board`.
- Что и куда ставил kit — `~/Downloads/Archive/kit/MANIFEST.md`.
