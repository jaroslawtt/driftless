# 01 — Архив и корзина: состояние, доступ, списки и маршруты (backend)

Type: task
Status: open
Blocked by: none
Source: [ADR-0011](../../../docs/adr/0011-document-archive-and-trash.md), решения
владельца 1–3

## Суть

Backend учится архивировать документ и перемещать его в корзину (Trash) и обратно.
Архивный документ пропадает из списков `owned` и `shared`, но открывается и правится.
Удалённый документ виден только владельцу и только для чтения: участникам он отвечает 404,
ticket совместной правки — 404 всем, открытые соединения закрываются кодом `4410`.
Очистка через 30 дней и Delete forever — тикет 02. Frontend не меняется, кроме сужения
типа вкладки и тестовых данных (ниже).

## Входит в PR тикета (сделано 2026-10-19)

- Сам эпик: ADR-0011 и тикеты 01–05.
- Исправление редактора: колонка текста в `DocumentWorkspace` получила `relative`.
  sr-only live region меню «/» позиционировался от `<body>` и стоял на полной высоте
  текста, поэтому страница была выше окна (1007px при окне 719px). При каретке внизу
  длинного документа прокручивалось само окно: верхняя панель уходила вверх, снизу
  появлялось пустое место. После правки высота страницы равна окну, проверено в Chrome
  на `/documents/<id>` и `/`; `gate.sh fast` зелёный (exit 0).

## Где в коде

- Миграция 0008 (после `backend/drizzle/0007_romantic_piledriver.sql`, только через
  `pnpm --filter @driftless/backend db:generate`): `archived_at timestamptz null`,
  `trashed_at timestamptz null`, частичный индекс `(trashed_at) where trashed_at is not
  null` — в `backend/src/packages/documents/document.model.ts`. Индекс
  `documents_owner_id_updated_at_index` не трогать (ADR-0011, решение 4).
- `backend/src/packages/documents/document.repository.ts`:
  - `accessibleBy` делится на условие чтения (владелец — в любом состоянии; участник — при
    `trashed_at IS NULL`) для `findAccessible` и условие работы (`trashed_at IS NULL` для
    всех) для `findAccessibleVersion` и `findAccessibleCollaborationState` (ADR-0011,
    решение 3);
  - `findOwnedPage` / `countOwned` и `findSharedPage` / `countShared` фильтруют по
    состоянию; новые `archived` (владелец, `updated_at desc, id desc`) и `trashed`
    (владелец, `trashed_at desc, id desc`); колонки списка добавляют `archivedAt`,
    `trashedAt`;
  - новый метод на массив id под `SELECT … FOR UPDATE` в транзакции, затем один `UPDATE`
    (`archive`, `unarchive`, `trash`, `restore`); `updated_at` и `version` не меняются.
- `backend/src/packages/documents/document.service.ts`: `findAll` со `scope` из четырёх
  значений; методы `archive`, `unarchive`, `trash`, `restore` (всё или ничего: 404 → 403 →
  409, ADR-0011, решение 5); `setLifecycleListener` и вызов `onDocumentsTrashed(ids)`
  после коммита `trash`.
- `backend/src/packages/documents/libs/interfaces/` — новый
  `document-lifecycle-listener.interface.ts` (`IDocumentLifecycleListener`), экспорт из
  `interfaces.ts` и из barrel `documents.ts`.
- `backend/src/packages/documents/libs/exceptions/` — доменная ошибка состояния
  (`DocumentInTrashError`); `DocumentForbiddenError` уже есть.
- `backend/src/packages/documents/document.controller.ts`: четыре маршрута
  `POST /documents/{archive,unarchive,trash,restore}`, `bodyLimit` 4 KiB (как
  `ROLE_BODY_MAX_BYTES` в `document-sharing.controller.ts`), 204; ошибки → `HttpError`
  404 / 403 / 409 / 422.
- `backend/src/packages/document-sharing/document-sharing.repository.ts`: `join` (SQL на
  :156–:185) — `trashed_at is null` в `INSERT … SELECT`; `findLinkDocument` — тоже.
- `backend/src/packages/collaboration/libs/packages/room-registry/room-registry.package.ts`:
  реестр реализует `IDocumentLifecycleListener`, `onDocumentsTrashed` закрывает комнаты
  через существующий `close(entry, CollaborationCloseCode.DOCUMENT_TRASHED)`.
  `backend/src/packages/collaboration/collaboration.ts` —
  `documentService.setLifecycleListener(collaborationRooms)`.
- Shared, `shared/src/packages/documents/libs/` (и
  `shared/src/packages/collaboration/` для кода закрытия):
  - `enums/document-list-scope.enum.ts` — `ARCHIVED: "archived"`, `TRASHED: "trashed"`;
  - `enums/documents-api-path.enum.ts` — `ARCHIVE`, `UNARCHIVE`, `TRASH`, `RESTORE`;
  - `enums/document-validation-rule.enum.ts` — `BULK_IDS_MAX: 50`;
  - `enums/document-error-message.enum.ts` — «Invalid document ids», «Document is in
    Trash»;
  - `validation-schemas/` — `documentBulkValidationSchema` (`z.strictObject({ ids })`,
    1–50 разных UUID); `archivedAt`, `trashedAt` (`z.iso.datetime().nullable()`) в
    `document-response.validation-schema.ts` и в элементе
    `document-list-response.validation-schema.ts`; типы DTO в `types/`;
  - `constants/` — `DOCUMENT_TRASH_RETENTION_DAYS = 30`;
  - `CollaborationCloseCode.DOCUMENT_TRASHED: 4410` с комментарием.
- Frontend, только чтобы typecheck и tests остались зелёными:
  `frontend/src/_pages/documents/libs/types/types.ts` — `DocumentsTab` сузить до
  `owned | shared` (`Extract<…>`); тестовые ответы `GET /documents/:id` и списков в
  `frontend/src/**/*.test.ts(x)` получают `archivedAt: null, trashedAt: null`.
- `docs/adr/0010-real-time-collaboration-crdt.md` не трогать (ADR неизменяем): код `4410`
  описан в ADR-0011, решение 6.
- `CLAUDE.md`: колонки, `scope`, маршруты, код `4410`, доступ к удалённому документу.

## Вопросы, которые надо решить

- Гонка `trash` и записи комнаты. `close` пишет правки после
  закрытия соединений; проверить test'ом, что последняя правка до `trash` есть в
  `content` после Restore.
- Гонка «upgrade прочитал доступ, `trash` закоммичен, затем `open`»: комната не откроется
  (`findAccessibleCollaborationState` не найдёт строку), соединение закроется `4404`.
  Если реестр уже держит открытую комнату этого документа — убедиться, что `join` к
  комнате, закрытой `onDocumentsTrashed`, невозможен (она удалена из `entries` в
  `forget`). Записать, какой код получает такое соединение.
- Повторный `trash` не продлевает срок: `UPDATE … SET trashed_at = coalesce(trashed_at,
  now())` или условие `trashed_at is null` — выбрать.
- Порядок проверок при смеси id (один чужой, один в корзине): 404 раньше 403 раньше 409 —
  записать и проверить test'ом.

## Тесты (сначала падают)

`bun test`, тестовая база, уборка по id.

- `documents.test.ts`:
  - `archive` → документ пропал из `scope=owned`, есть в `scope=archived`, у участника пропал
    из `scope=shared`; `GET /documents/:id` у владельца и участника — 200 с `archivedAt`;
    `unarchive` возвращает; `updated_at` и `version` не изменились;
  - `trash` → у владельца `GET /documents/:id` 200 с `trashedAt`, в `scope=trashed`, нет в
    `owned` и `archived`; у участника 404 с телом «Document not found»; `restore` — участник
    снова 200 с прежней ролью;
  - архивный документ в корзине и обратно — снова в `archived`;
  - всё или ничего: один чужой id среди своих — 404, ни одна строка не изменилась; участник —
    403; `archive` удалённого — 409; пустой массив, 51 id, повтор id, не UUID, лишнее поле —
    422; тело больше 4 KiB — 413; без сессии — 401;
  - повторный `trash` не меняет `trashed_at`;
  - `scope=archived` и `scope=trashed` — пагинация и `total`; `scope=other` — 422 как раньше.
- `document-sharing.test.ts`: `join` по ссылке удалённого документа — 404, строки участника
  нет; после `restore` — работает; маршруты владельца на удалённом документе — 404.
- `collaboration.test.ts`: ticket удалённого документа — 404 и владельцу; открытое
  соединение владельца и участника закрывается `4410` при `trash`; правка, сделанная до
  `trash`, записана; архив соединения не закрывает.
- `collaboration-room-registry.test.ts`: `onDocumentsTrashed` закрывает только комнаты
  названных документов.
- Shared: схема массива id, `archivedAt` / `trashedAt` в схемах ответа.

## Проверка в браузере

Не нужна: frontend не меняется. Маршруты прогнать `curl` на своём backend (свободный порт,
своя база, в конце удалить) и приложить ответы: archive → список, trash → 404 участника,
restore.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Миграция 0008 сгенерирована `db:generate` и закоммичена вместе с `meta`.
- Ни один запрос к документу не обходит условие доступа с учётом `trashed_at`.
- Порядок deploy записан: backend раньше frontend (схема ответа получила поля).
- `CLAUDE.md` описывает архив и корзину.
