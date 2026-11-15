# 02 — Пространства и папки: таблицы, контракты, API, перенос и фильтр списка (backend)

Type: task
Status: done 2026-11-15T21:31Z
PR: #136
Branch: spaces/02
Blocked by: 01
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Дать владельцу пространства и папки на сервере и перенос его документов
между ними. Доступа пространства здесь ещё нет: пространство видит только
владелец. Участники и ссылка — тикет 03. Контракты `shared` идут здесь.

## Срез работ

1. Модели `spaces` (`id`, `owner_id` с каскадом при удалении пользователя,
   `name`, даты) и `space_folders` (`id`, `space_id` с каскадом, `name`,
   уникальность `(id, space_id)` для составного ключа). В `documents` —
   `space_id` и `folder_id` (nullable), внешний ключ
   `(folder_id, space_id) → space_folders(id, space_id)`, индекс по
   `space_id`. Миграцию получить `db:generate`, без заранее назначенного
   номера.
2. Контракты в `shared/src/packages/spaces/`: DTO и `z.strictObject`-схемы
   создания и переименования (имя обрезается, 1–100 кодовых точек, без
   управляющих символов), ответа, переноса (`{ ids, spaceId, folderId }`,
   ids по правилам `documentBulkValidationSchema`), `SpacesApiPath`,
   `SpaceErrorCode`.
3. Маршруты за `sessionPlugin`, тело ≤ 4 KiB (413 до чтения):
   `GET /spaces` (свои пространства с папками), `POST /spaces`,
   `PATCH /spaces/:id`, `DELETE /spaces/:id` (только пустое, иначе 409),
   `POST /spaces/:id/folders`, `PATCH` и `DELETE` папки (документы папки
   уходят в корень пространства в той же транзакции).
4. `POST /documents/move { ids, spaceId | null, folderId | null }`: только
   владелец, все или ничего, 204. Порядок отказов: целевое пространство или
   папка ищутся только среди своих — чужое (в том числе то, где вызывающий
   участник), несуществующее пространство и папка другого пространства —
   404 (правило спеки «чужое пространство — 404», ответ не раскрывает, что
   id существует); затем документы как у `findLifecycleForUpdate` /
   `updateLifecycle`: 404, затем 403, затем 409 для документа в корзине.
   Повтор ничего не пишет. Перенос не меняет `updated_at` и `version`.
5. `GET /documents`: необязательные `space` и `folder` (UUID; `folder`
   только вместе со `space`) в `documentListQueryValidationSchema`, в том же
   запросе с фильтрами, сортировкой и `q`. Элемент списка и ответ документа
   несут `space: { id, name, folder: { id, name } | null } | null` — здесь
   только для владельца, остальным `null`.
6. Пределы из ADR (100 пространств у владельца — под advisory-блокировкой
   владельца; 100 папок, 2000 документов в пространстве — под `FOR UPDATE`
   строки пространства, ADR-0020, решение 5), отказ
   409 с `code`. Предел документов предварительный: держать его одной
   константой, которую тикет 03 поменяет по замеру `bench:spaces`.
7. `CLAUDE.md`: таблицы, маршруты, правила, пределы.

## Где в коде

- новый `backend/src/packages/spaces/` (model → entity → repository →
  service → controller, barrel `spaces.ts`, colocated `spaces.test.ts`),
  по `.claude/architecture.md`.
- новый `shared/src/packages/spaces/` и его экспорт из `shared/src/index.ts`.
- `backend/src/packages/documents/document.model.ts`,
  `document.repository.ts` (`listFiltersOf`, `documentColumns`,
  `summaryColumns`), `document.service.ts`, `document.controller.ts`.
- `shared/src/packages/documents/libs/validation-schemas/document-list-query.validation-schema.ts`,
  `document-list-response.validation-schema.ts`,
  `document-response.validation-schema.ts`.
- `backend/src/libs/packages/server-application/server-application.ts` —
  регистрация контроллера.
- `backend/drizzle/` — сгенерированная миграция и journal.
- `CLAUDE.md`.

## Тесты

Интеграционные тесты PostgreSQL (`driftless_test`, удалять только свои
строки): CRUD и права (чужое пространство 404), имя на границах, предел
409 без записи, перенос всех или ничего (чужой id, документ в корзине),
перенос в чужое пространство, в пространство, где вызывающий участник, и
в папку другого пространства — 404 без записи, повтор без записи, удаление папки переносит
документы в корень, удаление непустого пространства 409, purge документа
и удаление пользователя (каскад), фильтр `space`/`folder` с `q` и
сортировкой, `space` в ответе только для владельца. Shared-схемы — vitest.
Регрессия `documents.test.ts` для старых запросов без новых ключей.

## Критерии приёмки

- [x] Миграция создаёт таблицы и столбцы; документ не может ссылаться на
      папку другого пространства (ошибка ограничения базы).
  - evidence: review pass · PR #136 · - - · b649dc42ba1dd400b95f30960a19720802d8224c
- [x] Перенос всех или ничего; повтор — 204 без записи; `updated_at` и
      `version` не меняются.
  - evidence: review pass · PR #136 · - - · b649dc42ba1dd400b95f30960a19720802d8224c
- [x] Перенос в пространство или папку, не принадлежащие вызывающему, — 404
      (не 409), ничего не записано.
  - evidence: review pass · PR #136 · - - · b649dc42ba1dd400b95f30960a19720802d8224c
- [x] `GET /documents?space=…&folder=…` возвращает только документы этого
      места; неверный ключ — 422.
  - evidence: review pass · PR #136 · - - · b649dc42ba1dd400b95f30960a19720802d8224c
- [x] Непустое пространство не удаляется (409 с `code`).
  - evidence: review pass · PR #136 · - - · b649dc42ba1dd400b95f30960a19720802d8224c
- [x] `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды выхода 0 записаны.
  - evidence: review pass · PR #136 · - - · b649dc42ba1dd400b95f30960a19720802d8224c
- [x] `CLAUDE.md` описывает таблицы, маршруты и пределы.
  - evidence: review pass · PR #136 · - - · b649dc42ba1dd400b95f30960a19720802d8224c

## Результат

Реализовано по ADR-0020, решения 2, 3, 5, 6, 7 и порядок блокировок.

- Миграция `0015_loving_virginia_dare.sql` целиком от `db:generate`: таблицы
  `spaces`, `space_folders`, столбцы `documents.space_id` / `folder_id`,
  составной внешний ключ `documents_folder_space_fk`, check
  `documents_folder_requires_space`, индекс `documents_space_id_index`. Ручного
  SQL нет: drizzle выразил и check. Применилась на `driftless_test` (тесты на
  ней прошли).
- `shared/src/packages/spaces/`: `SpaceErrorCode`, `SpaceRule` (в нём
  `DOCUMENTS_MAX` — одна константа), `SpacesApiPath`, схемы создания,
  переименования, переноса и ответа. `ApiPath.SPACES`, `DocumentsApiPath.MOVE`.
- `backend/src/packages/spaces/`: model → entity → repository → service →
  controller, `SpaceError`, `toSpaceHttpError`. Перенос живёт в
  `DocumentService.move` (там уже `lockOwned`, ошибки и маппинг), к пространствам
  обращается через `SpaceRepository`.
- Порядок отказов переноса: 422/413 → 404 (цель не среди своих, потом документ) →
  403 → 409 `document-in-trash` → 409 `document-limit`. Всё или ничего.
- `GET /documents`: `space`, `folder`; `space` в элементе списка и в
  `GET /documents/:id`.
- Тесты: `spaces.test.ts` (20+ случаев с PostgreSQL), vitest для схем,
  обновлены точные ожидания формы ответа в `documents.test.ts`,
  `document-sharing.test.ts` и трёх vitest-файлах (поле `space: null`).

Решено без владельца — подтвердить:

1. **Перенос лежит в `DocumentService`, не в `SpaceService`.** Там уже замок
   документов, 403/404 и маршрут `/documents/*`; ADR велит «пакет spaces держит
   пересчёт», пересчёт придёт в тикете 03 как функция пакета, которую зовёт
   `move`.
2. **Замок при переносе: только строка целевого пространства `FOR UPDATE`**,
   потом документы. Строки пространств-источников не берутся: документы,
   уходящие из пространства, считаются только на убыль, а пересчёт доступа
   (тикет 03) расширит замок до обоих пространств в порядке `id`.
3. **`document-in-trash` в переносе — 409 с `code`** (через `SpaceError`);
   у существующих маршрутов архива тело остаётся `{ message }`.
4. **`folderId` в теле переноса необязателен** (по умолчанию `null`);
   `spaceId` обязателен, `null` выводит из всех пространств.
5. **Поля `space` в схемах ответа читаются как `null`, если ключа нет**
   (`.nullable().default(null)`): фронтенд, выкаченный раньше бэкенда, не
   ломается; фронтенд в этом тикете не менялся, кроме фикстур тестов.
6. **`space` и `folder` — база списка, не фильтр** (решено оркестратором без
   владельца — подтвердить): считаются только документы вызывающего
   (`owner_id = вызывающий`); `unfilteredTotal` считает документы этого места
   без `edited`/`title`/`q`, `total` — подходящие; пустое пространство даёт
   0 и 0. Пространство не своё (участник тоже), несуществующее, папка не среди
   своих или папка другого пространства — 404 (`Space not found` /
   `Folder not found`) до поиска, с `q` и без; ADR-0020 (влияние на ADR-0018).
   Фронтенд (`hasDocumentsFilters`) — тикет 05.
7. **«Пространство, где вызывающий участник»** в этом тикете не воспроизводится
   (участников ещё нет): проверено чужое пространство и чужая папка; случай
   участника — тест тикета 03.
8. **Имена `PATCH` пространства и папки обновляют `updated_at`;** уникальности
   имён нет (ADR).
9. **`SpaceErrorCode.MEMBER_LIMIT` заведён сразу** (таблица ADR), но пока
   нигде не бросается.

Проверка: первый раунд (verify-02, голова 8e934be) — REJECTED: `GET
/documents?space=` с чужим пространством отвечал пустым списком, а ADR-0020
(влияние на ADR-0018) требует 404 до поиска. Раунд переделки (b649dc4):
чужое, несуществующее пространство, чужая папка и папка другого пространства —
404 с одним текстом на вид («Space not found» / «Folder not found»), для
несуществующего и чужого одинаково; проверка в той же транзакции чтения, что
и страница. Второй раунд (verify-02-r2) — VERIFIED; мутанты проверки 404 и
базы `unfilteredTotal` краснят по два теста.

Решено оркестратором без владельца — подтвердить: `space` и `folder` задают
базу списка, а не фильтр — `unfilteredTotal` считает документы места (без
`edited`, `title`, `q`); пустое пространство даёт 0 и 0, и экран тикета 05
покажет пустое состояние места, а не «No documents match your filters».

Долг для тикета 03 (из проверки): перенос блокирует только целевое
пространство; пересчёт доступа 03 должен брать обе строки `spaces` в порядке
`id` (ADR-0020, порядок блокировок); нет теста гонки параллельных переносов и
переноса против удаления папки.

gate: VERIFIED — PR #136, merge-коммит `26516a3`.
