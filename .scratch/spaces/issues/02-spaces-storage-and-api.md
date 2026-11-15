# 02 — Пространства и папки: таблицы, контракты, API, перенос и фильтр списка (backend)

Type: task
Status: open 2026-11-15T00:00Z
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
   владелец, все или ничего, порядок отказов как у
   `findLifecycleForUpdate` / `updateLifecycle` (404, затем 403, затем 409
   для документа в корзине и чужого пространства), 204. Повтор ничего не
   пишет. Перенос не меняет `updated_at` и `version`.
5. `GET /documents`: необязательные `space` и `folder` (UUID; `folder`
   только вместе со `space`) в `documentListQueryValidationSchema`, в том же
   запросе с фильтрами, сортировкой и `q`. Элемент списка и ответ документа
   несут `space: { id, name, folder: { id, name } | null } | null` — здесь
   только для владельца, остальным `null`.
6. Пределы из ADR (пространства у владельца, папки, документы в
   пространстве) под advisory-блокировкой владельца, отказ 409 с `code`.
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
409 без записи, перенос всех или ничего (чужой id, документ в корзине,
папка другого пространства), повтор без записи, удаление папки переносит
документы в корень, удаление непустого пространства 409, purge документа
и удаление пользователя (каскад), фильтр `space`/`folder` с `q` и
сортировкой, `space` в ответе только для владельца. Shared-схемы — vitest.
Регрессия `documents.test.ts` для старых запросов без новых ключей.

## Критерии приёмки

- [ ] Миграция создаёт таблицы и столбцы; документ не может ссылаться на
      папку другого пространства (ошибка ограничения базы).
- [ ] Перенос всех или ничего; повтор — 204 без записи; `updated_at` и
      `version` не меняются.
- [ ] `GET /documents?space=…&folder=…` возвращает только документы этого
      места; неверный ключ — 422.
- [ ] Непустое пространство не удаляется (409 с `code`).
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды выхода 0 записаны.
- [ ] `CLAUDE.md` описывает таблицы, маршруты и пределы.
