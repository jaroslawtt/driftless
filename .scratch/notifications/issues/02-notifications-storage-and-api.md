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
2. Модели Drizzle (`notification.model.ts`, `notification-preference.model.ts`, без импорта `config` и barrel'ов доменов) и миграция из `pnpm --filter @driftless/backend db:generate`; индекс `(user_id, read_at, created_at desc)`; каскад по пользователю, документу и пространству.
3. Репозиторий, сущность, сервис, контроллер в `backend/src/packages/notifications/`, подключение в `server-application.ts` под `sessionPlugin`.
4. Маршруты: `GET /notifications?before=&pageSize=` (новые сверху, курсор как у комментариев, страница 1–50, по умолчанию 20), `GET /notifications/unread-count`, `POST /notifications/:id/read`, `POST /notifications/read-all`, `GET` и `PUT /notifications/preferences`. Чужой или несуществующий id — 404, неверное тело — 422, тело не больше 4 КиБ (413).
5. Перепроверка доступа при чтении списка и счётчика одним запросом: элемент документа входит, если вызывающий владелец или участник и документ не в Trash для участника; элемент пространства — если владелец или участник пространства. Название документа или пространства берётся тут же (`title`, `name`); ответ не содержит текста комментария и email других людей, только `actor { id, fullName }`.
6. `NotificationService.record` учитывает настройки (отключённый тип строки не создаёт), сливает непрочитанные `comment-reply` одного треда (`count`, `last_at`) и держит предел 500 на пользователя.
7. Сборщик `NotificationPurger` по образцу `DocumentTrashPurger` (цепочка `setTimeout` с `unref`, раз в час; прочитанные старше 30 дней, непрочитанные старше 90), запуск и остановка в `src/index.ts`.
8. `CLAUDE.md`: раздел «Notifications storage and API».

## Где в коде

- Образцы: `backend/src/packages/document-comments/` (контроллер, курсор, `z.strictObject`), `backend/src/packages/documents/libs/packages/trash-purger/`, `backend/src/libs/packages/server-application/server-application.ts`, `shared/src/packages/document-comments/`.
- Новый: `backend/src/packages/notifications/`, `shared/src/packages/notifications/`.
- `backend/src/index.ts`, `CLAUDE.md`.

## Тесты

`bun test` в `backend/` на `driftless_test`: список только своих уведомлений; перепроверка доступа (потеря доступа, Trash, purge, выход из пространства убирают элемент и из счётчика); чужой id 404; настройка выключает тип; слияние ответов; предел 500; сборщик; ответы без текста комментария и email. Vitest для схем `shared`.

## Критерии приёмки

- [ ] Миграция сгенерирована `db:generate`, таблицы и индексы по ADR.
- [ ] Список и счётчик не содержат элементов недоступных документов и пространств.
- [ ] Прочитанное не возвращается в непрочитанное повторной отметкой; `read-all` меняет только строки вызывающего.
- [ ] `PUT /notifications/preferences` отключает тип; строка не создаётся.
- [ ] Очистка удаляет по срокам и не трогает свежие строки.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
