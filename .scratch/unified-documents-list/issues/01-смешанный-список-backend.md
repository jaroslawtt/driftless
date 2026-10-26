# 01 — Свои и общие документы в одном `GET /documents`, владелец и роль в каждой строке (backend + shared)

Type: task
Status: open
Blocked by: none
Source: [ADR-0013](../../../docs/adr/0013-unified-documents-list.md), решения 1, 2, 7, 8;
решение владельца 2026-10-26

## Суть

`GET /documents` без `scope` (и с `scope=owned`) начинает отдавать активные документы, где
пользователь владелец **или участник** (`document_members`), одним списком: те же
страницы, `total`, `unfilteredTotal`, фильтры `edited`, `title`, `q` и все значения
`sort`. Каждая строка любого `scope` получает `owner: { email, fullName }` и `access`
(`"owner" | "editor" | "viewer"`). `scope=shared`, `scope=archived`, `scope=trashed` и
фильтр `owner` работают как раньше: frontend всё ещё вызывает `scope=shared` до тикета 02,
а удаляет его тикет 05. Frontend не меняется, кроме фикстур ответов списка в его тестах
(новые поля обязательны в схеме shared, которую frontend читает).

Тикет включает проверку плана запроса `EXPLAIN ANALYZE` на таблице в 100 000 строк и
строку решения: одно условие «владелец или участник» или `UNION ALL` двух ветвей.

## Где в коде

- `shared/src/packages/documents/libs/validation-schemas/document-list-response.validation-schema.ts:6-18`
  — `documentSummary` получает `owner: z.object({ email, fullName })` и
  `access: z.enum(DocumentAccess)`; `:40-43` `documentSharedSummary` перестаёт
  переопределять `owner` (иначе у общего списка не будет `fullName`) — становится тем же
  `documentSummary` до удаления в тикете 05. Схемы остаются `z.object` (не strict):
  старый frontend лишние поля отбрасывает.
- `shared/src/packages/documents/libs/enums/document-access.enum.ts` — уже есть, взять
  оттуда; `document-list-scope.enum.ts` — поправить комментарий: `owned` теперь «свои и
  общие активные».
- `shared/src/packages/documents/libs/types/document-list-response-dto.type.ts` — типы
  выводятся из схем, отдельной правки не нужно; проверить, что `DocumentSummaryDto` с
  новыми полями не ломает `frontend/src/_pages/document-editor/document-editor.tsx:44-55`
  (берёт только `id`, `title` и даты).
- `backend/src/packages/documents/document.repository.ts`:
  - `:108-115` `OWNED_LIST_STATE` — у `owned` условие доступа меняется, у `archived` и
    `trashed` нет; ключ `owned` вынести в отдельную ветку или передавать условие доступа
    отдельно от состояния — решить по коду;
  - `:497-523` `findOwnedPage`, `:529-551` `countOwned` — для `owned`: `left join
    document_members` по `(document_id, user_id)` (уже есть `membershipOf`, `:218-223`),
    `inner join users` владельца, условие «`owner_id = user` или строка участника есть»,
    `access` через `accessOf` (`:227-229`); для `archived` / `trashed` — тот же `select`
    с `owner` и `access = 'owner'`, чтобы строка была одной формы;
  - `:560-591` `findSharedPage` — добавить `ownerFullName` (`userModel.fullName`);
  - `:154-158` `listOrderOf` и `:134-152` `LIST_ORDER` — без изменений, но порядок теперь
    идёт по смешанному множеству; `title-*` с `collate "und-x-icu"` — проверить тестом на
    своих и чужих названиях вперемешку.
- `backend/src/packages/documents/document.service.ts:118-145` `toDocumentSummary` /
  `toDocumentSharedSummary` — строка получает `owner` и `access`; `:309-391` `findAll` —
  ветка `owned` возвращает строки нового вида, возвращаемый тип — один
  `DocumentListResponseDto`.
- `backend/src/packages/document-sharing/document-member.model.ts:40` — индекс
  `(user_id)`; новый индекс не нужен, если план хороший (решение ниже).
- Фикстуры ответов списка во frontend: `frontend/src/packages/documents/api/get-documents.test.ts`,
  `frontend/src/_pages/documents/documents.test.tsx`, `documents-table.test.tsx`,
  `frontend/src/_pages/document-editor/document-editor.test.tsx` — добавить `owner` и
  `access`.
- `CLAUDE.md`: абзац про `GET /documents` («by default the caller's active documents»,
  форма строки).

## Решено при согласовании (2026-10-26)

- **`owned` по умолчанию = свои и общие активные**; новое значение `scope` не вводится.
  Довод: frontend по умолчанию `scope` не шлёт
  (`frontend/src/packages/documents/api/get-documents.ts:48`), второе значение ничего не
  защищает.
- **`scope=shared` и `owner` не трогаются** до тикета 05. Довод: frontend `main` вызывает их
  до тикета 02, и `main` между merge'ами должен работать.
- **`owner` и `access` — в строках всех `scope`**, в том числе `archived` и `trashed`.
  Довод: одна схема строки и одна функция на frontend; цена — поиск по первичному ключу
  `users` на строку.
- **`owner.fullName` в ответе**. Довод: инициалы аватара из email не угадать; имя владельца
  участники и так видят в присутствии (ADR-0010, решение 14).
- **Схемы ответа остаются `z.object`**. Довод: проверено, они не strict
  (`document-list-response.validation-schema.ts:6`, `:33`, `:47`), лишние поля старый
  frontend отбрасывает.
- **`total` — сумма двух непересекающихся множеств**. Довод: владелец никогда не строка
  `document_members` (ADR-0008); тест это закрепляет.
- **`UNION ALL` — только если план плохой**: полный проход по таблице или страница дольше
  10 ms на 100 000 строк. Довод: одно условие проще читать и сопровождать.

## Вопросы, которые надо решить

- **Форма запроса** — `(owner_id = $u OR exists (select 1 from document_members …))`,
  `left join` с `OR`, или `UNION ALL`. Решает `EXPLAIN ANALYZE`, записать в «Решения».
- **`count` для `unfilteredTotal`** — один `count` по смешанному условию или сумма
  `countOwned` + `countMember`. Склоняюсь к сумме: каждый `count` идёт по своему индексу.

## Тесты (сначала падают)

`bun test` (backend, `driftless_test`) и vitest (shared).

- shared, схема ответа: строка без `owner` или `access` — отказ; `access` из
  `DocumentAccess`; лишнее поле не ломает разбор.
- `document-sharing.test.ts:459` («owned and no scope: the caller's own documents, as
  before») переписывается: без `scope` — свои и общие активные; чужой архивный документ, где
  пользователь участник, и чужой в Trash — нет; документ, где пользователь не участник, —
  нет.
- `documents.test.ts`, `GET /documents`:
  - своя строка — `access: "owner"`, `owner` — сам пользователь; чужая — роль участника и
    email с `fullName` владельца;
  - каждое значение `sort` (кроме `deleted-*`) на смеси своих и чужих документов, включая
    равный `updated_at` у своего и чужого (порядок по `id`); `title-asc` на «Zebra» (свой),
    «Éclair» (чужой), «apple», «Eagle»;
  - `edited`, `title`, `q` находят и чужие строки; `total` и страницы согласны
    (`pageSize=1`); `unfilteredTotal` с фильтром и без;
  - `scope=archived` и `scope=trashed` не показывают чужих документов, строки с
    `access: "owner"`;
  - `scope=shared` и `owner` отвечают, как раньше (плюс `fullName`).
- Участник, которого удалили (`DELETE /documents/:id/members/:userId`), больше не видит
  документ в списке по умолчанию.

## Проверка в браузере

Не нужна: интерфейс не меняется. Вместо неё:

- `curl` к своему backend на свободном порту поверх `driftless_test`, две свои тестовые
  учётные записи, документ второй расшарен первой по ссылке: `GET /documents` первой
  показывает оба документа с `access`; ответ приложить; учётные записи удалить в конце.
- `EXPLAIN (ANALYZE, BUFFERS)` на `driftless_test` в транзакции с `ROLLBACK`: 100 000 строк
  `documents`, пользователь с 2000 своих документов и 500 членствами; запросы
  `edited-desc` (страница 1 и страница 50), `title-asc`, `q=roadmap`; и в generic plan
  (`plan_cache_mode = force_generic_plan`), как в тикете document-filters/01. План и время
  — в «Решения», с выбором формы запроса.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Список по умолчанию содержит свои и общие активные документы, каждая строка любого
  `scope` — с `owner` и `access`.
- `scope=shared`, `owner`, `archived`, `trashed` отвечают, как раньше.
- План запроса и выбор формы записаны в «Решения».
- `CLAUDE.md` описывает новую форму строки и состав списка по умолчанию.
