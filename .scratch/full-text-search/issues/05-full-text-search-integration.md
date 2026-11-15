# 05 — Сквозные проверки поиска и замеры (integration)

Type: task
Status: open 2026-11-15T00:00Z
Branch: full-text-search/05
Blocked by: 04
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Проверить поиск на реальном процессе и на объёме, подтвердить бюджеты из ADR и
добавить сценарий Playwright. Продуктовый код не меняется, кроме правок,
которых требуют найденные дефекты (отдельными коммитами).

## Срез работ

1. `backend/src/scripts/benchmark-full-text-search.ts` и `bench:full-text-search`
   в `backend/package.json` в стиле `benchmark-document-history.ts`
   (`DATABASE_URL=$TEST_DATABASE_URL`, строки с меткой запуска, удаляются в
   конце): 100 000 документов (английские, украинские, русские; 3 КБ — 955 КБ);
   страница списка с `q` одним словом, префиксом, несколькими словами, редким и
   частым; `EXPLAIN` показывает GIN; `ts_headline` страницы из 24 строк; запись
   комнаты и точка истории до/после. Результаты — в тикет и в CLAUDE.md.
2. Интеграционные тесты на реальном `Bun.serve` порту 0 (как
   `collaboration.test.ts`): два клиента правят документ, после записи слово
   находится; закрытие комнаты; restore меняет находимое; purge убирает; Trash
   для участника; отзыв доступа убирает из выдачи и фрагмента.
3. Playwright в `e2e/full-text-search/` (по образцу `e2e/history/`:
   `playwright.config.ts`, `global-teardown.ts`, порты 3100/3101, база
   `driftless_test`, одноразовые пользователи с меткой запуска) и скрипт
   `"e2e:full-text-search": "playwright test -c e2e/full-text-search/playwright.config.ts"`
   в корневом `package.json`; при нужде
   `backend/src/scripts/e2e-full-text-search-database.ts` (migrate/cleanup) по
   образцу `e2e-history-database.ts`. Сценарий: владелец создаёт документ с
   уникальным словом глубоко в тексте, ищет в боковой панели, видит карточку с
   подсвеченным фрагментом, переключает таблицу и порядок «Relevance» / «Last
   edited»; участник-viewer находит то же слово, после отзыва доступа — нет;
   документ в Trash у участника не находится.
4. Записать в тикет коды выхода всех проверок и замеры; сверить с бюджетами ADR.
   Превышение — дефект с описанием, не молчаливое послабление.
5. e2e не входит в `pnpm test`, gate и CI (как `e2e:history`).

## Где в коде

- `backend/src/scripts/benchmark-document-history.ts` (образец); новые
  `benchmark-full-text-search.ts`, `e2e-full-text-search-database.ts`.
- `e2e/history/` (образец), новый `e2e/full-text-search/`; `e2e/tsconfig.json`,
  `package.json` (корень), `backend/package.json`.
- `backend/src/packages/collaboration/collaboration.test.ts` (образец
  реального сервера), `backend/src/packages/documents/documents.test.ts`.
- `CLAUDE.md` (команды, замеры).

## Тесты

Это тикет проверок: `pnpm test`, `pnpm typecheck`, `pnpm lint`,
`pnpm --filter @driftless/backend bench:full-text-search`,
`pnpm e2e:full-text-search`; везде коды выхода.

## Критерии приёмки

- [ ] Замеры на 100 000 строк записаны и укладываются в бюджеты ADR; план использует GIN.
- [ ] Интеграционные тесты комнаты, restore, purge, Trash и отзыва доступа зелёные.
- [ ] `pnpm e2e:full-text-search` проходит, чистит свои данные и не трогает сервер на 3000.
- [ ] Нет утечки текста недоступного документа ни в списке, ни во фрагменте.
- [ ] CLAUDE.md и HANDOFF актуальны.
