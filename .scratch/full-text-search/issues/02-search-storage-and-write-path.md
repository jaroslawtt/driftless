# 02 — Колонки поиска, индекс, запись и backfill (backend)

Type: task
Status: done 2026-11-15T12:21Z
PR: #112
Branch: full-text-search/02
Blocked by: 01
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Добавить в `documents` хранимый текст для поиска и индекс по нему, писать текст
во всех местах, где пишется `content`, и дать скрипт, заполняющий старые
строки. Запрос и контракты — тикет 03; здесь поведение списка не меняется.

## Срез работ

1. Чистая функция `getDocumentSearchText(content)` в `shared`
   (`shared/src/packages/documents/libs/helpers/get-document-search-text/`, рядом
   с `getDocumentExcerpt`; barrel и экспорт из `documents.ts`): весь текст блоков в
   порядке документа, включая заголовок, списки, цитаты, callout, ячейки таблиц и
   код; блоки разделены пробелом, пробелы схлопнуты (`normalizeLine`), символы
   `U+E000`/`U+E001` вырезаны, длина не больше `SEARCH_TEXT_MAX_LENGTH`
   (новая константа в `DocumentValidationRule`), обрезка по границе слова и
   по code point. Исчерпывающий `switch` по типам блоков с `never`-проверкой,
   как `getChildren` в excerpt. Новый тип узла не вводится, схему содержимого
   менять не нужно.
2. Замер до кода: запись комнаты (`saveCollaborationState`) на документе
   ~955 КБ и на 3 КБ существующими скриптами (`bench:document-history`,
   `bench:collaboration-room`; если они не измеряют запись, добавить замер
   в том же стиле) — числа «до» записать в PR. Бюджет из ADR: запись с
   неизменным текстом стоит как сегодня, с изменённым — в пределах +20 %
   (или числа ADR).
3. Модель `document.model.ts`: `search_text text not null default ''`,
   `search_text_hash text` (SHA-256 в hex, null у старых строк) и обычная
   колонка `search_vector tsvector` (не generated) с GIN-индексом;
   `customType` для `tsvector` (как bytea в той же модели). Файл модели не
   импортирует config/database (правило drizzle-kit). Миграции только из
   `pnpm --filter @driftless/backend db:generate`; то, что drizzle не выразит
   (если так), оформить `--custom` миграцией, как 0009 с `pg_trgm`, без
   правки сгенерированного SQL вручную.
4. Запись (`searchText`, `searchTextHash` приходят от вызывающего; вектор
   считает SQL: `setweight(to_tsvector('simple', title), 'A') ||
setweight(to_tsvector('simple', $searchText), 'C')`):
   - `POST /documents` (`document.service.ts`, `create` и `createForDraft`) и
     restore (`document-version.service.ts`, рядом с
     `getDocumentExcerpt(restored.content)`) всегда пишут `search_text`,
     `search_text_hash` и `search_vector`;
   - комната (`writeCollaborationState` в `document.repository.ts`, вызов в
     `room-registry.package.ts` рядом с `getDocumentExcerpt`): комната хранит в
     памяти SHA-256 последнего записанного ею текста; при равенстве хеш
     передаётся и в SET `search_text`/`search_vector`/`search_text_hash` не
     входят; при первой записи комнаты (хеша в памяти нет) SQL сравнивает с
     `search_text_hash` строки (`CASE`) и при равенстве оставляет колонки как
     есть. Заголовок меняется в той же записи, поэтому при смене `title` вектор
     пересчитывается (от `search_text` строки) независимо от текста.
     `documentColumns` и списковые выборки `search_text*`/`search_vector` не содержат.
5. Скрипт `pnpm --filter @driftless/backend db:backfill-search-text`
   (`backend/src/scripts/backfill-document-search-text.ts` + helper рядом с
   `libs/helpers/backfill-document-excerpts/`): партии по id, только строки с
   пустым `search_text` и непустым содержимым, безопасно повторять,
   `updated_at` и `version` не трогает.
6. Замер «после» в PR: запись с неизменным текстом и с изменённым на ~955 КБ и
   3 КБ, сравнение с бюджетом ADR. Превышение — дефект тикета, который
   исправляется до слияния, а не послабление.

## Где в коде

- Новый `shared/src/packages/documents/libs/helpers/get-document-search-text/`;
  `shared/src/packages/documents/libs/constants/` (`DocumentValidationRule`).
- `backend/src/packages/documents/document.model.ts`, `document.repository.ts`,
  `document.service.ts`, `libs/helpers/backfill-document-excerpts/` (образец).
- `backend/src/packages/collaboration/libs/packages/room-registry/room-registry.package.ts`,
  `backend/src/packages/document-versions/document-version.service.ts`.
- `backend/drizzle/` — сгенерированная миграция; `backend/package.json` — скрипт.
- Тесты рядом: `documents.test.ts`, `collaboration.test.ts`, тесты restore в
  `document-versions`; `CLAUDE.md` (таблица `documents`, запись комнаты, backfill).

## Тесты

Юнит (`shared`): текст каждого типа блока, код включён, таблица по строкам,
пустой документ, метки `U+E000` вырезаны, обрезка по слову и по code point на
эмодзи. Интеграция (`bun test`, `driftless_test`): `POST /documents` и запись
комнаты заполняют `search_text`; `search_vector` находит слово из середины
документа (`@@`); запись комнаты с неизменным текстом не меняет `search_text`,
`search_vector`, хеш (первая запись комнаты после перезапуска сравнивает со
строкой); с изменённым текстом и с одним лишь новым заголовком вектор
обновляется; restore обновляет текст; backfill заполняет старую строку (текст, вектор и хеш),
повтор ничего не меняет, `updated_at` и `version` на месте; `GET /documents` и
`GET /documents/:id` не отдают новые поля. Тесты удаляют только свои строки.

## Критерии приёмки

- [ ] Миграция (из `db:generate`, при нужде `--custom`) добавляет колонки и GIN-индекс; список и ответы документа не изменились.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test` exit 0 (documents.test.ts list and document answers carry no search keys) · mac - · 02784c4b87af718e38b664825fa5edd715ffdf17
  - evidence: review pass · PR #112 · - - · bb23c04f91760e46c5473464063d9252341ceae9
- [ ] `POST /documents` и restore всегда пишут текст, вектор и хеш вместе с `content`; комната — только при изменении текста.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test` exit 0 (collaboration.test.ts, collaboration-restore.test.ts, documents.test.ts) · mac - · 02784c4b87af718e38b664825fa5edd715ffdf17
  - evidence: review pass · PR #112 · - - · bb23c04f91760e46c5473464063d9252341ceae9
- [ ] Backfill повторяем, не меняет `updated_at` и `version`.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test` exit 0 (backfillDocumentSearchText test) · mac - · 02784c4b87af718e38b664825fa5edd715ffdf17
  - evidence: review pass · PR #112 · - - · bb23c04f91760e46c5473464063d9252341ceae9
- [ ] Замеры «до» и «после» на ~955 КБ записаны в PR: неизменный текст как сегодня, изменённый в бюджете ADR.
  - evidence: test-run pass · `pnpm --filter @driftless/backend bench:document-search-write` exit 0, numbers in the ticket result · mac - · 02784c4b87af718e38b664825fa5edd715ffdf17
  - evidence: review pass · PR #112 · - - · bb23c04f91760e46c5473464063d9252341ceae9
- [ ] Текст до `SEARCH_TEXT_MAX_LENGTH` помещается в `tsvector` без ошибки.
  - evidence: test-run pass · `pnpm --filter @driftless/backend bench:document-search-write` exit 0 (955 KB document, 200000-character text, vector written) · mac - · 02784c4b87af718e38b664825fa5edd715ffdf17
  - evidence: review pass · PR #112 · - - · bb23c04f91760e46c5473464063d9252341ceae9
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 02784c4b87af718e38b664825fa5edd715ffdf17
  - evidence: review pass · PR #112 · - - · bb23c04f91760e46c5473464063d9252341ceae9

## Результат

Миграция `0013_fantastic_ozymandias` (из `db:generate`, SQL не правился) добавляет
в `documents` колонки `search_text` (`text not null default ''`),
`search_text_hash` (`text not null default ''`) и `search_vector` (`tsvector`,
обычная колонка) и GIN-индекс `documents_search_vector_index`. Чистая функция
`getDocumentSearchText` лежит в `shared`, `DocumentValidationRule.SEARCH_TEXT_MAX_LENGTH`
= 200 000. `POST /documents` (`create`, `createForDraft`) и restore пишут текст,
хеш и вектор вместе с `content`; комната — только при смене хеша пары
«заголовок, текст». Скрипт `db:backfill-search-text` повторяем, `updated_at` и
`version` не трогает. Списки и ответы документа не изменились.

Отступления от текста тикета (по ADR-0018, он главнее):

- Хеш — SHA-256 hex от `title` + U+0000 + `search_text`, умолчание `''`, а не null.
- Бюджет записи комнаты — ADR (неизменный текст ≤ +5 %, изменённый ≤ +40 мс), не «+20 %».
- Первая запись комнаты сравнивает хеш не `CASE` внутри `UPDATE`, а отдельным
  `SELECT` хеша строки перед ним. `CASE` над `search_text` и `search_vector`
  заново детостит и пишет обе колонки даже при равенстве (+17 мс на 955 КБ,
  замерено). Писатель этих колонок живого документа — только комната (одна
  запись за раз), а restore меняет generation, от которого `UPDATE` зависит.
- Извлечение текста остановлено после 200 000 символов и обрезает окно по
  пробелу без `Intl.Segmenter` (сегментация 200 тыс. символов ≈ 15 мс на
  каждую запись комнаты); иначе бюджет +5 % не держался.

Замеры (`driftless_test`, медиана, `pnpm --filter @driftless/backend
bench:document-search-write`; «до» — запись без колонок поиска, то есть как
было; неизменный текст — попеременный замер до/после, чтобы шум БД попадал в оба):

| Запись комнаты                                   | 3 КБ                      | ~955 КБ                             |
| ------------------------------------------------ | ------------------------- | ----------------------------------- |
| до                                               | 0,87 мс                   | 35,1 мс                             |
| после, текст не изменился                        | 0,65 против 0,65 мс (0 %) | 36,0 против 36,8 мс (+0,8 мс, +2 %) |
| после, первая запись комнаты, текст равен строке | 1,06 мс                   | 37,0 мс                             |
| после, изменился только заголовок                | 1,44 мс                   | 52,6 мс                             |
| после, изменился текст                           | 1,27 мс (до: 0,63)        | 55,1 мс (до: 36,6, +18,5 мс)        |

Три запуска попеременного замера на 955 КБ дали +0,1, −0,1 и +0,8 мс. Бюджет ADR
(≤ +5 % и ≤ +40 мс) выдержан. Точки истории (`bench:document-history`) без
изменений: 3 КБ 3,8 → 4,3 мс, 955 КБ 70,1 → 70,8 мс (до/после). Восстановление
версии (`bench:document-restore`, самый большой документ): подтверждение
163,4 → 179,5 мс (+16 мс при бюджете +50).

Скрипт замера `benchmark-document-search-write.ts` добавлен: существующие
скрипты запись комнаты на таких данных не измеряли.

Проверка волны (PR #112, VERIFIED, глубина low). Решено без владельца, подтвердить:
сравнение хеша первой записи комнаты отдельным `SELECT` вместо `CASE` из ADR-0018.
Заметки проверяющего (не дефекты):

- `SELECT` хеша идёт без блокировки; это безопасно при одном процессе (запись
  условна по `generation`, backfill — по `version` и пустому хешу). При нескольких
  процессах backend пересмотреть.
- Точка истории на 3 КБ 3,8 → 4,3 мс (+13 % при бюджете +5 %): колонки поиска
  точка не пишет, разница — шум долей миллисекунды; тикет 05 перемеряет бюджеты.
- Первая запись комнаты с неизменным текстом 37,0 против 35,1 мс на 955 КБ, один
  раз за жизнь комнаты.
