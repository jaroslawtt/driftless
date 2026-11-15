# 02 — Таблицы комментариев, контракты и REST API (backend)

Type: task
Status: done 2026-11-15T15:43Z
PR: #123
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
   число веток и комментариев, размер позиции), коды отказа 409
   (`DocumentCommentErrorCode`, `as const`, значения ровно как в ADR-0019,
   «API», «Коды ответов»: `generation-changed`, `thread-limit`, `total-limit`,
   `comment-limit`, `thread-resolved`, `operation-conflict`), DTO и Zod-схемы:
   тело комментария (trim, 1–2000 code points, без управляющих символов кроме
   `\n`), цитата (≤ 200 code points), якорь `{ start, end }` в base64,
   `requestId` (UUID в нижнем регистре), `ThreadSummary` / `ThreadDetail` с
   полями из ADR («API»: `commentCount`, `firstComment`, `author: { id,
fullName } | null` и т. д.). Экспорт из `shared/src/index.ts`.
2. Модели (`backend/src/packages/document-comments/`): `document_comment_threads`
   и `document_comments` **как в ADR-0019, «Модель данных»** (колонки, типы,
   check-ограничения, индексы, `request_id`, `version`); здесь только то, что
   должен сделать тикет: файлы моделей (`customType` для `bytea` — образец
   `document.model.ts`; модель импортирует только файлы моделей, правило
   drizzle-kit), каскады из ADR и миграция только из `db:generate`.
3. Репозиторий, сервис, контроллер под `/documents/:id/comments` (монтирование
   рядом с `documentVersionController` в
   `backend/src/libs/packages/server-application/server-application.ts`), все за
   `sessionPlugin`, тело ≤ 16 KiB (413 до чтения):
   - `GET /` — по ADR («API»): открытые ветки целиком, `?status=resolved&before=`
     — решённые страницами с курсором (`pageSize` ≤ 50, по умолчанию 20); ответ
     несёт текущий `generation`; поля `ThreadSummary` — как в ADR.
   - `GET /:threadId` — ветка со всеми комментариями.
   - `POST /` — новая ветка с первым комментарием (201; повтор `requestId` — 200
     с той же); `generation` не текущий — 409 `generation-changed`; позиции
     декодируются `Y.decodeRelativePosition`, размер ≤ предела, иначе 422;
     `requestId` с другим телом — 409 `operation-conflict`.
   - `POST /:threadId/comments` — ответ (201/200 по `requestId`).
   - `PATCH /:threadId/comments/:commentId { body }` — только автор, `edited_at`.
   - `DELETE /:threadId/comments/:commentId` — автор свой, владелец любой;
     первый комментарий удаляет ветку (владелец или автор ветки без чужих
     ответов, иначе 403).
   - `POST /:threadId/resolve`, `POST /:threadId/reopen` — владелец, editor,
     автор ветки; повтор в уже достигнутое состояние — 200 без записи и без
     изменения `version` (ADR-0019, решение 5). Каждая реальная запись
     поднимает `version` ветки и `updated_at` (решение 8).
4. Доступ: текущий доступ к документу (`findAccessible` / `findAccessibleVersion`
   в `document.repository.ts` или их аналог в транзакции); Trash — 404 всем, владельцу
   тоже; архив не мешает; ветка чужого документа — 404.
5. Пределы — под транзакционной advisory-блокировкой по документу (ADR), 409 с
   кодом до вставки. Частота: корзина токенов на пользователя в памяти
   (30 записей в минуту), сверх — 429 `{ message }`; в `HttpCode`
   (`backend/src/libs/enums/http-code.enum.ts`) добавить `TOO_MANY_REQUESTS: 429`.
6. Сервис вызывает необязательный слушатель
   `IDocumentCommentListener.onCommentThreadChanged({ documentId, threadId,
version, deleted })` (ADR-0019, решение 3) после commit (интерфейс в этом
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
  - evidence: test-run pass · `pnpm --filter @driftless/backend db:generate` migration 0014 and bun test document-comments exit 0 · mac - · 3ce80b682167dab825d9a6a89294273c69343a31
- [ ] Все маршруты проверяют текущий доступ; Trash — 404 всем; права правки, удаления и resolve — по ADR.
  - evidence: test-run pass · `bun test src/packages/document-comments` role matrix, Trash, archive exit 0 · mac - · 3ce80b682167dab825d9a6a89294273c69343a31
- [ ] Пределы и частота отказывают до записи (409/413/422/429), параллельные вставки не превышают пределов.
  - evidence: test-run pass · `bun test src/packages/document-comments` limits, parallel inserts, 429 exit 0 · mac - · 3ce80b682167dab825d9a6a89294273c69343a31
- [ ] Повтор `requestId` идемпотентен.
  - evidence: test-run pass · `bun test src/packages/document-comments` requestId repeat exit 0 · mac - · 3ce80b682167dab825d9a6a89294273c69343a31
- [ ] Слушатель изменений вызывается только после commit.
  - evidence: test-run pass · `bun test src/packages/document-comments` listener after commit exit 0 · mac - · 3ce80b682167dab825d9a6a89294273c69343a31
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода; CLAUDE.md обновлён.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 3ce80b682167dab825d9a6a89294273c69343a31

## Результат

- Миграция `0014_even_arachne` (из `db:generate`): `document_comment_threads` и
  `document_comments`, каскады и `set null` как в ADR-0019, check-ограничения и
  индексы; `documents` не менялась. `bytea` экспортирован из `document.model.ts`.
- `shared/src/packages/document-comments/`: пути, `DocumentCommentLimit`,
  `DocumentCommentErrorCode`, схемы тела, цитаты, якоря, `requestId`, запроса списка
  (курсор решённых — `updated_at` с микросекундами и id) и ответов; тест рядом.
- `backend/src/packages/document-comments/`: модели, сущность, репозиторий, сервис,
  контроллер, barrel; смонтирован после `documentVersionController`. Доступ читается
  в транзакции запроса без блокировки строки `documents`; Trash — 404 всем, архив не
  мешает. Пределы — под `pg_advisory_xact_lock(hashtextextended(...))`, потом строка
  ветки `FOR UPDATE`; тест на параллельные вставки у предела (ветки и комментарии).
- Частота: `TokenBucket` перенесён в `backend/src/libs/packages/token-bucket/`
  (websocket-пакет реэкспортирует его), корзина на пользователя в сервисе, простаивающие
  корзины сметаются через минуту; 429 с `Retry-After: 2` (`TOO_MANY_REQUESTS` в
  `HttpCode`). Ответы 409 несут `code` через `HTTPException` с готовым телом.
- Слушатель `IDocumentCommentListener` и `setChangeListener` готовы, вызов — после
  commit, ошибка логируется; подключает тикет 03.
- Позиции якоря проверяются на сервере: декодируются, кодируются обратно в те же
  байты и указывают в `"default"` или его элемент.
- Проверка: `pnpm typecheck`, `pnpm lint`, `pnpm test` — код выхода 0 (vitest 2181,
  `bun test` 538 тестов, из них 20 новых в `document-comments.test.ts`).

### Долги после проверки (PR #123, VERIFIED)

- Рассмотреть [low]: токен частоты берётся до проверки доступа
  (`document-comment.service.ts`, `takeWriteToken` в `createThread`, `reply`, `edit`,
  `deleteComment`, `changeStatus`): 404 по недоступному документу или документу в
  Trash и повтор без записи тратят 30 записей в минуту пользователя. ADR-0019 момент
  не задаёт.
- Отмечено [low]: у очистки простаивающих корзин частоты нет своего теста.
- Решено без владельца, подтвердить: `TokenBucket` перенесён из пакета collaboration в
  `backend/src/libs/packages/token-bucket/` (ADR-0019 запрещает пакету комментариев
  импортировать collaboration).
- Известное ограничение: доступ читается без блокировки строки `documents`
  (решение 8); Trash, закоммиченный между чтением и вставкой, оставит невидимый
  комментарий, который вернётся после Restore. Повтор `requestId` после правки
  первого комментария автором — 409 `operation-conflict`, а не 200.
