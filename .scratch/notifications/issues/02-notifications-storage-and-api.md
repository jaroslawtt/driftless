# 02 — Хранилище уведомлений, настройки и API (backend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/02
Blocked by: 01
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Таблицы `notifications` и `notification_preferences`, общие контракты и маршруты `/notifications`: список, счётчик непрочитанных, отметка о прочтении, настройки, почасовая очистка. Создаёт строки пока только сервис `NotificationService.record(...)`, которым пользуются производители из тикета 03. Перепроверка доступа при чтении — главное правило безопасности.

## Срез работ

1. Контракты в `shared/src/packages/notifications/` (новый пакет по `.claude/architecture.md` §6): `NotificationType` (`as const`), `NotificationsApiPath`, `NotificationLimit`, DTO и Zod-схемы запроса и ответа (`z.strictObject`), экспорт в `shared/src/index.ts`.
2. Модели Drizzle (`notification.model.ts`, `notification-preference.model.ts`, без импорта `config` и barrel'ов доменов) и миграция из `pnpm --filter @driftless/backend db:generate`; столбцы по ADR-0021, решение 6, в том числе `comment_id` (`document_comments.id`, каскад) и `role` (`viewer`/`editor`), `count`, `created_at`, `last_at`, `read_at`, одна `check` формы строки по типу; индексы `(user_id, last_at desc, id desc)`, частичный `(user_id) where read_at is null`, частичные уникальные `(user_id, thread_id) where type = 'comment-reply' and read_at is null` и `(user_id, comment_id) where type = 'mention'`, частичные `(document_id)`, `(space_id)`, `(thread_id)`, `(comment_id)`, `(actor_id)` и сборщика `(read_at) where read_at is not null`, `(last_at) where read_at is null`; каскад по пользователю, документу, пространству, треду и комментарию, `actor_id` — `SET NULL`.
3. Репозиторий, сущность, сервис, контроллер в `backend/src/packages/notifications/`, подключение в `server-application.ts` под `sessionPlugin`.
4. Маршруты: `GET /notifications?before=&pageSize=` (порядок `last_at desc, id desc`, непрозрачный курсор `(last_at, id)` с микросекундами как у страниц комментариев, `document-comment.repository.ts:40-41`, страница 1–50, по умолчанию 20; ответ `{ items, nextCursor, unreadCount }`, `unreadCount` в той же транзакции `REPEATABLE READ`), `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET` и `PUT /notifications/preferences`. Чужой, несуществующий, скрытый правилом доступа и не-UUID id — 404 `Notification not found`, неверное тело или запрос — 422, тело не больше 4 КиБ (413). Три ограничителя на пользователя в процессе (`TokenBucket`): чтения 60 в минуту, записи (`read`, `read-all`, `PUT preferences`) 30; сверх — 429 `{ message }` с `Retry-After` (1 с для чтений, 2 с для записей); третий, `mentionable` (120 в минуту), принадлежит пакету `document-comments` (тикет 04). Констант `NotificationLimit` в `shared` — по перечню ADR-0021, решение 9, включая `MENTIONABLE_MAX` и `MENTIONABLE_PER_MINUTE`. Кода 409 нет, `NotificationErrorCode` не заводится.
5. Перепроверка доступа при чтении списка и счётчика одним запросом: элемент документа входит, если вызывающий владелец или участник и документ не в Trash для участника; элемент пространства — если владелец или участник пространства. Название документа или пространства берётся тут же (`title`, `name`); ответ не содержит текста комментария и email других людей, только `actor { id, fullName }`.
6. `NotificationService.record` учитывает настройки (отключённый тип строки не создаёт), сливает непрочитанные `comment-reply` одного треда (`count`, `last_at`) и держит предел 500 на пользователя: после вставки удаляет лишнее, сначала старшие прочитанные, затем старшие непрочитанные, под `pg_advisory_xact_lock(hashtextextended('notifications:<userId>', 0))`; запись нескольким адресатам (`recordMany`) — одна транзакция, блокировки берутся по возрастанию значения ключа (ADR-0021, решение 9); слияние ответов — `INSERT … ON CONFLICT` по частичному уникальному индексу, а не чтение с последующей записью.
7. Сборщик `NotificationPurger` по образцу `DocumentTrashPurger` (цепочка `setTimeout` с `unref`, раз в час, партия 100 через `SELECT … FOR UPDATE SKIP LOCKED LIMIT` и `DELETE` тех же id; прочитанные старше 30 дней от `read_at`, непрочитанные старше 90 дней от `last_at`), запуск и остановка в `src/index.ts`.
8. `CLAUDE.md`: раздел «Notifications storage and API».

## Где в коде

- Образцы: `backend/src/packages/document-comments/` (контроллер, курсор, `z.strictObject`, `TokenBucket`, 429 с `Retry-After`), `backend/src/packages/documents/libs/packages/trash-purger/`, `backend/src/libs/packages/server-application/server-application.ts`, `shared/src/packages/document-comments/`.
- Новый: `backend/src/packages/notifications/`, `shared/src/packages/notifications/`.
- `backend/src/index.ts`, `CLAUDE.md`.

## Тесты

`bun test` в `backend/` на `driftless_test`: список только своих уведомлений; перепроверка доступа (потеря доступа, Trash, purge, выход из пространства убирают элемент и из счётчика); чужой id 404; настройка выключает тип; слияние ответов (в том числе двумя одновременными записями: одна строка, `count` 2); предел 500 вытесняет сначала прочитанные; две многоадресатные записи с пересекающимися адресатами в разном порядке не взаимоблокируются; три ограничителя и `Retry-After`; `unreadCount` в списке; сборщик; ответы без текста комментария и email. Vitest для схем `shared`.

## Критерии приёмки

- [ ] Миграция сгенерирована `db:generate`, таблицы и индексы по ADR.
- [ ] Список и счётчик не содержат элементов недоступных документов и пространств.
- [ ] Прочитанное не возвращается в непрочитанное повторной отметкой; `read-all` меняет только строки вызывающего.
- [ ] `PUT /notifications/preferences` отключает тип; строка не создаётся.
- [ ] Очистка удаляет по срокам и не трогает свежие строки.
- [ ] Список несёт `unreadCount`; предел 500 вытесняет, а не отказывает; ответы 429 несут `Retry-After`.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
