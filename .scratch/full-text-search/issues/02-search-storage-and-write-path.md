# 02 — Колонки поиска, индекс, запись и backfill (backend)

Type: task
Status: open 2026-11-15T00:00Z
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
- [ ] `POST /documents` и restore всегда пишут текст, вектор и хеш вместе с `content`; комната — только при изменении текста.
- [ ] Backfill повторяем, не меняет `updated_at` и `version`.
- [ ] Замеры «до» и «после» на ~955 КБ записаны в PR: неизменный текст как сегодня, изменённый в бюджете ADR.
- [ ] Текст до `SEARCH_TEXT_MAX_LENGTH` помещается в `tsvector` без ошибки.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода.
