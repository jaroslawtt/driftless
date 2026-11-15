# 02 — Таблицы комментариев, контракты и REST API (backend)

Type: task
Status: open 2026-11-15T14:33Z
Branch: comments/02
Blocked by: 01
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Хранить ветки и комментарии в своих таблицах и дать HTTP API для чтения,
создания, ответа, правки, удаления, resolve и reopen с правами, пределами и
частотой из ADR. Живой доставки здесь нет (тикет 03), интерфейса нет (04–05).
Содержимое документа, комната, история и поиск не меняются.

## Срез работ

1. `shared/src/packages/document-comments/` по чек-листу `.claude/architecture.md`
   §8: `DocumentCommentsApiPath`, `DocumentCommentLimit` (`as const`: длины,
   число веток и комментариев, размер позиции), коды отказа
   (`DocumentCommentErrorCode`, `as const`: `limit-open-threads`,
   `limit-threads`, `limit-comments`, `generation-changed`, `forbidden`, …),
   DTO и Zod-схемы: тело комментария (trim, 1–2000 code points, без управляющих
   символов кроме `\n`), цитата (≤ 200 code points), якорь `{ start, end }` в
   base64, `requestId` (UUID), ответы `{ generation, threads }`, ветка с
   комментариями, `author: { id, fullName } | null`. Экспорт из `shared/src/index.ts`.
2. Модели (`backend/src/packages/document-comments/`):
   `document_comment_threads` (`id`, `document_id` → documents cascade,
   `author_id` → users set null, `generation uuid`, `anchor_start`/`anchor_end`
   `bytea` — `customType`, как в `document.model.ts`, `quote`, `status` text с
   check `open|resolved`, `resolved_by` set null, `resolved_at`, `version`
   integer, `created_at`, `updated_at`; индекс `(document_id, status, created_at)`)
   и `document_comments` (`id`, `thread_id` cascade, `document_id` cascade,
   `author_id` set null, `body`, `request_id uuid`, `created_at`, `edited_at`;
   частичный уникальный индекс `(author_id, request_id) where request_id is not null`,
   индекс `(thread_id, created_at)`). Модель импортирует только файлы моделей
   (правило drizzle-kit). Миграция только из `db:generate`.
3. Репозиторий, сервис, контроллер под `/documents/:id/comments` (монтирование
   рядом с `documentVersionController` в
   `backend/src/libs/packages/server-application/server-application.ts`), все за
   `sessionPlugin`, тело ≤ 16 KiB (413 до чтения):
   - `GET /` — открытые ветки целиком: метаданные, якорь, цитата, первый
     комментарий, `replyCount`, `lastActivityAt`; `?status=resolved&before=` —
     решённые страницами по 50 с курсором; ответ несёт текущий `generation`.
   - `GET /:threadId` — ветка со всеми комментариями.
   - `POST /` — новая ветка с первым комментарием (201; повтор `requestId` — 200
     с той же); `generation` не текущий — 409 `generation-changed`; позиции
     декодируются `Y.decodeRelativePosition`, размер ≤ предела, иначе 422.
   - `POST /:threadId/comments` — ответ (201/200 по `requestId`).
   - `PATCH /:threadId/comments/:commentId { body }` — только автор, `edited_at`.
   - `DELETE /:threadId/comments/:commentId` — автор свой, владелец любой;
     первый комментарий удаляет ветку (владелец или автор ветки без чужих
     ответов, иначе 403).
   - `POST /:threadId/resolve`, `POST /:threadId/reopen` — владелец, editor,
     автор ветки; повтор — 200 без изменения `version`.
     Каждая запись поднимает `version` ветки и `updated_at`.
4. Доступ: текущий доступ к документу (`findAccessible` / `findAccessibleVersion`
   в `document.repository.ts` или их аналог в транзакции); Trash — 404 всем, владельцу
   тоже; архив не мешает; ветка чужого документа — 404.
5. Пределы — под транзакционной advisory-блокировкой по документу (ADR), 409 с
   кодом до вставки. Частота: корзина токенов на пользователя в памяти
   (30 записей в минуту), сверх — 429 `{ message }`; в `HttpCode`
   (`backend/src/libs/enums/http-code.enum.ts`) добавить `TOO_MANY_REQUESTS: 429`.
6. Сервис вызывает необязательный слушатель `IDocumentCommentListener.onThreadChanged({
documentId, threadId, version, isDeleted })` после commit (интерфейс в этом
   пакете, вызывающий — в тикете 03; здесь только интерфейс, `set…Listener` и вызов,
   ошибка слушателя логируется `toSafeLogEntry`, ответ не меняется).
7. `CLAUDE.md`: новые таблицы, маршруты, пределы.

## Где в коде

- Новый `shared/src/packages/document-comments/`; `shared/src/index.ts`.
- Новый `backend/src/packages/document-comments/` (образец по слоям —
  `backend/src/packages/document-versions/`: model, entity, repository, service,
  controller, barrel `document-versions.ts`).
- `backend/src/packages/documents/document.repository.ts` (доступ),
  `backend/src/packages/documents/document.model.ts` (образец `customType` bytea),
  `backend/src/libs/packages/server-application/server-application.ts`,
  `backend/src/libs/enums/http-code.enum.ts`,
  `backend/src/packages/collaboration/libs/packages/websocket/token-bucket.package.ts`
  (образец корзины), `backend/drizzle/`.
- Тесты рядом: новый `backend/src/packages/document-comments/document-comments.test.ts`
  (образец `document-versions.test.ts`).

## Тесты

Юнит (`shared`): схемы тела (trim, пустое, 2000/2001 code points, эмодзи,
управляющие символы, `\n` разрешён), цитаты, якоря, `requestId`.
Интеграция (`bun test`, `driftless_test`, удаляют только свои строки): матрица
ролей (владелец, editor, viewer, посторонний, удалённый участник) на каждом
маршруте; Trash — 404 владельцу и участнику; архив — работает; purge удаляет
ветки; удаление пользователя оставляет комментарий с `author: null`; повтор
`requestId` — 200 без второй строки; чужой `generation` — 409; пределы ветки и
комментариев — 409 до вставки (параллельные вставки на пределе не превышают его);
429 сверх частоты; 413 и 422; ветка чужого документа — 404; `version` растёт на
каждую запись; слушатель вызывается после commit и не вызывается при отказе;
`GET /documents/:id`, история и `search_text` не меняются от комментариев.

## Критерии приёмки

- [ ] Миграция из `db:generate` добавляет две таблицы с каскадами и индексами; таблица `documents` не меняется.
- [ ] Все маршруты проверяют текущий доступ; Trash — 404 всем; права правки, удаления и resolve — по ADR.
- [ ] Пределы и частота отказывают до записи (409/413/422/429), параллельные вставки не превышают пределов.
- [ ] Повтор `requestId` идемпотентен.
- [ ] Слушатель изменений вызывается только после commit.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода; CLAUDE.md обновлён.
