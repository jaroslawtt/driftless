# 04 — Раздел «Spaces», экран пространства, папки и перенос документов (frontend)

Type: task
Status: done 2026-11-15T23:44Z
PR: #138
Branch: spaces/04
Blocked by: 02
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Владелец видит свои пространства и папки в боковой панели, открывает их как
список Documents с фильтром места, создаёт, переименовывает и удаляет их и
переносит документы. Неактивная кнопка «Move to space» начинает работать.
Тикету нужен только API тикета 02 (часть владельца), доступа пространства
ещё нет. Вид участника (чужие пространства только для чтения) и
предупреждение «перенос снимет доступ участников» — тикет 05, после 03.

## Срез работ

1. Серверные действия в новом `frontend/src/packages/spaces/` по образцу
   `requestDocumentLifecycle` / `requestDocumentSharing`: id проверены как
   UUID, тела и ответы — shared-схемами из `shared/src/packages/spaces/`,
   401 → `/session-expired?next=…`, отказы по `SpaceErrorCode` в причины;
   вызов, не дошедший до backend, — `unreachable`.
2. Раздел «Spaces» в `DocumentsSidebar` и в боковой панели редактора, под
   «Trash»: свои пространства (чужие добавляет тикет 05), раскрытие папок (кнопка с `aria-expanded`), текущее место отмечено
   `aria-current="page"`, «New space» для владельца. Данные — один запрос
   `GET /spaces` на отрисовку страницы.
3. Экран места: `/?space=<id>` и `/?space=<id>&folder=<id>` — тот же экран
   Documents на вкладке «All documents», заголовок — имя пространства или
   папки. `getDocumentsPath` и `getDocumentsQuery` получают `space` и
   `folder` в фиксированном порядке URL; фильтры, сортировка, `q`, вид и
   страницы сохраняют их; ссылки вкладок их сбрасывают. Пустое
   пространство — своё пустое состояние с «New document».
4. Управление (владелец): создать, переименовать, удалить пространство
   (`AlertDialog`; непустое — объяснение отказа 409), создать,
   переименовать, удалить папку (предупреждение: документы уйдут в корень).
5. Перенос: диалог «Move to…» (shadcn `Dialog`, список мест с поиском:
   «No space», пространства, их папки) из `INERT_ACTIONS` панели выбора
   («Move to space» перестаёт быть неактивной), из «…»-меню строки и
   плитки (`DocumentRowMenu`) и из `DocumentOptionsMenu` редактора. Один
   запрос на выбор, `router.refresh()` в переходе, тост с Undo (перенос
   обратно в прежние места), блокировка экрана на время запроса — как у
   действий архива (`DocumentActionsProvider`). Отказ 404 (чужое или
   удалённое место) — тост и обновление списка мест.
6. Место в интерфейсе: хлебные крошки редактора «Documents › Space ›
   Folder ›» (ссылки на экран места) и столбец таблицы «Space» в
   `DOCUMENTS_COLUMNS` (по умолчанию показан; старый cookie
   `documents-hidden-columns` читается как раньше).
7. `CLAUDE.md`: раздел о пространствах на экране Documents и в редакторе.

## Где в коде

- `frontend/src/_pages/documents/libs/components/documents-sidebar/documents-sidebar.tsx`,
  `frontend/src/_pages/documents/libs/constants/sidebar-nav.constant.ts`.
- `frontend/src/_pages/documents/libs/components/documents-selection-bar/documents-selection-bar.tsx`
  (`INERT_ACTIONS`), `document-row-menu/document-row-menu.tsx`,
  `document-actions-provider/`, `documents-header/`.
- `frontend/src/_pages/documents/libs/helpers/get-documents-path.helper.ts`,
  `get-documents-query.helper.ts`, `get-documents-search-parameters.helper.ts`.
- `frontend/src/_pages/documents/libs/constants/documents-columns.constant.ts`,
  `documents-table/`, `documents-table-row/`.
- `frontend/src/_pages/documents/documents.tsx`.
- `frontend/src/_pages/document-editor/libs/components/editor-top-bar/editor-top-bar.tsx`,
  `document-options-menu/document-options-menu.tsx`,
  `recent-documents-nav/recent-documents-nav.tsx`.
- `frontend/src/packages/documents/api/get-documents.ts` — ключи `space`, `folder`.
- новые `frontend/src/packages/spaces/`,
  `frontend/src/_pages/documents/libs/components/spaces-nav/`,
  `frontend/src/_pages/documents/libs/components/move-documents-dialog/`.
- `CLAUDE.md`.

## Тесты

vitest и Testing Library: раздел «Spaces» (свои пространства, раскрытие
папок, текущее место); путь и чтение запроса с `space`/`folder` (порядок
ключей, сброс ссылками вкладок, сохранение фильтрами); диалог переноса —
выбор, один запрос, Undo, блокировка во время запроса, отказ 404/403/409
как тост; удаление непустого пространства; столбец «Space» и старый
cookie; хлебные крошки редактора. Серверные действия — с подменой
`requestApi`.

## Критерии приёмки

- [x] «Move to space» в панели выбора переносит выбранные документы одним
      запросом; Undo возвращает их на прежние места.
  - evidence: test-run pass · `pnpm exec vitest run` exit 0 · mac - · 0ab9956dd03cb2ae4f9cc685c534da18223d271a
  - evidence: review pass · PR #138 · - - · ba7f237bf683575aea25080e68db4afcb859f289
- [x] Экран пространства и папки показывает только их документы; фильтры,
      сортировка и поиск работают внутри места.
  - evidence: test-run pass · `pnpm exec vitest run` exit 0 · mac - · 0ab9956dd03cb2ae4f9cc685c534da18223d271a
  - evidence: review pass · PR #138 · - - · ba7f237bf683575aea25080e68db4afcb859f289
- [x] Владелец создаёт, переименовывает и удаляет пространства и папки;
      отказ сервера показан, состояние не меняется.
  - evidence: test-run pass · `pnpm exec vitest run` exit 0 · mac - · 0ab9956dd03cb2ae4f9cc685c534da18223d271a
  - evidence: review pass · PR #138 · - - · ba7f237bf683575aea25080e68db4afcb859f289
- [x] Тикет вызывает только маршруты тикета 02 и не зависит от участников
      пространства (тикет 03).
  - evidence: test-run pass · `pnpm exec vitest run` exit 0 · mac - · 0ab9956dd03cb2ae4f9cc685c534da18223d271a
  - evidence: review pass · PR #138 · - - · ba7f237bf683575aea25080e68db4afcb859f289
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды выхода 0 записаны.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 0ab9956dd03cb2ae4f9cc685c534da18223d271a
  - evidence: review pass · PR #138 · - - · ba7f237bf683575aea25080e68db4afcb859f289
- [x] `CLAUDE.md` описывает новое поведение экрана и редактора.
  - evidence: commit pass · feat(spaces): tests, CLAUDE.md and ticket result for the Spaces UI (spaces/04) · - - · 0ab9956dd03cb2ae4f9cc685c534da18223d271a
  - evidence: review pass · PR #138 · - - · ba7f237bf683575aea25080e68db4afcb859f289

## Результат

Сделано: серверные действия `frontend/src/packages/spaces/`, раздел «Spaces»
(`SpacesNav`) на экране Documents и в редакторе, экран места
(`?space=&folder=`), управление пространствами и папками, диалог «Move to…»
(панель выбора, «…»-меню, меню редактора), Undo, блокировка экрана, столбец
«Space», хлебные крошки редактора, раздел в `CLAUDE.md`. Backend и shared не
менялись.

Решено без владельца — подтвердить:
- Общие части (диалог переноса, `get-move-places`, `get-document-place`,
  `get-move-messages`, `get-space-path`) лежат в `frontend/src/libs/`, а не в
  `_pages/documents`: их используют и экран Documents, и редактор.
- Управление пространствами и папками (создание, переименование, удаление) —
  в `SpacesNav` и на экране Documents; в редакторе раздел только навигация.
- «Move to…» в редакторе — только на странице сохранённого документа (у
  черновика его нет).
- После создания пространства или папки навигации нет: список обновляется.
- Диалог переноса закрывается при любом исходе запроса; отказ — тост.
- У документа вне пространства ячейка «Space» пуста.
- Место, которого у пользователя больше нет, — redirect на экран без него с
  остальным состоянием URL.
- Undo группирует документы по прежнему месту: смешанный выбор — несколько
  запросов.
- Столбец «Space» показан по умолчанию; старый cookie читается как раньше.

Проверка: `pnpm lint` 0, `pnpm typecheck` 0, `pnpm exec vitest run` 0.

Проверка (verify-04, PR #138, голова ba7f237): VERIFIED без замечаний.
Проверка в браузере исполнителя не прошла: профиль браузера Default не
разрешает ни одного адреса. Проверяющий поднял приложение на
127.0.0.1:3100/3101 с одноразовым пользователем и снял скриншоты (светлая
тема): раздел Spaces, экран пространства (карточки и таблица), диалог
«Move to…», тост с Undo, отказ удаления непустого пространства, хлебные
крошки редактора. Перенос трёх документов — один запрос; Undo вернул
документы из разных мест двумя запросами. Мутанты Undo и блокировки одного
запроса краснят тесты. Не проверено в браузере: диалоги создания,
переименования и удаления папки, строка не владельца, старый cookie столбцов.

gate: VERIFIED — PR #138, merge-коммит `800f2dd`.
