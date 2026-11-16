# 03 — Производители уведомлений: доступ, пространство, ответ, восстановление (backend)

Type: task
Status: done 2026-11-16T14:18Z
PR: #151
Branch: notifications/03
Blocked by: 02
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Доменные сервисы после коммита сообщают пакету `notifications`, а тот записывает уведомления четырёх типов: `document-access`, `space-access`, `comment-reply`, `document-restored`. Упоминания — тикет 04.

## Срез работ

1. Доступ к документу и пространству (развилка 7 спеки): новые узкие интерфейсы `IDocumentAccessGrantListener` в `document-sharing` (`libs/interfaces/document-access-grant-listener.interface.ts`, `onDocumentAccessGranted({ documentId, userId, actorId, previousRole, role })`) и `ISpaceAccessGrantListener` в `spaces` (`libs/interfaces/space-access-grant-listener.interface.ts`, `onSpaceAccessGranted({ spaceId, userId, actorId, previousRole, role })`) с `setAccessGrantListener`, как у `setAccessListener`. `previousRole` — **действующая** роль (`document_members.role`, `space_members.role`), `actorId` — владелец. Для `join` документа репозиторий получает `previousRole` и `owner_id` одним оператором: `returning document_id as "documentId", old.role as "previousRole", role, (select owner_id from locked_document) as "ownerId"` (PostgreSQL 18; `owner_id` добавляется в `select` CTE); `updateMemberRole` — тем же приёмом. `DocumentSharingService.updateMember` и `join` зовут слушатель после коммита только при первом доступе (`previousRole === null`) или повышении роли; не при понижении, повторе, `deleteMember` и входе владельца. `SpaceService.join` и смена роли участника зовут слушатель один раз на действие; `SpaceAccessService.announce` и `IDocumentAccessListener` не меняются и в `document-access` не ведут. Прежнюю роль пространства `SpaceService.updateMember` читает `findMemberRole` в той же транзакции после `lockOwnedSpace`, до `updateMemberRole`; `join` пространства берёт `held` и `now`, уже имеющиеся в коде.
2. Ответ в треде: новый интерфейс `IDocumentCommentWriteListener` (`libs/interfaces/document-comment-write-listener.interface.ts`) с `onCommentWritten({ documentId, threadId, commentId, authorId, kind, addedMentionIds })`, `kind` — `thread`, `reply` или `edit`, setter `setWriteListener`; `IDocumentCommentListener` не меняется (его слот занят реестром комнат). Зовётся рядом с `announce` в `createThread`, `reply` и `edit` только для новой записи, `insertComment` возвращает id комментария; `addedMentionIds` до тикета 04 пуст. Адресаты `comment-reply` — авторы остальных комментариев треда (владелец, не писавший в треде, не получает) с текущим доступом, не автор ответа, из них вычитаются упомянутые, получившие `mention` (до тикета 04 вычитать нечего); слияние непрочитанных ответов одного треда делает `NotificationService.record` (тикет 02).
3. Восстановление: новый `IDocumentRestoreListener` (`document-versions/libs/interfaces/`, setter `setRestoreListener`) с `onDocumentRestored({ documentId, actorId })`; `restore` зовёт его после выхода из `restoreCoordinator.exclusive` и только когда **этот вызов сам** заменил документ: признак выставляет колбэк коммита `room.replace` там, где возвращает `replaced: true`, а не исход ответа (повтор сохранённой операции тоже отвечает `restored`, `already-current` не зовёт); адресаты — участники с действующей ролью `editor`, не `viewer`, не актор, одной транзакцией.
4. Барель `notifications` подключает реализации через setter'ы; пакеты `document-sharing`, `spaces`, `document-comments`, `document-versions` пакет `notifications` не импортируют. Слушатели зовутся после коммита **без `await`** (ADR-0021, решение 2): `.catch` и `toSafeLogEntry`, ответ не меняется и не ждёт записи; производитель держит множество незавершённых записей и отдаёт `settled()`, которого ждут тесты.
5. `CLAUDE.md`: раздел «Notification producers».

## Где в коде

- `backend/src/packages/document-sharing/document-sharing.service.ts` (`updateMember`, `join`), `document-sharing.repository.ts` (`join`, `updateMemberRole`: `previousRole`, `owner_id`), `libs/interfaces/document-access-listener.interface.ts` (образец, не меняется), новый `libs/interfaces/document-access-grant-listener.interface.ts`.
- `backend/src/packages/spaces/space.service.ts` (`join`, смена роли; вызовы `announce` на строках около 356, 392, 462), `space-access.service.ts` (не меняется), новый `libs/interfaces/space-access-grant-listener.interface.ts`.
- `backend/src/packages/document-comments/document-comment.service.ts` (создание комментария, после коммита), `document-comment.repository.ts` (`insertComment` возвращает id), новый `libs/interfaces/document-comment-write-listener.interface.ts` (`libs/interfaces/document-comment-listener.interface.ts` не меняется).
- `backend/src/packages/document-versions/document-version.service.ts` (`restore`), новый `libs/interfaces/document-restore-listener.interface.ts`.
- `backend/src/packages/notifications/` (из 02), `CLAUDE.md`.

## Тесты

- Слушатели вызываются без `await` (ADR-0021, решение 2): тест ждёт `settled()` барреля `notifications` перед проверкой строк уведомлений, а не полагается на ответ HTTP.
Реальная БД: первый доступ и повышение создают `document-access`; понижение, повтор, `deleteMember` и вход владельца — нет; один вход в пространство с десятью документами даёт один `space-access` и ни одного `document-access`; ответ идёт авторам треда, не автору и не владельцу, не писавшему в треде; `previousRole` — действующая роль (участник пространства, чья прямая роль стала `editor`, а действующая уже была `editor`, события не даёт); `already-current` и повтор сохранённой операции (тот же `operationId`) не создают `document-restored`, `viewer` его не получает; сбой слушателя не меняет ответ, а ответ комментария не ждёт записи уведомлений; запись комнаты не задерживается.

## Критерии приёмки

- [ ] Четыре типа создаются по спеке, автору действия уведомления нет.
  - evidence: review pass · PR #151 · - - · 760e4cc
- [ ] Один вход или смена роли в пространстве даёт ровно одно `space-access`.
  - evidence: review pass · PR #151 · - - · 760e4cc
- [ ] `IDocumentAccessListener` и поведение комнаты при смене ролей не изменились.
  - evidence: review pass · PR #151 · - - · 760e4cc
- [ ] Пакеты доменов не импортируют `notifications`.
  - evidence: review pass · PR #151 · - - · 760e4cc
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
  - evidence: review pass · PR #151 · - - · 760e4cc

gate: VERIFIED — PR #151, merge-коммит 30b8b58 (verify-03 с первого круга: гейт fast зелёный, 101 тест; мутанты «уведомлять при любой роли» и «уведомлять при любом restored» пойманы).
