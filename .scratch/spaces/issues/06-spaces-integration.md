# 06 — Сквозные проверки пространств: реальный процесс, `pnpm e2e:spaces`, замер пересчёта (integration)

Type: task
Status: open 2026-11-15T00:00Z
Branch: spaces/06
Blocked by: 05
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Проверить пространства целиком: отдельный процесс backend с HTTP и
y-websocket клиентами и браузерный сценарий двух пользователей. Замерить
стоимость пересчёта ролей на пределах ADR. Тесты тикетов 02–05 этим не
заменяются.

## Срез работ

1. Тест на реальном процессе по образцу
   `collaboration-history-process.test.ts` и
   `collaboration-search-process.test.ts`: отдельный процесс backend на
   `driftless_test`, владелец и участник по HTTP и websocket. Сценарии:
   вход по ссылке пространства, открытие документа с ролью пространства,
   перенос нового документа в пространство (доступ появляется), перенос
   наружу (соединение закрыто 4403, 404 на документ, `…/versions`,
   `…/comments`), понижение роли пространства (4000), две роли (действует
   большая), удаление участника, корзина и restore (место сохраняется,
   участник не видит документ в корзине), purge, удаление непустого
   пространства (409), поиск с `space` без чужих документов и фрагментов.
2. Playwright-сценарий `e2e/spaces/` на инфраструктуре `e2e/history/`
   (свои порты 3100/3101 через `E2E_FRONTEND_PORT` / `E2E_BACKEND_PORT`,
   миграция `driftless_test`, удаление только своих пользователей по
   префиксу email `e2e-spaces-<tag>-` скриптом
   `backend/src/scripts/e2e-spaces-database.ts`): владелец создаёт
   пространство и папку, переносит документы через «Move to space»,
   открывает ссылку; второй пользователь входит, видит пространство в
   боковой панели, правит документ; владелец переносит документ наружу —
   у второго редактор показывает окончательный статус, документа нет в
   списке. Снимки — в `e2e/spaces/results/` (уже покрыт правилом `e2e/**/results/` в `.gitignore`).
3. Скрипт `"e2e:spaces": "playwright test -c e2e/spaces/playwright.config.ts"`
   в корневом `package.json`; не часть `pnpm test`, проверки и CI, как
   `e2e:history`.
4. Замер `pnpm --filter @driftless/backend bench:spaces`
   (`backend/src/scripts/benchmark-spaces.ts`): вход участника и перенос
   50 документов на пространстве в 2000 документов и 50 участников; время
   транзакции и число записанных строк. Результат — в тикет; если он
   противоречит пределам ADR, записать новые пределы как вопрос владельцу.
5. `CLAUDE.md`: команды `e2e:spaces` и `bench:spaces`, что они проверяют;
   `.scratch/spaces/spec.md` — отметить «Готово, когда».

## Где в коде

- `backend/src/packages/collaboration/collaboration-history-process.test.ts`,
  `collaboration-search-process.test.ts` — образцы; новый
  `backend/src/packages/collaboration/collaboration-spaces-process.test.ts`.
- `e2e/history/playwright.config.ts`, `e2e/history/global-teardown.ts`,
  `e2e/history/history-restore.e2e.ts`, `e2e/full-text-search/` — образцы;
  новые `e2e/spaces/playwright.config.ts`, `global-teardown.ts`,
  `spaces.e2e.ts`.
- `backend/src/scripts/e2e-history-database.ts`,
  `e2e-full-text-search-database.ts` — образцы; новый
  `backend/src/scripts/e2e-spaces-database.ts`.
- `backend/src/scripts/benchmark-full-text-search.ts` — образец; новый
  `backend/src/scripts/benchmark-spaces.ts`; `backend/package.json` (скрипт).
- `package.json` (корень), `e2e/tsconfig.json`.
- `CLAUDE.md`.

## Тесты

Сам тикет — тесты. Запуск: `pnpm --filter @driftless/backend test`
(с новым тестом процесса), `pnpm e2e:spaces`, `pnpm --filter
@driftless/backend bench:spaces`; коды выхода и вывод записаны в тикет.

## Критерии приёмки

- [ ] Тест на реальном процессе проходит все сценарии пункта 1.
- [ ] `pnpm e2e:spaces` проходит на чистом `driftless_test` и удаляет
      только своих пользователей.
- [ ] Замер записан; пределы ADR подтверждены или вынесены владельцу.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды выхода 0 записаны.
- [ ] `CLAUDE.md` описывает новые команды.
