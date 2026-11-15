# 06 — Сквозные проверки комментариев и их стоимость (integration)

Type: task
Status: open 2026-11-15T14:33Z
Branch: comments/06
Blocked by: 05
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Проверить комментарии на реальном процессе backend и в двух браузерах, проверить
бюджеты-ориентиры ADR и добавить сценарий `pnpm e2e:comments`. Продуктовый код не
меняется, кроме правок найденных дефектов (отдельными коммитами).

## Срез работ

1. `backend/src/packages/collaboration/collaboration-comments-process.test.ts`
   (образец `collaboration-search-process.test.ts` и
   `collaboration-history-process.test.ts`: отдельный процесс backend в строгом
   режиме restore на `driftless_test`, HTTP и y-websocket клиенты): владелец,
   editor и viewer создают ветки и отвечают; второй клиент получает уведомление
   5 и читает ветку; viewer получает уведомление; разрыв соединения (TCP-реле) —
   после переподключения полный список; restore меняет `generation`, создание с
   прежним — 409, старые ветки на месте; Trash — 404 всем и нет уведомлений;
   purge — строк нет; отзыв членства — 404 и закрытие 4403; пределы и 429;
   `content`, версии истории и `search_text` не содержат текста комментария.
2. Playwright в `e2e/comments/` (по образцу `e2e/history/` и
   `e2e/full-text-search/`: `playwright.config.ts`, `global-teardown.ts`, порты
   3100/3101 через `E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`, база `driftless_test`,
   одноразовые пользователи с префиксом `e2e-comments-<метка>-`, удаляются в
   конце) и `"e2e:comments": "playwright test -c e2e/comments/playwright.config.ts"`
   в корневом `package.json`; при нужде
   `backend/src/scripts/e2e-comments-database.ts` (migrate/cleanup) по образцу
   `e2e-history-database.ts`. Сценарий: владелец и viewer открывают документ;
   владелец выделяет фразу, Mod-Alt-M, комментарий — у viewer'а ветка появляется
   без перезагрузки, с подсветкой; viewer отвечает — владелец видит ответ;
   владелец правит текст внутри якоря — подсветка следует; удаляет весь
   якорный текст — ветка в «Detached» у обоих; «Resolve» — ветка во вкладке
   «Resolved» у обоих, «Reopen»; viewer не видит «Delete» у чужого; restore версии
   — ветки «From before a restore»; Trash — панель пропадает. Скриншоты — в
   `e2e/comments/results/` (git-ignored).
3. Проверить стоимость (бюджеты-ориентиры ADR тикета 01; превышение — дефект с
   описанием, не молчаливое послабление), скриптом
   `backend/src/scripts/benchmark-document-comments.ts` и
   `bench:document-comments` (образец `benchmark-document-history.ts`, строки с
   меткой запуска, удаляются в конце) там, где это backend:
   - `GET /documents/:id/comments` с 200 открытыми ветками (длинные тексты, 99
     ответов в части веток) — время и размер ответа;
   - запись комментария при одновременных записях комнаты (advisory-блокировка
     не задерживает комнату);
   - рассылка уведомления 5 на 20 соединений одной комнаты;
   - запись комнаты (`bench:document-search-write`), точка истории
     (`bench:document-history`) и страница поиска (`bench:full-text-search`) — без
     изменений против чисел их тикетов.
     Во фронтенде (vitest-замер или Playwright `performance.now`): пересчёт
     декораций на одну правку при 200 якорях на документе ~955 КБ и при 20 якорях
     на 3 КБ; время до появления чужой ветки у второго клиента.
4. Записать в тикет коды выхода всех проверок и замеры, сверить с бюджетами ADR.
5. e2e не входит в `pnpm test`, gate и CI (как `e2e:history`).

## Где в коде

- `backend/src/packages/collaboration/collaboration-history-process.test.ts`,
  `collaboration-search-process.test.ts` (образцы); новый
  `collaboration-comments-process.test.ts`.
- `e2e/history/`, `e2e/full-text-search/` (образцы), новый `e2e/comments/`;
  `e2e/tsconfig.json`, `package.json` (корень), `backend/package.json`, `.gitignore`.
- `backend/src/scripts/benchmark-document-history.ts`,
  `backend/src/scripts/e2e-history-database.ts` (образцы); новые
  `benchmark-document-comments.ts`, `e2e-comments-database.ts`.
- `CLAUDE.md` (команды, замеры).

## Тесты

Это тикет проверок: `pnpm test`, `pnpm typecheck`, `pnpm lint`,
`pnpm --filter @driftless/backend bench:document-comments`, `pnpm e2e:comments`;
везде коды выхода.

## Критерии приёмки

- [ ] Тест на отдельном процессе зелёный: роли, уведомления, переподключение, restore, Trash, purge, отзыв, пределы.
- [ ] `pnpm e2e:comments` проходит, чистит свои данные и не трогает сервер на 3000.
- [ ] Замеры записаны и сверены с бюджетами ADR; запись комнаты, история и поиск не подорожали.
- [ ] Ни текст комментария, ни цитата не попадают в `content`, историю, поиск, ответы недоступного документа.
- [ ] CLAUDE.md и HANDOFF актуальны.
