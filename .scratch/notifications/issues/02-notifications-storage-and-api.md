# 02 — Хранилище уведомлений, настройки и API (backend)

Type: task
Status: done 2026-11-16T13:58Z
PR: #149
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

- [x] Миграция сгенерирована `db:generate`, таблицы и индексы по ADR.
  - evidence: commit pass · feat(notifications): tables, migration 0017 and shared contracts (notifications/02) · - - · 274a3b7
  - evidence: review pass · PR #149 · - - · e09b21d
- [x] Список и счётчик не содержат элементов недоступных документов и пространств.
  - evidence: test-run pass · `bun test src/packages/notifications` in backend exit 0 · mac - · 8b4e81ce0120e1b548e395b227d7f93f962eb8fb
  - evidence: review pass · PR #149 · - - · e09b21d
- [x] Прочитанное не возвращается в непрочитанное повторной отметкой; `read-all` меняет только строки вызывающего.
  - evidence: test-run pass · `bun test src/packages/notifications` in backend exit 0 · mac - · 8b4e81ce0120e1b548e395b227d7f93f962eb8fb
  - evidence: review pass · PR #149 · - - · e09b21d
- [x] `PUT /notifications/preferences` отключает тип; строка не создаётся.
  - evidence: test-run pass · `bun test src/packages/notifications` in backend exit 0 · mac - · 8b4e81ce0120e1b548e395b227d7f93f962eb8fb
  - evidence: review pass · PR #149 · - - · e09b21d
- [x] Очистка удаляет по срокам и не трогает свежие строки.
  - evidence: test-run pass · `bun test src/packages/notifications` in backend exit 0 · mac - · 8b4e81ce0120e1b548e395b227d7f93f962eb8fb
  - evidence: review pass · PR #149 · - - · e09b21d
- [x] Список несёт `unreadCount`; предел 500 вытесняет, а не отказывает; ответы 429 несут `Retry-After`.
  - evidence: test-run pass · `bun test src/packages/notifications` in backend exit 0 · mac - · 8b4e81ce0120e1b548e395b227d7f93f962eb8fb
  - evidence: review pass · PR #149 · - - · e09b21d
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 8b4e81ce0120e1b548e395b227d7f93f962eb8fb
  - evidence: review pass · PR #149 · - - · e09b21d

## Результат

Таблицы `notifications` и `notification_preferences`, миграция `0017_low_mysterio`
(из `db:generate`), контракты `shared/src/packages/notifications/` и пакет
`backend/src/packages/notifications/`: репозиторий, сущность, сервис, контроллер
под `ApiPath.NOTIFICATIONS`, `NotificationPurger`, запуск и остановка в
`src/index.ts`; раздел «Notifications storage and API» в `CLAUDE.md`.

Решено при реализации (ADR молчал или допускал два прочтения):

1. `record` / `recordMany({ draft, userIds })` принимают `NotificationDraft` —
   объединение по типу, так что форма строки проверяется компилятором до
   `check` в базе. Ответ — id пользователей, до которых дошёл черновик (строка
   создана, слита или у `mention` уже была); отключивший тип в него не входит.
   Доступ производитель проверяет сам (ADR, решение 4).
2. Вытеснение (`evictOverLimit`) идёт только для тех, кому строка вставлена, не
   слита (`xmax = 0` в `RETURNING`): слитая строка предел не меняет.
3. Порядок отказов — схема (413, 422), ограничитель (429), доступ (404): для
   `POST /:id/read` ограничитель берётся до разбора id, так что нечитаемый id при
   исчерпанном пределе — 429. `GET /preferences` ограничителя не имеет (в таблице
   ADR у него нет 429).
4. `pageSize` разбирается как строка из цифр (`1e1`, `1.0`, пустая — 422), как у
   списка документов, а не `z.coerce`, как у страниц комментариев.
5. `created_at` и `last_at` новой строки — одно чтение `clock_timestamp()` на
   вставку; слияние ставит `last_at = excluded.last_at`.
6. Добавлены `check`: `role in ('viewer','editor')` и `count >= 1`; замены в
   двух тестах, строящих `ServerApplication` (`ApiPath.NOTIFICATIONS` теперь
   обязательный ключ).
7. Ключ блокировки тестов сборщика — 5005003 (миграционная — 5005001, Trash — 5005002).

Проверено: `bun test src/packages/notifications` в `backend/` — 45 тестов, в том
числе две одновременные записи ответа (одна строка, `count` 2), три
многоадресатные записи с пересекающимися адресатами в разном порядке (15 кругов,
без взаимоблокировки; при `order by random()` вместо `order by key` тест
падает), потеря доступа / Trash / purge / выход из пространства, 429 с
`Retry-After` 1 и 2 на подменённых часах, сборщик по реальным часам под своей
блокировкой; `vitest run shared/src/packages/notifications` — 20 тестов.

gate: `[gate] green (fast): lint typecheck test`, EXIT=0.

gate: VERIFIED — PR #149, merge-коммит 07149d3 (verify-02 с первого круга: гейт fast зелёный, 45 тестов, мутация порядка блокировок `random()` поймана).
