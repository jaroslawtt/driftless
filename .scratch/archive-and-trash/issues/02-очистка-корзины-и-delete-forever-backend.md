# 02 — Очистка корзины через 30 дней и Delete forever (backend)

Type: task
Status: open
Blocked by: 01
Source: [ADR-0011](../../../docs/adr/0011-document-archive-and-trash.md), решения 5 и 7;
решение владельца 1

## Суть

Документ, пролежавший в корзине (Trash) 30 дней, удаляется навсегда сам: процесс backend
раз в час удаляет такие строки. Владелец может удалить документ из корзины навсегда сразу —
маршрут `POST /documents/purge`. Ссылка доступа и участники уходят каскадом (ADR-0008,
решение 6). Frontend не меняется.

## Где в коде

- Новый пакет `backend/src/packages/documents/libs/packages/trash-purger/`
  (`trash-purger.package.ts`, barrel `trash-purger.ts`; устройство как у
  `backend/src/packages/collaboration/libs/packages/ticket-store/`): класс
  `DocumentTrashPurger` с `purgeExpired(now)`, `start()`, `stop()`; `now` и интервал
  передаются в конструктор, чтобы test не ждал часа. Пачки по 100 строк по индексу
  `(trashed_at)` из тикета 01, пока пачка полная.
- Константы рядом: интервал 1 час, размер пачки 100; срок — `DOCUMENT_TRASH_RETENTION_DAYS`
  из shared (тикет 01).
- `backend/src/packages/documents/document.repository.ts` — `deleteTrashedBefore(cutoff,
  limit)` и удаление по массиву id для purge (`DELETE … WHERE id = ANY(…) AND trashed_at IS
  NOT NULL`) внутри той же транзакции `SELECT … FOR UPDATE`, что у маршрутов тикета 01.
- `backend/src/packages/documents/document.service.ts` — `purge(ids, userId)`: всё или
  ничего, документ не в корзине — доменная ошибка → 409 `{ message: "Document is not in
  Trash" }` (`DocumentErrorMessage` в shared).
- `backend/src/packages/documents/document.controller.ts` — `POST /documents/purge`
  (`DocumentsApiPath.PURGE` в shared), тот же `bodyLimit` и схема тела, 204.
- `backend/src/packages/documents/documents.ts` — собрать и экспортировать purger.
- `backend/src/index.ts` — `start()` при запуске, `stop()` в `shutDown` рядом с
  `collaborationRooms.shutDown()`. `bun --hot` исполняет модуль заново: таймер прошлого
  исполнения нужно останавливать так же, как сегодня снимаются обработчики сигналов.
- `CLAUDE.md`: очистка, маршрут purge.

## Вопросы, которые надо решить

- Где держать ссылку на таймер, чтобы `bun --hot` не плодил таймеры: модульная переменная
  barrel `documents.ts` (модуль тоже исполняется заново) или `globalThis`. Проверить
  руками: правка файла при `dev` не даёт второго запуска в тот же час.
- Первый запуск сразу при старте или через минуту: старт под нагрузкой миграций в tests не
  должен удалять чужие строки `driftless_test` — tests создают свои документы с
  `trashed_at` в прошлом и проверяют только их; общий запуск при старте backend-тестов не
  происходит (tests не исполняют `index.ts`). Записать.
- Лог: `no-console` разрешает только `console.warn` / `console.error`; число удалённых
  строк не логировать или логировать как warn — решить.

## Тесты (сначала падают)

`bun test`, тестовая база, уборка по id.

- `purgeExpired(now)`: документ с `trashed_at` 31 день назад удалён, 29 дней — на месте,
  активный и архивный — на месте; его ссылка и участники удалены каскадом; 250 просроченных
  строк — удалены все (три пачки).
- `POST /documents/purge`: документ в корзине — 204, затем `GET /documents/:id` 404 и у
  владельца; не в корзине — 409, строка на месте; смесь с чужим id — 404, ничего не удалено;
  участник — 403; повторный purge того же id — 404 (строки нет).
- `restore` и очистка одновременно: после `restore` очистка с `now` +31 день документ не
  трогает.
- `start()` / `stop()`: с интервалом 10 ms и фальшивым `now` таймер вызывает очистку и
  перестаёт после `stop()`; таймер `unref`'нут (процесс test'а не висит).

## Проверка в браузере

Не нужна. На своём backend (свободный порт, своя база, в конце удалить): документ с
`trashed_at` выставленным в прошлое руками в `psql` пропадает после перезапуска backend;
приложить вывод `select count(*)` до и после.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Миграции нет (индекс — из тикета 01).
- `CLAUDE.md` описывает очистку и `POST /documents/purge`.
