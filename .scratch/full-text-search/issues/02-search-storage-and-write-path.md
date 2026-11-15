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
2. Модель `document.model.ts`: `search_text text not null default ''` и
   `search_vector tsvector generated always as (setweight(to_tsvector('simple',
   title), 'A') || setweight(to_tsvector('simple', search_text), 'C')) stored`
   с GIN-индексом; `customType` для `tsvector` (как у bytea в той же модели).
   Файл модели не импортирует config/database (правило drizzle-kit). Миграцию
   получить `pnpm --filter @driftless/backend db:generate`, без заранее
   назначенного номера; проверить SQL. Если drizzle не умеет generated tsvector,
   правка SQL допустима только в этой миграции и описывается в PR.
3. Писать `searchText` в тех же `UPDATE`/`INSERT`, что и `content`: комната
   (`writeCollaborationState` в `document.repository.ts`, вызов в
   `room-registry.package.ts` рядом с `getDocumentExcerpt`), `POST /documents`
   (`document.service.ts`, `create` и `createForDraft`), restore
   (`document-version.service.ts`, рядом с `getDocumentExcerpt(restored.content)`).
   `documentColumns` и списковые выборки `search_text`/`search_vector` не содержат.
4. Скрипт `pnpm --filter @driftless/backend db:backfill-search-text`
   (`backend/src/scripts/backfill-document-search-text.ts` + helper рядом с
   `libs/helpers/backfill-document-excerpts/`): партии по id, только строки с
   пустым `search_text` и непустым содержимым, безопасно повторять,
   `updated_at` и `version` не трогает.
5. Замерить и записать в PR цену записи (`saveCollaborationState` на 3 КБ и
   955 КБ, в стиле `benchmark-document-history.ts`) до и после. Если запись
   заметно медленнее бюджета ADR, не писать `search_text` при неизменном тексте.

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
документа (`@@`); restore обновляет текст; backfill заполняет старую строку,
повтор ничего не меняет, `updated_at` и `version` на месте; `GET /documents` и
`GET /documents/:id` не отдают новые поля. Тесты удаляют только свои строки.

## Критерии приёмки

- [ ] Миграция добавляет колонки и GIN-индекс; список и ответы документа не изменились.
- [ ] Все три точки записи пишут `search_text` вместе с `content` атомарно.
- [ ] Backfill повторяем, не меняет `updated_at` и `version`.
- [ ] Замер записи записан в PR и укладывается в бюджет ADR.
- [ ] Текст до `SEARCH_TEXT_MAX_LENGTH` помещается в `tsvector` без ошибки.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода.
