# Передача контекста — снимок на 2026-09-25, main @ c9586e8, prod отсутствует, новый эпик не выбран

Файл переписывается целиком, а не дополняется снизу (ADR-0002). Форму проверяет
`node scripts/check-handoff.mjs`.

## Сейчас в работе

- Регистрация и вход работают на настоящей базе (эпик `registration`, PR #6–#10, решения в
  ADR-0005): PostgreSQL в Docker Compose, Drizzle, `Bun.password`, сессии в базе и одна
  httpOnly cookie `session`, которую ставит только `frontend/src/libs/packages/session`. `/` — первая закрытая страница;
  `proxy.ts` уводит без cookie на `/sign-in`, с cookie — с `/sign-in` и `/sign-up` на `/`.
- `/` — экран Documents по макету «Syncpad» (эпик `documents`, PR #11 и #12): сайдбар без
  Spaces; вид задаёт `?view=` — карточки (Pinned, Recently edited) или таблица с выбором
  строк и пагинацией; всё на статичных константах, реальный только пользователь из
  `/auth/me` и выход в меню подвала. Пункты без экранов (Shared with me, Recent, Archive,
  Activity) — `aria-disabled`; сырые серые макета на мелком тексте заменены на токены с
  контрастом ≥4.5:1. Исходники артбордов — `.scratch/documents/design-documents*.dc.html`.
- `/documents/[id]` — редактор документа (эпик `documents`, PR #13, #14): открывается только
  `weekly-plan`, остальные id — 404. Тело — rich text на Tiptap (ADR-0006): форматирование,
  ссылки через popover (только http/https/mailto, `class`/`title`/`target`/`rel` из вставки
  отбрасываются), чек-лист, счётчик слов; сервер отдаёт статичную HTML-версию до монтирования
  редактора. Сохранения нет — правки живут до перезагрузки.
- «New document» (сайдбар на `/` и в редакторе) открывает `/documents/new?draft=<uuid>` —
  пустой черновик на том же редакторе (PR #15): плейсхолдеры «Untitled» / «Start writing»,
  шаблоны Meeting notes / Weekly plan / Spec, пока документ пуст. Диалог «New document» из
  макета и меню `/` не сделаны — отдельные тикеты, если понадобятся.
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

- Ссылки в документе проверяются только при отрисовке: в JSON Tiptap `href` лежит как есть.
  До сохранения документов нормализовать `href` через `getLinkHref` на сервере (ADR-0006).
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

- Выбрать следующий эпик: хранение документов (таблица, endpoint'ы, сохранение из
  редактора), экран Version history, либо rate limiting входа, подтверждение
  email, пакет `logger` (сейчас лог 500 без текста ошибки и stack trace), CI в GitHub Actions.
- Убрать рабочие деревья влитых тикетов в `.claude/worktrees/`.

## Где остальное

- Договорённости о папках и слоях — `.claude/architecture.md`.
- Команды, стек, база и тесты — `CLAUDE.md` в корне репозитория.
- Решения — `docs/adr/`.
- Тикеты и эпики — `.scratch/<эпик>/issues/`, словарь — `~/.claude/bin/ТИКЕТЫ.md`;
  сводка всех эпиков — `~/.claude/bin/epic-board`.
- Что и куда ставил kit — `~/Downloads/Archive/kit/MANIFEST.md`.
