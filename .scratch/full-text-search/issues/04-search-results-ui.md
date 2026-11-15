# 04 — Фрагменты и подсветка на экране Documents (frontend)

Type: task
Status: open 2026-11-15T00:00Z
Branch: full-text-search/04
Blocked by: 03
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Показать фрагмент совпадения вместо `excerpt` в карточках и таблице при заданном
`q`, добавить «Relevance» в сортировку. Frontend выкатывается после backend.

## Срез работ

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
   релевантность, без `q` — прежнее). Заголовок карточного вида при этом порядке —
   «Best matches» (группы по дате выключены), в таблице `aria-sort` нет ни у
   одного столбца.
5. Recent-полоса уже скрыта при `q` (`isRecentStripShown`) — закрепить тестом.
   Пустое состояние, чип «Search: <q>» не меняются. Плейсхолдеры
   `DOCUMENTS_SEARCH_PLACEHOLDERS` уточнить, если ADR так решил.
6. Обновить CLAUDE.md (разделы Search и Sorting).

## Где в коде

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

Vitest: `SearchSnippet` по диапазонам (начало, конец, несколько, эмодзи,
`<script>` как текст); плитка с и без `snippet`; «Relevance» в меню только при
`q`; URL: умолчание не пишется, явный `sort=edited-desc` при `q` пишется,
`sort=relevance-desc` без `q` отбрасывается; Recent скрыта при `q`; клавиатура
меню; в новом коде нет `dangerouslySetInnerHTML`.

## Критерии приёмки

- [ ] При `q` карточка (и строка таблицы, если принято) показывает фрагмент с подсветкой; без совпадения в тексте — `excerpt`.
- [ ] Разметка документа не исполняется; подсветка читаема (тема в проекте только светлая; forced-colors проверены).
- [ ] «Relevance» выбирается и снимается; URL корректен; прежние сортировки целы.
- [ ] Ничего не сдвигается при гидрации; плитка 140 px не растёт.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода.
