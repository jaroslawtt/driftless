# 04 — Упоминания в комментариях (backend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/04
Blocked by: 03
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Комментарии получают упоминания: таблица, общие схемы, проверка доступа упомянутых, список кандидатов и производитель `mention`. Этот тикет идёт после 03: оба правят `document-comment.service.ts` и `document-comment-listener.interface.ts`, общих файлов в одной волне быть не должно.

## Срез работ

1. Таблица `document_comment_mentions (comment_id, user_id, start, end)` с каскадом по комментарию и пользователю, модель без импорта `config`, миграция из `pnpm --filter @driftless/backend db:generate`.
2. Общие схемы в `shared/src/packages/document-comments/`: поле `mentions` (`{ userId, start, end }`, не более 20, диапазоны в code points внутри тела, `z.strictObject`) в запросах создания треда, ответа и правки комментария; `mentions` в ответе комментария; код отказа `invalid-mention`.
3. Сервис: каждый `userId` должен иметь доступ к документу сейчас (владелец, `document_members`, в том числе через пространство), иначе 422 `invalid-mention` без названия документа и без раскрытия, кто существует; правка заменяет упоминания; запись упоминаний в той же транзакции, что комментарий, под теми же блокировками (строку документа не блокировать).
4. `GET /documents/:id/mentionable?q=` для любой роли с доступом: `{ id, fullName }`, без email, не более 10, поиск по началу имени, без самого вызывающего; 404 без доступа и для Trash.
5. Производитель `mention` через `onCommentCreated`/событие правки из тикета 03: упомянутый получает `mention` вместо `comment-reply` по тому же комментарию; при правке уведомление только за новых; не автору.
6. `CLAUDE.md`: дополнение «Comments storage and API» и «Notification producers».

## Где в коде

- `backend/src/packages/document-comments/document-comment.service.ts`, `document-comment.repository.ts`, `document-comment.controller.ts`, `libs/interfaces/document-comment-listener.interface.ts`, `libs/exceptions/`.
- `shared/src/packages/document-comments/libs/validation-schemas/`, `libs/constants/document-comment-error-code.constant.ts`, `libs/constants/document-comment-limit.constant.ts`.
- Новый: `backend/src/packages/document-comments/document-comment-mention.model.ts`.
- `backend/src/packages/notifications/` (из 02 и 03), `CLAUDE.md`.

## Тесты

Реальная БД: упомянуть человека без доступа — 422 и в ответе нет названия документа; `mentionable` не отдаёт email, зритель его читает, Trash — 404; правка не шлёт повторное `mention`; упомянутый получает один `mention`, а не `mention` и `comment-reply`; каскад при удалении комментария; запись комнаты не задерживается. Vitest для схем.

## Критерии приёмки

- [ ] Упоминание без доступа отвергнуто 422, тело комментария остаётся простым текстом.
- [ ] `mentionable` не отдаёт email; зритель его читает.
- [ ] `document-comments` не импортирует `notifications`.
- [ ] Миграция сгенерирована `db:generate`.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
