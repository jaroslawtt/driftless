# Передача контекста — снимок на 2026-10-07, main @ e10376e, prod отсутствует, эпик collaboration 1/5

Файл переписывается целиком, а не дополняется снизу (ADR-0002). Форму проверяет
`node scripts/check-handoff.mjs`.

## Сейчас в работе

- Регистрация и вход работают на настоящей базе (эпик `registration`, PR #6–#10, ADR-0005):
  PostgreSQL в Docker Compose, Drizzle, `Bun.password`, сессии в базе и одна httpOnly cookie
  `session`, которую ставит только `frontend/src/libs/packages/session`; `proxy.ts` закрывает
  `/`, `/documents/:id`, `/documents/new`, `/share/:token` и возвращает после входа по
  проверенному `?next=`.
- Документы хранятся в базе (эпик `document-storage`, PR #16–#19, ADR-0007): таблица
  `documents` (Tiptap JSON в `jsonb`, `title`, `excerpt`, `version`), endpoint'ы
  `POST/GET/PATCH /documents/:id` и `GET /documents?page=&pageSize=&scope=`; без доступа —
  404; `PATCH` с устаревшей версией — 409. Сервер проверяет содержимое схемой и
  нормализует ссылки перед записью.
- Доступ по ссылке (эпик `sharing`, PR #20–#24, ADR-0008): владелец включает ссылку с ролью
  viewer или editor, открывший её после входа становится участником
  (`document_share_links`, `document_members`, миграция 0005); viewer видит документ только
  для чтения, editor правит, 403 на сохранение viewer'а. Диалог Share у владельца: ссылка,
  её роль, копирование, сброс, участники с ролью и Remove. Раздел «Shared with me» —
  `/?tab=shared`. Переход на `/share/<token>` с чужого сайта показывает приглашение с
  кнопкой, а не присоединяет сразу (решения тикета sharing/02). Весь сценарий с двумя
  аккаунтами прогнан в браузере 2026-09-29.
- Редактор умеет больше (эпик `rich-text`, PR #26–#31, ADR-0009 с уточнениями 2026-09-30 и
  2026-10-05): меню «/» и Insert, разделитель и callout (info/warning), выделение цветом из
  палитры и выравнивание, код в строке и блок кода с подсветкой (lowlight, 15 языков, выбор
  языка, Alt+F10), таблицы (строка-заголовок, объединение, ширина мышью и из меню Table).
  Каждый элемент проверяется общей схемой на сервере; сохранение и перезагрузка прогнаны в
  Chrome через `playwright-core`.
- Экраны (эпик `documents`, PR #11–#15, по макету «Syncpad», исходники
  `.scratch/documents/design-*.dc.html`): `/` — список документов пользователя (карточки
  «Recently edited» или `?view=table` с пагинацией по `&page=N`, empty state без
  документов); `/documents/[id]` — редактор на Tiptap (ADR-0006) с автосохранением через ~1 с,
  статусом Saving/Saved/Couldn't save и сообщением о конфликте с Reload; «New document» —
  `/documents/new?draft=<uuid>`, документ создаётся первой правкой, адрес меняется через
  `history.replaceState` без перемонтирования редактора.
- Мелочи редактора (тикет `editor-polish/01`, PR #33): Enter в начале названия ставит
  строку под ним, высота документа до и после монтирования одна (пустые строки и пустой
  абзац в конце, проверено в Chrome), `pnpm --filter @driftless/frontend lint` без ошибок.
- Эпик `collaboration` (совместное редактирование на Yjs, ADR-0010 с уточнением
  2026-10-06) — 1 из 5. Тикет 01 влит (PR #37): websocket-endpoint
  `GET /collaboration/yjs/:documentId` по одноразовому ticket из
  `POST /documents/:id/collaboration-ticket`, комната Yjs в памяти процесса проверяет каждую
  правку shared-схемой, чинит структуру после слияния только добавлением узлов и пишет
  состояние Y.Doc в `documents.collaboration_state` (миграция 0006) вместе с `content`,
  `title`, `excerpt`. Frontend его ещё не вызывает.
- В работе тикет `collaboration/02` (редактор на Yjs и статус соединения, PR #39). Ждёт
  merge PR #38: в main test «a change whose repair alone passes maxStateBytes…» падает
  примерно в 5% запусков (размер зависел от случайного client id), PR #38 его чинит.
- Эпики `sharing` — 4 из 4, `rich-text` — 5 из 5. Эпик `auth-aside` — 4 из 5, `03` (контраст и
  тёмная тема) отложен владельцем.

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

- Пока редактор не перешёл на Yjs (тикеты collaboration/02–03), двое одновременно получают
  409 и Reload, правки второго теряются. Сервер синхронизации уже есть. Размер состояния
  Y.Doc (лимит 4 MiB) комната меряет точно после каждой правки (около 6 мс на 1 МБ):
  оценка «вчетверо больше update» не была границей, удаление каждого второго символа
  растит состояние почти в шесть раз. Нагрузка CPU при лимите 100 updates/s на соединение
  не проверялась.
- В основном checkout `node_modules` потерял три ссылки из `node_modules/.pnpm/node_modules`
  (`@types/node`, `undici-types`, `@eslint/object-schema`), а `.modules.yaml` их всё ещё
  перечисляет. Обычный и `--force` `pnpm install` отвечают «Already up to date» и не
  восстанавливают их; backend typecheck падает: у `Response` нет `status` и `json`.
  Лечится `rm -rf node_modules && pnpm install`.
- Агенты-исполнители падали на лимите API посреди круга ревью (collaboration/01) и
  продолжались новым агентом в том же worktree: незакоммиченное состояние и последний
  шаг надо сверять по `git status` и коду, а не по отчёту упавшего агента.
- Смена роли или удаление участника доходит до его вкладки только при следующем сохранении
  (статус «You no longer have access…») или переходе; сервер никого не уведомляет.
  Участник не видит, кто владелец документа: `GET /documents/:id` не отдаёт владельца.
  Колонка «Shared with» (аватары участников своих документов) из макета не сделана.
- Схема содержимого на сервере (`documentContentValidationSchema`) меняется вместе с
  расширениями редактора; `document-schema-sync.test.ts` ловит расхождение. В server action
  уходит только простой JSON (`toPlainDocumentContent`: у `attrs` ProseMirror нулевой
  прототип); jsdom этого не ловит — новые пути отправки и новые узлы проверять в браузере.
  Safari для `rich-text` не проверялся, вставка из Google Docs и Excel — только синтетическими
  событиями. Tiptap перекрашивает все блоки кода, пока курсор в одном: ~270–400 мс на блоке
  ~900 КБ.
- Даты в редакторе и списках считаются в UTC; у читателя далеко от UTC дата может сдвинуться
  на день. Документ больше лимита server action (2 МБ) отклоняется до вызова action —
  пользователь видит «Couldn't save» с Retry, а не «too large».
- `driftless_test` одна на все worktree. Строки тесты убирают за собой по `id`, но схема
  общая: ветки с разными миграциями не должны гонять backend-тесты одновременно — drizzle
  пропускает миграцию, чей `when` старше последней применённой. Миграции под
  `pg_advisory_lock`, гонку первого запуска это снимает, расхождение схем — нет. Корневой
  `pnpm test` и сам frontend требуют `docker compose up -d`, запущенный backend и
  `backend/.env` (копия `backend/.env.example`). Рабочая база `driftless` мигрирована.
- Страница ошибки `error.tsx` (повтор и выход при недоступном backend) покрыта unit-тестом,
  но в живом браузере после hydration не проверена — вход требует ввода пароля.
- Корневой `pnpm lint` запускает `eslint --fix`, то есть проверка правит файлы. Рабочие
  деревья тикетов лежат в `.claude/worktrees/*`; линт и vitest их исключают
  (`eslint.config.js`, `vitest.config.ts`) — сменится путь, править оба.
- `text-muted-foreground` на `bg-muted` даёт 4.34:1 при пороге 4.5:1; тёмная тема
  полос не смотрелась. Долг принят владельцем, тикет `auth-aside/03` заблокирован.

## Дальше

- Эпик `collaboration`: после 02 — тикеты 03 (новый документ на Yjs, удаление PATCH),
  04 (присутствие, курсоры, аватары) и 05 (смена доступа, переподключение, отказы);
  все три ждут только 02. После эпика — диалог «New document» из макета, изображения
  (нужно хранилище файлов), экран Version history; либо rate limiting входа,
  подтверждение email, пакет `logger`, CI в GitHub Actions.
- Убрать рабочие деревья влитых тикетов в `.claude/worktrees/`.

## Где остальное

- Договорённости о папках и слоях — `.claude/architecture.md`.
- Команды, стек, база и тесты — `CLAUDE.md` в корне репозитория.
- Решения — `docs/adr/`.
- Тикеты и эпики — `.scratch/<эпик>/issues/`, словарь — `~/.claude/bin/ТИКЕТЫ.md`;
  сводка всех эпиков — `~/.claude/bin/epic-board`.
- Что и куда ставил kit — `~/Downloads/Archive/kit/MANIFEST.md`.
