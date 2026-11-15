# 04 — Умолчание «релевантность», фрагменты и подсветка на экране Documents (frontend/shared)

Type: task
Status: open 2026-11-15T00:00Z
Branch: full-text-search/04
Blocked by: 03
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Сделать `relevance-desc` порядком по умолчанию при заданном `q` и показать
фрагмент совпадения вместо `excerpt` в карточках и таблице. Переключение
умолчания (общий `getDefaultDocumentListSort` в `shared`) и экранные изменения
идут одним PR, чтобы ни одно слияние не оставило список по релевантности под
датовыми заголовками. Frontend выкатывается после backend.

## Срез работ

0. `shared`: `getDefaultDocumentListSort(scope, hasQuery)` возвращает
   `relevance-desc`, когда `q` задан (на любой вкладке; Trash с `q` тоже),
   иначе прежнее. Backend читает то же умолчание, так что `GET /documents?q=…`
   без `sort` теперь отдаёт порядок по релевантности; обновить тесты бэкенда,
   которые полагались на дату при `q`.
1. Схема списка берётся из `shared` (поле `snippet` из тикета 03);
   `getDocumentListItems` (`frontend/src/_pages/documents/libs/helpers/`) переносит
   `snippet` в элемент строки.
2. Компонент `SearchSnippet` (`_pages/documents/libs/components/search-snippet/`):
   по `{ text, matches }` рисует текст React-узлами с `<mark>` по диапазонам
   (без `dangerouslySetInnerHTML`), `line-clamp-2`, `foreground-600`; цвет `mark`
   из токенов (`highlight-yellow`, проверить контраст), в forced-colors
   `Mark`/`MarkText`. Скрин-ридер читает текст целиком.
3. `DocumentTile`: при `snippet !== null` вместо `excerpt`, иначе `excerpt`;
   плитка (140 px, две строки) не растёт. В таблице фрагмент второй строкой в
   ячейке названия, если это не ломает строку 40 px (52 px на Trash); иначе
   фрагмент только в карточках, а таблица остаётся прежней — выбор записать в PR
   и в CLAUDE.md.
4. Сортировка: `DOCUMENTS_SORTS` получает `relevance-desc` с подписью
   «Relevance»; в меню только при `q`, умолчание при `q`; `getDocumentsQuery`
   оставляет его только при `q`; `getDocumentsPath` опускает умолчание (при `q` —
   релевантность, без `q` — прежнее); `getDocumentsSort` (`documents-sort.helper.ts`)
   берёт умолчание с учётом `q`; подпись кнопки сортировки при порядке по
   релевантности — «Relevance». Заголовок карточного вида при этом порядке —
   «Best matches» (группы по дате выключены), в таблице `aria-sort` нет ни у
   одного столбца.
5. Recent-полоса уже скрыта при `q` (`isRecentStripShown`) — закрепить тестом.
   Пустое состояние, чип «Search: <q>» не меняются. Плейсхолдеры
   `DOCUMENTS_SEARCH_PLACEHOLDERS` уточнить, если ADR так решил.
6. Обновить CLAUDE.md (разделы Search и Sorting).

## Где в коде

- `shared/src/packages/documents/libs/helpers/get-default-document-list-sort/`
  и его тест; `backend/src/packages/documents/document.controller.ts` и
  `documents.test.ts` (умолчание при `q`).
- `frontend/src/_pages/documents/documents.tsx`,
  `libs/helpers/is-recent-strip-shown.helper.ts`, `libs/helpers/`
  (`getDocumentListItems`, `getDocumentsQuery`, `getDocumentsPath`,
  `getDocumentsSort`), `libs/constants/documents-search-placeholders.constant.ts`
  и константы сортировок (`DOCUMENTS_SORTS`, `DOCUMENTS_SORT_KEYS`).
- `libs/components/document-tile/`, `documents-table/`, `documents-table-row/`,
  `documents-sort-menu/`, `documents-header/`; новый `search-snippet/`.
- `documents.test.tsx` и тесты компонентов; `frontend/src/app/globals.css`
  при новом токене; `CLAUDE.md`.

## Тесты

Vitest (и `shared`/backend для п. 0): умолчание `getDefaultDocumentListSort`
с `q` и без; `GET /documents?q=…` без `sort` — по релевантности; экран без
датовых групп и с подписью «Relevance» при `q`; `SearchSnippet` по диапазонам (начало, конец, несколько, эмодзи,
`<script>` как текст); плитка с и без `snippet`; «Relevance» в меню только при
`q`; URL: умолчание не пишется, явный `sort=edited-desc` при `q` пишется,
`sort=relevance-desc` без `q` отбрасывается; Recent скрыта при `q`; клавиатура
меню; в новом коде нет `dangerouslySetInnerHTML`.

## Критерии приёмки

- [ ] При `q` без `sort` backend и экран используют `relevance-desc`; датовых групп нет ни в одном состоянии между PR.
  - evidence: test-run pass · `pnpm test` exit 0 (backend default-order test, screen test with q) · mac - · 8ce95feab018c99cd45c3a1dd3905eab26d1d0dd

- [ ] При `q` карточка (и строка таблицы, если принято) показывает фрагмент с подсветкой; без совпадения в тексте — `excerpt`.
  - evidence: test-run pass · `pnpm test` exit 0 (document-tile and search-snippet tests) · mac - · 8ce95feab018c99cd45c3a1dd3905eab26d1d0dd
- [ ] Разметка документа не исполняется; подсветка читаема (тема в проекте только светлая; forced-colors проверены).
  - evidence: test-run pass · `pnpm test` exit 0 (SearchSnippet markup-as-text test) · mac - · 8ce95feab018c99cd45c3a1dd3905eab26d1d0dd
- [ ] «Relevance» выбирается и снимается; URL корректен; прежние сортировки целы.
  - evidence: test-run pass · `pnpm test` exit 0 (sort menu, query and path helper tests) · mac - · 8ce95feab018c99cd45c3a1dd3905eab26d1d0dd
- [ ] Ничего не сдвигается при гидрации; плитка 140 px не растёт.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 8ce95feab018c99cd45c3a1dd3905eab26d1d0dd
