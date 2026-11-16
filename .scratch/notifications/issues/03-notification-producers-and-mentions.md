# 03 — Производители уведомлений и упоминания в комментариях (backend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/03
Blocked by: 02
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Доменные сервисы после коммита сообщают пакету `notifications`, а тот записывает уведомления: доступ к документу, доступ к пространству, ответ в треде, восстановление версии, упоминание. Комментарии получают упоминания (таблица, проверка доступа, `mentionable`).

## Срез работ

1. Слушатели после коммита, пакеты друг друга не импортируют (барель `notifications` подключает реализации через `set…Listener`, как коллаборация): `IDocumentAccessListener` или новый интерфейс выдачи доступа в `document-sharing` (вход по ссылке, повышение роли через `updateMember`), событие пространства в `spaces` (`join` и смена роли участника), событие восстановления в `document-versions` (только результат `restored`), событие создания комментария в `IDocumentCommentListener`. Слушатель, который бросил, логируется через `toSafeLogEntry`, ответ не меняется.
2. Адресаты по спеке: `comment-reply` авторам остальных комментариев треда с текущим доступом; `document-restored` участникам с ролью `editor`; ничего автору действия и владельцу его же ссылки.
3. Упоминания: таблица `document_comment_mentions (comment_id, user_id, start, end)` с каскадом, миграция из `db:generate`; поле `mentions` в запросах создания треда, ответа и правки комментария (shared-схемы в `shared/src/packages/document-comments/`, не более 20, диапазон внутри тела, `userId` с доступом к документу, иначе 422 `invalid-mention` без раскрытия документа); ответы комментария несут `mentions`.
4. `GET /documents/:id/mentionable?q=` любой роли с доступом: `{ id, fullName }`, без email, не более 10, по началу имени, без самого вызывающего.
5. Упомянутый получает `mention` вместо `comment-reply`; при правке уведомление только за новых.
6. `CLAUDE.md`: разделы «Notification producers» и дополнение «Comments storage and API».

## Где в коде

- `backend/src/packages/document-comments/document-comment.service.ts` (после коммита зовёт слушатель около `onCommentThreadChanged`), `document-comment.repository.ts`, `document-comment.controller.ts`, `libs/interfaces/document-comment-listener.interface.ts`.
- `backend/src/packages/document-sharing/document-sharing.service.ts` (`updateMember`, `join`), `libs/interfaces/document-access-listener.interface.ts`.
- `backend/src/packages/spaces/space.service.ts` (`join`, смена роли), `space-access.service.ts`.
- `backend/src/packages/document-versions/document-version.service.ts` (`restore`).
- `shared/src/packages/document-comments/libs/validation-schemas/`, `libs/constants/document-comment-error-code.constant.ts`.
- `backend/src/packages/notifications/` (из 02), `CLAUDE.md`.

## Тесты

Реальная БД: каждый тип создаётся нужным людям и только им; вход владельца по своей ссылке ничего не пишет; `already-current` не создаёт `document-restored`; упомянуть человека без доступа — 422, в ответе нет названия документа; `mentionable` не отдаёт email и чужих документов; правка не шлёт повторное `mention`; сбой слушателя не меняет ответ; запись комнаты не задерживается (комментарии по-прежнему не блокируют строку документа).

## Критерии приёмки

- [ ] Все пять типов создаются по спеке, автор действия уведомления не получает.
- [ ] Упоминание без доступа отвергнуто 422, тело комментария остаётся простым текстом.
- [ ] `mentionable` не отдаёт email; зритель его читает.
- [ ] Пакеты `document-comments`, `document-sharing`, `spaces`, `document-versions` не импортируют `notifications`.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
