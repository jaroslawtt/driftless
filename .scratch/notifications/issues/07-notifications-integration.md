# 07 — Проверка эпика: реальный процесс и pnpm e2e:notifications (integration)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/07
Blocked by: 03, 05, 06
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Проверить эпик целиком на отдельном процессе backend и в браузере: производители, приватность, опрос и упоминания.

## Срез работ

1. `backend/src/packages/notifications/notifications-process.test.ts`: отдельный процесс backend на `driftless_test` (образец `collaboration-comments-process.test.ts`, HTTP и y-websocket клиенты): упоминание и ответ другому участнику, вход по ссылкам документа и пространства (один `space-access` на вход), понижение роли без уведомления, восстановление версии (строгий режим), счётчик и список; потеря доступа, Trash, purge, удаление из пространства убирают элемент; ни название, ни текст чужого документа не в ответе; настройка отключает тип; слияние ответов; очистка.
2. `e2e/notifications/` (`playwright.config.ts`, `global-teardown.ts`, `notifications.e2e.ts`) по образцу `e2e/spaces/` и `e2e/comments/`: порты 3100/3101, пользователи с префиксом `e2e-notifications-<tag>-`, удаление в `backend/src/scripts/e2e-notifications-database.ts`, снимки в `e2e/notifications/results/` (в `.gitignore`). Сценарий: владелец и зритель, зритель без открытого документа видит колокол с числом после упоминания и ответа, открывает, число падает; повышение роли; потеря доступа убирает элемент.
3. Скрипт `e2e:notifications` в корневом `package.json`.
4. Замер: опрос `GET /notifications/unread-count` и список на пользователе с 500 уведомлениями (`bench:notifications`, строки с меткой, удаляются в конце); результат записать в тикет.
5. `CLAUDE.md`: «Verification of notifications».

## Где в коде

- Образцы: `backend/src/packages/collaboration/collaboration-comments-process.test.ts`, `e2e/spaces/`, `e2e/comments/`, `backend/src/scripts/e2e-spaces-database.ts`, `backend/src/scripts/benchmark-spaces.ts`.
- Новый: `e2e/notifications/`, `backend/src/scripts/e2e-notifications-database.ts`, `backend/src/scripts/benchmark-notifications.ts`.
- `package.json`, `.gitignore`, `CLAUDE.md`.

## Тесты

- Отдельный процесс не даёт вызвать `settled()`: строки уведомлений проверяются опросом `GET /notifications` с таймаутом (например, до 5 с), а не сразу после ответа на запись.
Сама проверка. Не входит в `pnpm test`, gate и CI, как `pnpm e2e:spaces`.

## Долг из тикета 03

- Нет теста на документ в корзине для получателей `comment-reply` (`findReplyRecipientIds`) и `document-restored` (`findEditorIds`): условие `trashed_at is null` можно убрать без падения тестов (verify-03, low). Покрыть в тесте на отдельном процессе: ответ и восстановление документа, перенесённого в корзину между записью и опросом, не дают строк в списке участнику.

## Критерии приёмки

- [ ] `pnpm e2e:notifications` проходит локально, пользователи удалены в конце.
- [ ] Процессный тест проходит и не оставляет строк.
- [ ] Ни одно уведомление не раскрывает документ после потери доступа, Trash или purge.
- [ ] Замер записан в тикет и не противоречит пределам ADR.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
