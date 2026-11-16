# 03 — Производители уведомлений: доступ, пространство, ответ, восстановление (backend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/03
Blocked by: 02
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Доменные сервисы после коммита сообщают пакету `notifications`, а тот записывает уведомления четырёх типов: `document-access`, `space-access`, `comment-reply`, `document-restored`. Упоминания — тикет 04.

## Срез работ

1. Доступ к документу и пространству (развилка 7 спеки): новые узкие интерфейсы `IAccessGrantListener` в `document-sharing` (`onDocumentAccessGranted({ documentId, userId, actorId, previousRole, role })`) и в `spaces` (`onSpaceAccessGranted({ spaceId, userId, actorId, previousRole, role })`) с setter'ами, как у `setAccessListener`. `DocumentSharingService.updateMember` и `join` зовут слушатель после коммита только при первом доступе (`previousRole === null`) или повышении роли; не при понижении, повторе, `deleteMember` и входе владельца. `SpaceService.join` и смена роли участника зовут слушатель один раз на действие; `SpaceAccessService.announce` и `IDocumentAccessListener` не меняются и в `document-access` не ведут. Прежнюю роль сервисы читают в той же транзакции до записи новой.
2. Ответ в треде: событие создания комментария (`onCommentCreated({ documentId, threadId, commentId, authorId, isReply })`) в `IDocumentCommentListener` рядом с `onCommentThreadChanged`; адресаты — авторы остальных комментариев треда с текущим доступом, не автор ответа; слияние непрочитанных ответов одного треда делает `NotificationService.record` (тикет 02).
3. Восстановление: после коммита `DocumentVersionService.restore` с результатом `restored` (не `already-current`) событие `onDocumentRestored({ documentId, actorId })`; адресаты — участники с ролью `editor`, не `viewer`, не актор.
4. Барель `notifications` подключает реализации через setter'ы; пакеты `document-sharing`, `spaces`, `document-comments`, `document-versions` пакет `notifications` не импортируют. Слушатель, который бросил, логируется через `toSafeLogEntry`, ответ не меняется.
5. `CLAUDE.md`: раздел «Notification producers».

## Где в коде

- `backend/src/packages/document-sharing/document-sharing.service.ts` (`updateMember`, `join`), `libs/interfaces/document-access-listener.interface.ts` (образец, не меняется).
- `backend/src/packages/spaces/space.service.ts` (`join`, смена роли; вызовы `announce` на строках около 356, 392, 462), `space-access.service.ts`.
- `backend/src/packages/document-comments/document-comment.service.ts` (создание комментария, после коммита), `libs/interfaces/document-comment-listener.interface.ts`.
- `backend/src/packages/document-versions/document-version.service.ts` (`restore`).
- `backend/src/packages/notifications/` (из 02), `CLAUDE.md`.

## Тесты

Реальная БД: первый доступ и повышение создают `document-access`; понижение, повтор, `deleteMember` и вход владельца — нет; один вход в пространство с десятью документами даёт один `space-access` и ни одного `document-access`; ответ идёт авторам треда, не автору; `already-current` не создаёт `document-restored`, `viewer` его не получает; сбой слушателя не меняет ответ; запись комнаты не задерживается.

## Критерии приёмки

- [ ] Четыре типа создаются по спеке, автору действия уведомления нет.
- [ ] Один вход или смена роли в пространстве даёт ровно одно `space-access`.
- [ ] `IDocumentAccessListener` и поведение комнаты при смене ролей не изменились.
- [ ] Пакеты доменов не импортируют `notifications`.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
