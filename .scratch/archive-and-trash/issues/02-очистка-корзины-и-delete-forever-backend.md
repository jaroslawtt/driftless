# 02 — Очистка корзины через 30 дней и Delete forever (backend)

Type: task
Status: claimed — 2026-10-19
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

## Решения

Записаны при реализации, 2026-10-19.

1. **Ссылка на purger под `bun --hot` — в `globalThis`, а не в модульной переменной.** `bun
   --hot` исполняет модули заново, модульная переменная barrel `documents.ts` начинается с
   нуля, а таймер прошлого исполнения продолжает идти. `src/index.ts` кладёт purger в
   `globalThis` под `Symbol.for("driftless.documentTrashPurger")`; при следующем исполнении
   `startTrashPurger({ previous, purger })` останавливает прошлый purger и запускает новый с
   оставшейся до его следующего запуска задержкой (`getNextRunDelay`). Прошлый purger узнаётся
   по форме (`stop` и `getNextRunDelay` — функции), а не через `instanceof`: после перезагрузки
   класс другой. Проверено руками на своём backend (порт 3197, своя база, потом удалена): три
   правки `index.ts` при `bun run --hot` — строка, просроченная после старта, на месте; с
   простым `documentTrashPurger.start()` вместо `startTrashPurger` одна правка её удаляет.
2. **Первый запуск — сразу при старте процесса**, как в решении 7 ADR-0011: перезапущенный
   процесс чистит то, что истекло, пока он стоял. Перезагрузка `bun --hot` не считается
   стартом (решение 1). Тесты `index.ts` не исполняют, поэтому сам по себе purger в
   `driftless_test` не запускается. Тесты purger'а берут настоящие часы: `now` в будущем
   удалил бы строки корзины тестов других worktree в общей базе.
3. **Таймер — цепочка `setTimeout`, а не `setInterval`.** Следующий запуск ставится, когда
   кончился предыдущий, поэтому запуски не перекрываются (с интервалом 10 ms в тесте
   `setInterval` наложил бы их). Таймер `unref()`. Точность прежняя: от 30 дней до 30 дней и
   часа плюс время запуска.
4. **Лог.** Успешный запуск ничего не пишет: удаление по сроку — обычная работа, `console.warn`
   раз в час был бы ложной тревогой. `purgeExpired` возвращает число удалённых строк (для
   тестов). Ошибка запуска — `console.error` с `toSafeLogEntry`, следующий запуск через час.
5. **Условие срока стоит и на `DELETE`, не только в подзапросе пачки.** `DELETE … WHERE
   trashed_at < cutoff AND id IN (SELECT id … WHERE trashed_at < cutoff ORDER BY trashed_at
   LIMIT 100)`. Если restore держит строку, `DELETE` ждёт её, а потом PostgreSQL перепроверяет
   условие самого `DELETE` на новой версии строки; ответ подзапроса он не пересчитывает. Без
   условия снаружи восстановленный в эту секунду документ удалялся — test «a restored document
   is not purged … while the run waits for its row» падает на такой мутации. Строка, отпавшая
   при перепроверке, делает пачку неполной, и запуск кончается раньше; остаток уйдёт через час.
6. **Purge не сообщает комнатам.** У документа в корзине комнаты нет: она закрыта при `trash`
   (`onDocumentsTrashed`), новую не откроет `findAccessibleCollaborationState`
   (`trashed_at is null`). Если комната всё же осталась (слушатель упал после `trash`), её
   следующая запись не найдёт строку и закроет всех с `4404` — так уже устроен реестр. Новый
   метод слушателя потребовал бы правки пакета collaboration вне следа тикета.
7. **Порядок отказов purge** — общий с остальными маршрутами (`lockOwned` в сервисе: 404, затем
   403), потом 409 `{ message: "Document is not in Trash" }`. `deleteTrashed` в той же
   транзакции ещё раз ограничен владельцем и `trashed_at is not null`; оба условия проверены
   тестом репозитория и мутацией.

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
