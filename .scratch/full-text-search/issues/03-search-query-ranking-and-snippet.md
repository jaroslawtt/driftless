# 03 — Запрос по полному тексту, релевантность и фрагмент (backend)

Type: task
Status: done 2026-11-15T12:53Z
PR: #114
Branch: full-text-search/03
Blocked by: 02
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Переписать условие `q` в `GET /documents` на полный текст, добавить порядок
`relevance-desc` (только явный порядок) и `snippet` в элементы списка. Общие контракты (`shared`)
меняются в этом же тикете.

## Срез работ

1. `shared`: `DocumentListSort.RELEVANCE_DESC = "relevance-desc"`
   (`DocumentListSortValue` выводится из enum; комментарий «восемь порядков»
   обновить); схема запроса: `relevance-desc` допустим только при `q`
   (`superRefine`, как `deleted-*` вне Trash). `getDefaultDocumentListSort` и
   умолчание при `q` НЕ меняются (это тикет 04: до него `q` без `sort` остаётся
   в порядке по дате правки, как сегодня); схема ответа: `snippet: { text: string, matches: [start, end][] } | null`
   в элементе списка (целые, `0 ≤ start < end ≤ text.length`, проверка в схеме).
2. Backend: разбор `q` в `tsquery` (`libs/helpers/`, чистая функция): слова
   Unicode (`\p{L}\p{N}`), максимум 10, каждое как `'слово':*`, соединение `&`;
   пользовательский текст не попадает в `tsquery` как оператор. Условие:
   `search_vector @@ query OR title ILIKE … OR excerpt ILIKE …` (прежняя ветка
   `containing(q)` остаётся). Без слов (`"++"`) — только `ILIKE`.
3. Порядок: при `relevance-desc` — `ts_rank_cd(search_vector, query) desc,
updated_at desc, id desc`; остальные порядки без изменений; пагинация,
   `total`, `unfilteredTotal` и REPEATABLE READ как сейчас.
4. Фрагмент: после выборки страницы второй запрос по `id` страницы в той же
   транзакции считает `ts_headline('simple', search_text, query, 'StartSel=…,
StopSel=…, MaxFragments=1, MinWords=…, MaxWords=…')` с метками
   `U+E000/U+E001`; helper разбирает метки в `{ text, matches }` (UTF-16, метки
   удаляются); `null`, если совпадений в тексте нет, `q` не задан или текст пуст.
   Список без `q` второго запроса не делает.
5. Второй запрос берёт только `id` уже отобранной по доступу страницы; в
   `scope=trashed` и `archived` правила прежние, участник Trash не видит.
6. Обновить CLAUDE.md: `relevance-desc` (явный, умолчание прежнее), `snippet`, пределы;
   комментарий в `listFiltersOf` о триграммных индексах.

## Где в коде

- `shared/src/packages/documents/libs/enums/` (`DocumentListSort`),
  `libs/types/document-list-sort-value.type.ts`,
  `libs/validation-schemas/document-list-query.validation-schema.ts` и
  `document-list-response.validation-schema.ts`, `documents.ts` (экспорты).
- `backend/src/packages/documents/document.repository.ts` (`listFiltersOf`,
  выборки страницы), `document.service.ts` (транзакция списка),
  `document.controller.ts`, `libs/types/document-list-filters.type.ts`,
  `document-summary-object.type.ts`; новые helpers в `libs/helpers/`.
- Тесты: `documents.test.ts`, `shared/src/packages/documents/document-filters.test.ts`,
  `unified-documents-list.test.ts`; `CLAUDE.md`.

## Тесты

`shared`: схема запроса (relevance без `q` — 422, с `q` ок), умолчание без `sort` прежнее (`edited-desc`) и при `q`, схема
ответа (диапазоны вне текста отклоняются). Backend на `driftless_test`: слово из
середины документа; префикс; подстрока по старому `ILIKE`; символы `%`, `_`,
`'`, `&`, `:`, `|`, `!`, `(` в `q` не дают 500; заголовок выше текста;
детерминизм при равном ранге; страницы без дублей; `total`/`unfilteredTotal`;
чужой документ, Trash для участника, архив и версия истории не находятся и не
дают фрагмент; `<script>` документа приходит обычным текстом; Юникод
(украинский, эмодзи) — смещения верны. Прежние тесты `q` зелёные.

## Критерии приёмки

- [x] `q` находит слова по всему тексту; прежние совпадения не пропали.
  - evidence: review pass · PR #114 · - - · 61c4180d975c9fa4a9d571e90171eeb285ce2cdb
- [x] `relevance-desc` доступен явным `sort` при `q`, 422 без `q`; умолчание при `q` не изменилось; порядок и страницы стабильны.
  - evidence: review pass · PR #114 · - - · 61c4180d975c9fa4a9d571e90171eeb285ce2cdb
- [x] `snippet` верен для Юникода, без HTML и меток, считается только для страницы.
  - evidence: review pass · PR #114 · - - · 61c4180d975c9fa4a9d571e90171eeb285ce2cdb
- [x] Ответ не раскрывает текст недоступных документов.
  - evidence: review pass · PR #114 · - - · 61c4180d975c9fa4a9d571e90171eeb285ce2cdb
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода.
  - evidence: review pass · PR #114 · - - · 61c4180d975c9fa4a9d571e90171eeb285ce2cdb

## Результат

- `shared`: `DocumentListSort.RELEVANCE_DESC`, правило `superRefine` (без `q` — 422), `snippet` в элементе списка (`documentSnippet`, диапазоны проверяются схемой); умолчание сортировки не менялось.
- `backend`: `getSearchTsquery`, `parseSnippet`, условие `q` (вектор OR `ILIKE`), порядок `relevance-desc`, второй запрос `findSnippetHeadlines` только для id страницы в той же транзакции.
- Решение 7 ADR выполнено: `findSnippetHeadlines` считает `ts_headline` по `search_text` без заголовка, с которого он начинается (`starts_with(search_text, title)`; без заголовка title = «Untitled», ничего не срезается), поэтому совпадение только в заголовке (или в excerpt / только `ILIKE`) даёт `snippet: null`, строка показывает excerpt. Ограничение: заголовок, не являющийся первым блоком, не срезается. Слово в `q` — префикс: `100%` теперь находит и «1000» (старые тесты `q` поправлены на это).
- `frontend`: только типы и фикстуры (`snippet: null`, ключ `relevance` в таблицах сортировки без элементов управления); экран — тикет 04.
- Бюджет `ts_headline` (решение 7, N символов) не вводился: замера на 24 длинных документах не делали.

Проверка волны (PR #114, глубина low): раунд 1 — REJECTED (фрагмент при совпадении только в заголовке, против решения 7 ADR-0018), одна доработка; раунд 2 — VERIFIED.
Долги (не блокируют):
- [low] Заголовок срезается из текста фрагмента, только если `search_text` с него начинается: у документа, где первый заголовок идёт после абзаца или списка (созданного через API), совпадение только в заголовке ещё даёт фрагмент (`document.repository.ts`, `SNIPPET_BODY`).
- [low] Заголовок длиннее предела заголовка обрезан в `title`, и его хвост остаётся в тексте фрагмента.
- [low] Бюджет `ts_headline` (первые N символов, N = 50 000) не введён и не измерен на 24 длинных документах; ADR вводит обрезку только при нарушении бюджета (замер ADR: 303 мс).
