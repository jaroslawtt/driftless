# 03 — Живое уведомление о комментариях через комнату (backend + соединение)

Type: task
Status: open 2026-11-15T14:33Z
Branch: comments/03
Blocked by: 02
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Когда ветка меняется, все открытые соединения документа получают короткое
сообщение `COMMENTS = 5` с id ветки, её `version` и флагом удаления — без текста.
На клиенте соединение отдаёт это событие провайдеру страницы. Панели ещё нет
(тикет 04): здесь только доставка и её проверка.

## Срез работ

1. `shared`: `CollaborationYjsMessageType.COMMENTS = 5` с комментарием (только от
   сервера; клиент, не знающий его, пропускает); формат уведомления — как в ADR-0019,
   решение 3 (lib0: `varUint 5`, `varString threadId`, `varUint version`,
   `varUint flags`, бит 0 — ветка удалена); общий разбор в `shared` (имя
   схемы или функции выбирает тикет), поля `{ threadId, version, deleted }`. `COLLABORATION_PROTOCOL_VERSION` не меняется (ADR).
2. Реестр комнат реализует `IDocumentCommentListener` из тикета 02
   (`onCommentThreadChanged({ documentId, threadId, version, deleted })`); barrel `backend/src/packages/collaboration/collaboration.ts`
   подключает его через `documentCommentService.setChangeListener(collaborationRooms)`,
   как `setLifecycleListener`. Пакет комментариев collaboration не импортирует.
3. `ICollaborationRoom` получает `announceComment(notice)`; `YjsRoom` кодирует
   поля lib0 из ADR (`varUint 5`, `varString threadId`, `varUint version`,
   `varUint flags`) и шлёт каждому
   соединению комнаты, viewer'ам тоже. Нет открытой комнаты — ничего. Комната,
   которую держит restore (`hold`), или отсоединённая после restore — не шлёт
   (клиенты всё равно переподключатся и перечитают список). Сообщение сверх
   предела размера ADR не отправляется (лог).
4. Клиент: в `create-collaboration-connection.helper.ts` обработчик
   `provider.messageHandlers[CollaborationYjsMessageType.COMMENTS]` (как ACK):
   разбирает, проверяет схемой, вызывает `onCommentNotice(notice)`; нечитаемое
   сообщение пропускается с одним `console.warn`, соединение не рвётся. Событие
   «синхронизация состоялась» уже есть; провайдер на него тоже сообщает
   подписчикам «перечитать всё» (`onCommentsResync`).
5. `DocumentSaveProvider` (`document-save-provider.tsx`) отдаёт в контекст
   подписку `subscribeToComments(listener)` (оба события), без состояния React
   на каждое уведомление. Соединение `sendAfterLeaving` уведомлений не слушает.
6. `CLAUDE.md`: тип сообщения 5 в разделе комнаты и соединения.

## Где в коде

- `shared/src/packages/collaboration/libs/enums/collaboration-yjs-message-type.enum.ts`,
  `shared/src/packages/collaboration/libs/validation-schemas/`.
- `backend/src/packages/collaboration/libs/interfaces/collaboration-room.interface.ts`,
  `backend/src/packages/collaboration/libs/packages/yjs-protocol/yjs-room.package.ts`,
  `backend/src/packages/collaboration/libs/packages/room-registry/room-registry.package.ts`,
  `backend/src/packages/collaboration/collaboration.ts`.
- `backend/src/packages/document-comments/` (интерфейс слушателя из тикета 02).
- `frontend/src/_pages/document-editor/libs/helpers/create-collaboration-connection.helper.ts`,
  `frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`.
- Тесты: `backend/src/packages/collaboration/collaboration-yjs-room.test.ts`,
  `collaboration-room-registry.test.ts`, `collaboration.test.ts`;
  `frontend/src/_pages/document-editor/libs/helpers/create-collaboration-connection.helper.test.ts`.

## Тесты

Backend: комната шлёт сообщение 5 всем соединениям, viewer'у тоже, и не шлёт
закрытым; без открытой комнаты ничего не происходит и ошибки нет; комната в
удержании restore и отсоединённая не шлют; на реальном `Bun.serve` с
y-websocket-клиентом (`collaboration.test.ts`): `POST` ответа → второй клиент
получает уведомление с верной `version`; клиент без обработчика типа 5 продолжает
синхронизацию (правка проходит, ack приходит). Frontend: обработчик вызывает
подписчика с разобранным уведомлением; нечитаемое — пропуск без разрыва; после
переподключения — событие «перечитать всё»; соединение после ухода со страницы
уведомлений не отдаёт.

## Критерии приёмки

- [ ] Изменение ветки через HTTP доходит до всех открытых соединений документа, viewer'ов тоже, без текста и имён.
- [ ] Старый клиент (без обработчика типа 5) работает как прежде.
- [ ] `COLLABORATION_PROTOCOL_VERSION` не изменён; строгий режим restore работает как прежде.
- [ ] Провайдер страницы отдаёт подписку на уведомления и на «перечитать всё».
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода; CLAUDE.md обновлён.
