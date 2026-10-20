# 01 — Фильтры, сортировка и поиск в `GET /documents` (backend + shared)

Type: task
Status: claimed — 2026-10-20
Blocked by: none
Source: [ADR-0012](../../../docs/adr/0012-document-list-filters-sort-search.md), решения 1–4;
решения владельца 1–3 и 6

## Суть

`GET /documents` учится сужать и упорядочивать список: параметры `edited`, `title`,
`owner` (только `scope=shared`), `q` и `sort`. Фильтры стоят и в запросе страницы, и в
запросе `total`, в той же REPEATABLE READ транзакции. Ответ получает `unfilteredTotal` —
число документов вкладки без фильтров. Миграция 0009 добавляет расширение `pg_trgm` и два
GIN-индекса для поиска подстроки. Frontend не меняется, кроме того, что его схема ответа
читает новое поле (тесты frontend с ответами-фикстурами получают `unfilteredTotal`).

## Где в коде

- `shared/src/packages/documents/libs/validation-schemas/document-list-query.validation-schema.ts:14-24`
  — пять новых необязательных ключей. Текст: `trim`, 1–200 символов
  (`DocumentValidationRule.LIST_TEXT_MAX_LENGTH` = 200), без управляющих символов (тот же
  запрет U+0000–U+001F, U+007F, что у имён и email в `packages/users`). Межключевые правила
  (`owner` только с `scope=shared`, `deleted-*` только с `scope=trashed`) — `superRefine` или
  проверка в контроллере; решить, где (вопрос ниже).
- `shared/src/packages/documents/libs/enums/` — `DocumentEditedWithin` (`today`, `7d`,
  `30d`) и `DocumentListSort` (восемь значений, ADR-0012, решение 3), оба `as const` с
  выведенными типами, по образцу `DocumentListScope`; `getDefaultDocumentListSort(scope)`
  (shared helper: `deleted-desc` на `trashed`, иначе `edited-desc`) — его читает и frontend.
- `shared/src/packages/documents/libs/enums/document-error-message.enum.ts:19` —
  `INVALID_QUERY` → «Invalid list query»; тексты в `documents.test.ts` и
  `document-sharing.test.ts`.
- `shared/src/packages/documents/libs/validation-schemas/document-list-response.validation-schema.ts`
  — `unfilteredTotal` (целое ≥ 0) в обоих ответах, owned и shared.
- `backend/src/packages/documents/document.controller.ts:62`, `:211-240` — повтор новых
  ключей уже ловится через `LIST_QUERY_KEYS` (выведен из схемы); проверить тестом.
- `backend/src/packages/documents/document.repository.ts`:
  - `:94-110` — `OWNED_LIST_STATE` / `OWNED_LIST_ORDER` уступают функциям условия и
    порядка от состояния и параметров;
  - `:392-420` `findOwnedPage` / `countOwned`, `:427-462` `findSharedPage` / `countShared` —
    общий builder условий фильтра (`edited`, `title`, `q`; `owner` только у shared, через
    уже присоединённый `userModel`) и порядка по `sort`; `id` замыкает каждый порядок в том
    же направлении. `title-*` — `title COLLATE "und-x-icu"` (ADR-0012, решение 3; через
    `sql`, drizzle не знает collation в `orderBy`); индекса под этот порядок нет и не нужно. `countShared` для `owner` должен присоединить `userModel` (сейчас не
    присоединяет).
- `backend/src/libs/helpers/` — `escapeLikePattern` (`\`, `%`, `_` → с `\`) и его test.
- `backend/src/packages/documents/document.service.ts:305-354` `findAll` — прокидывает
  фильтры и `sort`, считает `unfilteredTotal` вторым `count` только при активном фильтре.
- `backend/src/packages/documents/document.model.ts:76-95` — два GIN-индекса
  (`.using("gin", table.title.op("gin_trgm_ops"))`, то же для `excerpt`).
- `backend/drizzle/` — 0009: сначала custom-миграция `pnpm --filter @driftless/backend
  db:generate --custom --name=pg_trgm` с `CREATE EXTENSION IF NOT EXISTS pg_trgm;`, затем
  обычная генерация индексов (0010, если drizzle не сложит их в одну). Номера занять
  `preflight` скилла ship-ticket до содержания.
- `frontend/src/packages/documents/api/get-documents.test.ts` и фикстуры ответов списка в
  тестах frontend — добавить `unfilteredTotal`.
- `CLAUDE.md`: абзац про `GET /documents` (параметры, 422, порядок, индексы), миграция 0009.

## Решено при согласовании (2026-10-20)

- Сортировка по названию — `COLLATE "und-x-icu"`: `apple < Eagle < Éclair < Zebra`
  (ADR-0012, решение 3). Владелец проверил, что collation и `pg_trgm` есть в локальном
  `postgres:18`; production нет, проверять там нечего.
- `sort` фильтром не считается: без `edited`, `title`, `owner`, `q` второго `count` нет и
  `unfilteredTotal === total` (ADR-0012, решение 4).
- Поиск `q` — только `title` и `excerpt` (ADR-0012, решение 2).

## Вопросы, которые надо решить

- **Межключевые правила** (`owner` только с `scope=shared`, `deleted-*` только с
  `scope=trashed`) — в схеме shared (`superRefine`; frontend получит их даром) или в
  контроллере. Склоняюсь к схеме; решает реализация, записать в «Решения».

## Тесты (сначала падают)

`bun test` (backend, `driftless_test`) и vitest (shared).

- shared, схема запроса: каждое значение `edited` и `sort`; `title`/`q`/`owner` с пробелами
  по краям (обрезаются), пустые, из пробелов, длиной 200 и 201, с `\u0000` — отказ;
  `owner` без `scope=shared`, `sort=deleted-desc` без `scope=trashed` — отказ.
- `escapeLikePattern`: `100%`, `a_b`, `C:\path`, строка без спецсимволов.
- `documents.test.ts`, `GET /documents`:
  - `edited=today|7d|30d` на документах с `updated_at`, выставленным прямо в базе на
    границах дней UTC (23:59 вчера, 00:00 сегодня, 6 и 7 дней назад, 29 и 30 дней назад);
  - `title=PLAN` находит «Weekly plan»; `title=100%` не находит «100 items», находит
    «100% done»; `title=a_b` не находит «axb»;
  - `q` находит по `excerpt`, которого нет в названии;
  - `owner` на `scope=shared` по части email; на `scope=owned` — 422;
  - каждое значение `sort` на трёх документах с разными датами и названиями, включая два с
    равным `updated_at` (порядок по `id`); `deleted-*` на `trashed`; `title-asc` на
    «Zebra», «Éclair», «apple», «Eagle» — порядок `apple, Eagle, Éclair, Zebra`;
  - `total` с фильтром и страница согласны (`pageSize=1`, две страницы);
    `unfilteredTotal` с фильтром и без; повтор `q` — 422; сообщение «Invalid list query».
- Бенчмарк `bench:collaboration-room` до и после индексов (запись комнаты обновляет
  `title`/`excerpt`): разница записана в «Решения».

## Проверка в браузере

Не нужна: frontend не меняется. Вместо неё — `curl` к своему backend на свободном порту со
своей тестовой учётной записью: три запроса с фильтрами, ответ приложить; учётную запись и
её документы удалить в конце. `EXPLAIN ANALYZE` запроса с `q` на базе с ≥ 2000 документов
одного владельца — приложить план (индекс используется или нет, и почему).

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Миграции 0009 (и 0010) применяются на чистой базе и на `driftless_test`; `CLAUDE.md`
  упоминает, что база должна давать `pg_trgm` и `und-x-icu`.
- Запрос без новых параметров отвечает как раньше плюс `unfilteredTotal`.
- `CLAUDE.md` описывает параметры, `unfilteredTotal`, индексы и новое сообщение 422.
