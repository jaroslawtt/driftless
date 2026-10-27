# 05 — Удаление `scope=shared`, фильтра `owner` и мёртвого кода; `CLAUDE.md` (backend + shared + frontend)

Type: task
Status: done 2026-10-27T00:17Z
PR: #74
Blocked by: 02 — frontend перестаёт вызывать `scope=shared` и читать `owner`; 04 — чтобы
сверка `CLAUDE.md` шла по законченному интерфейсу
Source: [ADR-0013](../../../docs/adr/0013-unified-documents-list.md), решения 6, 8

## Суть

После тикетов 01–04 `scope=shared` и параметр `owner` никто не вызывает. Тикет удаляет их
из shared, backend и frontend: `DocumentListScope.SHARED`, межключевое правило «`owner`
только с `scope=shared`», `findSharedPage` / `countShared`, `sharedListFiltersOf`, схему
и типы общего списка, `getSharedDocuments`. После тикета `scope=shared` — 422 «Invalid
list query» (неизвестное значение), `owner=…` молча игнорируется (схема запроса —
`z.object`, неизвестный ключ отбрасывается). Значение `scope=owned` переименовывается в
`scope=all`, и `scope=owned` тоже становится 422 (решение владельца). Последний шаг эпика — сверка `CLAUDE.md` и
`HANDOFF.md` со всем сделанным.

## Где в коде

- `shared/src/packages/documents/libs/enums/document-list-scope.enum.ts:5-10` — убрать
  `SHARED`, `OWNED: "owned"` → `ALL: "all"`; комментарий `:1-4`. Все использования
  `DocumentListScope.OWNED` в backend, shared и frontend — на `ALL` (`grep`).
- `shared/src/packages/documents/libs/validation-schemas/document-list-query.validation-schema.ts:57`
  (`owner`) и `:61-69` (правило `owner` → `shared`) — удалить; `superRefine` остаётся
  для `deleted-*`.
- `shared/src/packages/documents/libs/validation-schemas/document-list-response.validation-schema.ts:38-50`
  — `documentSharedSummary`, `documentSharedListResponse`; их типы в
  `libs/types/document-list-response-dto.type.ts:13-20`, `libs/types/types.ts:20-21`,
  `documents.ts:51-52`; экспорт в `shared/src/index.ts:76-78`.
- `shared/src/packages/documents/libs/enums/document-error-message.enum.ts:17-22` —
  комментарий `INVALID_QUERY` без «`owner` without `scope=shared`».
- `backend/src/packages/documents/document.repository.ts:201-214` `sharedListFiltersOf`,
  `:553-616` `findSharedPage` / `countShared`; тип `DocumentListFilters` с `owner`;
  `OwnedDocumentListScope` (если после удаления `SHARED` он равен всему
  `DocumentListScope`, слить).
- `backend/src/packages/documents/document.service.ts:50` (`"countShared"` в типе
  зависимостей), `:135-145` `toDocumentSharedSummary`, `:328-359` ветка `SHARED`;
  возвращаемый тип `findAll` без `DocumentSharedListResponseDto`.
- `frontend/src/packages/documents/api/get-documents.ts:7-8`, `:15-37`, `:107-121` —
  `getSharedDocuments`, `OwnListQuery` / `OwnListScope` (после удаления `SHARED` — просто
  `ListQuery` / `ListScope`), `owner` в `FILTER_KEYS` (`:25-31`); `api/api.ts:2`.
- `frontend/src/_pages/document-editor/libs/constants/share-role-options.constant.ts:4` —
  комментарий «the names the Shared with me list uses».
- Тесты: `backend/src/packages/documents/documents.test.ts:1499` (`owner` на
  `scope=shared`), `:1702` (повтор `owner`); `backend/src/packages/document-sharing/document-sharing.test.ts:360-472`
  (`describe("GET /documents?scope=")`); `shared/src/packages/documents/document-filters.test.ts`
  (два места со `scope=shared`); `frontend/src/packages/documents/api/get-documents.test.ts`
  (девять мест).
- `CLAUDE.md` — сверка целиком: вкладки, `scope`, `owner`, `DocumentListScope`,
  `getSharedDocuments`, «Shared with me», «Shared by», «Search shared», порядок deploy,
  ADR-0013 в описании экрана и `GET /documents`.
- `HANDOFF.md` — раздел «Сейчас в работе» (строка про «Shared with me» — `/?tab=shared`),
  эпик `unified-documents-list` закрыт.

## Решено при согласовании (2026-10-26)

- **Параметр `owner` удаляется вместе со `scope=shared`.** Довод: без вкладки фильтровать по
  владельцу негде, а владелец решил не делать фильтра (ADR-0013, решение 6).
- **`scope=shared` после удаления — 422, а не «All documents».** Довод: frontend его больше не
  шлёт; молчаливая подмена списка скрыла бы ошибку клиента.
- **`owner=…` после удаления игнорируется, не 422.** Довод: так схема ведёт себя с любым
  неизвестным ключом; делать `owner` особым — код ради ключа, которого нет.
- **ADR-0008 и ADR-0012 не правятся.** Довод: ADR записывает решение на свою дату;
  ADR-0013 говорит, что заменяет.

- **`scope=owned` переименовывается в `scope=all`; `scope=owned` после тикета — 422**
  (решение владельца, 2026-10-26). Константа `DocumentListScope.ALL`, значение `all`. Довод:
  значение по умолчанию теперь значит «свои и общие активные», имя `owned` неверно.
  Frontend без `scope` его не шлёт, а для вкладки по умолчанию `?tab=` в адресе нет, так
  что адреса пользователя не меняются. Значения `DocumentsTab` на frontend
  (`frontend/src/_pages/documents/libs/types/types.ts`, свой список с тикета 02) и ключи
  `Record<DocumentsTab, …>` переходят на `all`; `/?tab=owned` после этого — неизвестная
  вкладка, то есть та же «All documents».

## Вопросы, которые надо решить

- **`OwnedDocumentListScope`** в backend — после удаления `SHARED` совпадёт с
  `DocumentListScope`; слить типы или оставить ради читаемости. Решает реализация.

## Решения

- **`OwnedDocumentListScope` слит с `DocumentListScopeValue` (shared).** После удаления
  `SHARED` типы совпали; файл типа и `DocumentSharedSummaryObject` удалены,
  `OWNED_LIST_STATE` переименован в `LIST_STATE`. Имена `findOwnedPage` / `countOwned`
  оставлены: переименование задело бы тесты вне тикета.
- **`requestDocumentList` влит в `getDocuments`.** У обобщённой функции остался один
  вызов и одна схема.
- **`HANDOFF.md` и статус ADR-0013 не правятся в этом тикете.** Бриф оркестратора: их
  правит документный PR волны, исполнитель не трогает файл состояния и ADR.
- **Мёртвые ветки `scope === "shared"` в заглушке backend `documents.test.tsx`
  оставлены** (файл вне «Где в коде»): экран этот `scope` не шлёт, комментарий заглушки
  переписан.

## Тесты (сначала падают)

`bun test` (backend) и vitest (shared, frontend).

- shared, схема запроса: `scope=shared` и `scope=owned` — отказ; `scope=all` — принят; `owner=ada` — ключа нет в результате;
  `sort=deleted-desc` без `scope=trashed` — по-прежнему отказ.
- `documents.test.ts`: `GET /documents?scope=shared` и `?scope=owned` — 422 «Invalid list
  query»; `?scope=all` — тот же список, что без `scope`;
  `?owner=ada` — 200, список не сужен; повтор `owner` — 200 (ключ не из схемы).
- `document-sharing.test.ts`: случаи `scope=shared` переписаны на список по умолчанию
  (общий документ есть с ролью) или удалены, если тикет 01 их уже покрыл.
- `get-documents.test.ts`: `getSharedDocuments` нет; `getDocuments` не шлёт `owner`.
- `grep -rn "SHARED\|scope=shared\|getSharedDocuments\|sharedListFiltersOf" backend/src
shared/src frontend/src` — пусто (кроме переменных тестов, не связанных со списком, как
  `SHARED` в `share-dialog.test.tsx:81`).

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце; две свои тестовые учётные записи.
Прогон сценариев тикетов 02–04 ещё раз: «All documents» со своими и общими, поиск,
фильтры, сортировка, таблица со страницами, «Owner», действия только над своими;
`/?tab=shared` и `/?owner=x` — «All documents» без ошибок в консоли. `curl` на
`GET /documents?scope=shared` — 422, ответ приложить.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- `grep` из раздела тестов пуст.
- `scope=owned` — 422, `scope=all` и отсутствие `scope` — список по умолчанию; `grep -rn
"DocumentListScope.OWNED\|scope=owned"` пуст.
- `CLAUDE.md` не упоминает «Shared with me», `scope=shared`, `scope=owned` и фильтр `owner`, кроме ссылки на
  ADR-0013 как на причину удаления.
- `HANDOFF.md` переписан: эпик закрыт, ADR-0013 принят (статус в ADR — «принято» с датой).
