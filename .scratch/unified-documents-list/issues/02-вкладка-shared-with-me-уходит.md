# 02 — Вкладка «Shared with me» уходит, «All documents» читает смешанный список (frontend)

Type: task
Status: done 2026-10-26T20:10Z
PR: #70
Blocked by: 01 — нужен список по умолчанию со своими и общими документами и поля `owner`,
`access` в строке
Source: [ADR-0013](../../../docs/adr/0013-unified-documents-list.md), решения 1, 3;
решение владельца 2026-10-26

## Суть

Экран Documents (`/`) перестаёт знать вкладку «Shared with me». Пункт уходит из боковой
панели, `/?tab=shared` открывает «All documents». Строки списка строятся одной функцией из
`owner` и `access` ответа (тикет 01): у чужой строки `sharing` заполнен, у своей — `null`.
Карточки уже рисуют `SharedByLabel` для `sharing !== null`
(`libs/components/recent-document-row/recent-document-row.tsx:51-58`), так что после
тикета общие документы видны в «Recently edited» с email и ролью. Аватар владельца,
колонка «Owner» — тикет 03; меню «…» и выбор у чужих строк — тикет 04. Backend не
меняется, `getSharedDocuments` и `scope=shared` пока остаются (их удаляет 05).

## Где в коде

Все пути — от `frontend/src/_pages/documents/`, если не сказано иначе.

- `libs/types/types.ts:24-29` — `DocumentsTab` перестаёт быть
  `ValueOf<typeof DocumentListScope>`: свой список (`as const`, тип выводится) из `owned`,
  `archived`, `trashed`, значения — по-прежнему `scope` `GET /documents`.
- `libs/helpers/get-documents-tab.helper.ts:4` — `TABS` из нового списка. Сегодня
  `shared` в нём есть, и `/?tab=shared` — настоящая вкладка; без правки старый адрес в
  «All documents» не превратится.
- `libs/constants/sidebar-nav.constant.ts:12` — пункт «Shared with me» удалить; комментарий
  `:3-9`.
- Записи `[DocumentListScope.SHARED]` в `Record<DocumentsTab, …>` уходят вместе с типом:
  `documents-tab-titles.constant.ts:8`, `documents-search-placeholders.constant.ts:8`,
  `documents-tab-actions.constant.ts:13`, `documents-columns.constant.ts:36-41`,
  `documents-sort-options.constant.ts:64`,
  `components/documents-selection-bar/documents-selection-bar.tsx:24`,
  `components/documents-empty-state/documents-empty-state.tsx:21-26`.
- `components/documents-filter/documents-filter.tsx:154-170` — поле «Owner» (только на
  `SHARED`) удалить; комментарий `:191`.
- `libs/helpers/get-documents-query.helper.ts` — `owner` больше не читается ни на одной
  вкладке (`DocumentsQuery`, `types.ts:35-38`, без `owner`).
- `libs/helpers/get-documents-path.helper.ts:36-37` — примеры `/?tab=shared` в комментарии;
  `owner` из порядка ключей.
- `libs/helpers/get-document-list-items.helper.ts:40-86` — одна функция:
  `sharing = access === "owner" ? null : { ownerEmail, ownerFullName, role }`;
  `getSharedDocumentListItems` удалить (и из `libs/helpers/helpers.ts:3`).
  `DocumentListItemSharing` (`types.ts:56-59`) получает имя владельца для тикета 03.
- `documents.tsx:55-92` `getDocumentList` — ветка `SHARED` (`:66-77`) уходит, один вызов
  `getDocuments`; комментарии `:55-58`, `:101-104`.
- `components/documents-empty-state/documents-empty-state.tsx:15-20` — текст пустого
  «All documents» («Documents you create show up here…») называет и общие документы;
  комментарий `:53-56`.
- `components/documents-sidebar/documents-sidebar.tsx:37-38` — комментарий про четыре
  вкладки.
- `frontend/src/_pages/document-editor/document-editor.tsx:70-73` — комментарий про
  «Recent» («a shared document open here is not among them»): теперь он среди них, если
  правился недавно.
- `CLAUDE.md`: абзац экрана Documents (вкладки, `?tab=shared`, «Shared with me», фильтр
  `owner`, «Search shared», empty state «Shared with me»).

## Решено при согласовании (2026-10-26)

- **`/?tab=shared` — «All documents» без redirect.** Довод: так уже читается любой
  неизвестный `tab` (`get-documents-tab.helper.ts:14-20`), отдельный код не нужен; адрес
  остаётся `/?tab=shared` до следующего перехода — это допустимо.
- **`owner` в адресе отбрасывается** на всех вкладках. Довод: фильтра по владельцу нет
  (решение владельца); сегодня он и так отбрасывается вне «Shared with me».
- **Поиск боковой панели** с плейсхолдером «Search» на «All documents» ищет и в общих
  документах; «Search shared» уходит. Довод: поиск ищет во вкладке на экране (ADR-0012,
  решение 6), а вкладка теперь включает общие.
- **«Recent» в редакторе включает общие документы**, логика добавления открытого документа
  сверху остаётся. Довод: «Recent» — недавно правленые документы, которые можно открыть;
  добавление сверху нужно любому документу старше пятого
  (`_pages/document-editor/libs/components/recent-documents-nav/recent-documents-nav.tsx:82-91`),
  а не только общему. Решение владельца, 2026-10-26: «Recent» показывает свои и общие
  документы.

## Вопросы, которые надо решить

- **Empty state «All documents»**: точный текст. Предлагаю «Documents you create or that
  others share with you show up here, the most recently edited first.»; «New document»
  остаётся.

## Решения

- **Текст пустого «All documents»** — «Documents you create or that others share with you show
  up here, the most recently edited first.», «New document» остаётся. Довод: предложенный
  вариант называет оба источника строк и не длиннее прежнего на строку.
- **Заголовок страницы `/?tab=shared` — «Syncpad»**, а не «All documents · Syncpad», как
  написано в «Тестах». Довод: у «All documents» заголовок «Syncpad» с первого дня
  (`generateDocumentsMetadata`, «as before»), а `/?tab=shared` — та же страница; разные
  заголовки у одного экрана путали бы вкладки браузера. Менять заголовок `/` — вне тикета.
- **`DocumentsTab` — из `DOCUMENTS_TABS`** (`libs/constants/documents-tabs.constant.ts`,
  `as const`), а не из `DocumentListScope`; `getDocumentsTab` берёт множество оттуда.
- **«Shared by» в таблице не переносится на «All documents»**: запись `SHARED` из
  `DOCUMENTS_TAB_COLUMNS` удалена, другие вкладки колонку не предлагают. Цена: до тикета 03
  таблица не показывает владельца общего документа (карточки показывают). Код колонки в
  `documents-table.tsx` / `documents-table-row.tsx` и имя `shared-by` в cookie оставлены —
  тикет 03 превращает их в «Owner»; тип колонок таблицы расширен до `DocumentsColumn`.
- **Меню «…» и панель выбора не тронуты** (тикет 04): общая строка «All documents» пока
  предлагает Archive / Move to Trash, backend отвечает 403 и тостом «Only the owner…».
- **`Owner` в фильтре** удалён вместе с полем `owner` у `Filters`; `DocumentsFilterPanel`
  больше не получает `tab`.

## Тесты (сначала падают)

vitest.

- `get-documents-tab.helper.test.ts`: `shared` — `owned`; `archived`, `trashed` — свои.
- `get-documents-query.helper.test.ts`: `owner=ada` отбрасывается на любой вкладке, включая
  `?tab=shared`.
- `get-documents-path.helper.test.ts`: примеры без `tab=shared` и без `owner`.
- `get-document-list-items` test: своя строка — `sharing: null`; чужая — email, имя, роль.
- `documents.test.tsx`: боковая панель без «Shared with me»; `/?tab=shared` рисует «All
  documents» и запрашивает `GET /documents` без `scope`; смешанный ответ рисует чужую
  карточку с «<email> · Can edit»; заголовок страницы «All documents · Syncpad».
- `documents-sort-menu.test.tsx`, `documents-columns-menu.test.tsx`: случаи вкладки
  `shared` удалить или перевести на `owned`.
- `frontend/src/libs/components/app-sidebar/app-sidebar.test.tsx:83-96` — случай с
  `tab=shared` и «Search shared» перевести на `archived` / «Search archive».
- `document-editor.test.tsx`: «Recent» с общим документом в ответе показывает его.

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце; две свои тестовые учётные записи,
одна расшарила другой документ по ссылке. Под второй: «All documents» показывает свой и
общий документ, общий с «<email> · Can view»; в боковой панели нет «Shared with me»;
`/?tab=shared` вручную — «All documents», без ошибок в консоли; поиск по названию общего
документа находит его; табличный вид и страницы работают; «Recent» в редакторе общего
документа.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Во frontend нет ни одной ссылки на вкладку `shared` и на поле «Owner»; `getSharedDocuments`
  ещё экспортируется, но не вызывается (`grep`).
- `CLAUDE.md` описывает экран без «Shared with me».
