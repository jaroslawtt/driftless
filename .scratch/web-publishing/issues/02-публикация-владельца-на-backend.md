# 02 — Backend владельца: таблица публикаций, снимок, `trash` с `unpublishedIds`, выключатель

Type: task
Status: done 2026-11-22T01:00Z
PR: #280
Blocked by: 01
Source: ../spec.md (решения 1–3, 9, 15, 16; «Риски» — чистильщик); docs/product/critic/web-publishing-2026-11-22.md (замечание 1); ADR-0029

## Суть

Владелец может опубликовать документ, обновить снимок и снять публикацию через API; Корзина,
удаление навсегда, ночная очистка и удаление аккаунта снимают её сами, а ответ переноса в
Корзину говорит фронтенду, какие публикации сняты. Гостевых маршрутов ещё нет (тикет 03), и
выключатель `WEB_PUBLISHING_ENABLED` стоит в `false`: в main ни один маршрут эпика не работает.

## Срез работ

1. Пакет `backend/src/packages/document-publications/` (модель, сущность, репозиторий, сервис,
   контроллер, барель) и контракты в `shared/src/packages/document-publications/` (пути, DTO,
   схемы Zod `z.strictObject`).
2. Миграция `0024` из `db:generate`: таблица `document_publications` — `document_id` первичный
   ключ, внешний ключ на `documents` с `ON DELETE CASCADE`; `token` (`text`, уникальный индекс,
   `Token.generate()`, 43 символа base64url, хранится как есть); `title`; `content` (`jsonb`);
   `content_hash` (SHA-256 канонического JSON); `published_at`, `updated_at` (`timestamptz`).
3. Маршруты владельца под `/documents/:id/publication`, за `sessionPlugin`, по отказам
   ADR-0008 (без доступа, чужой, несуществующий и кривой id — 404, участнику 403, документ в
   Корзине 404, архив не мешает):
   - `GET` → `{ publication: { token, publishedAt, updatedAt, isCurrent } | null }`;
     `isCurrent` — равен ли `content_hash` хешу текущего содержимого (`findLive`, иначе
     сохранённого);
   - `PUT` (тело пусто или `{}`, не больше 1 KiB, иначе 413/422) — создаёт публикацию с новым
     токеном (201) или перезаписывает снимок, сохраняя токен (200); снимок —
     `DocumentService.findLive` (принятые комнатой и ещё не записанные изменения) или сохранённое
     содержимое, `sanitizeDocumentContent`, заголовок `getDocumentTitle`, хеш тем же
     каноническим helper, что у истории (`prepare-document-snapshot.helper.ts:11–39`, вынести в
     общий helper, не копировать);
   - `DELETE` → 204, также когда публикации нет.
     Порядок отказов: выключатель (404 до чтения сессии, как Google-маршруты `account`), 401,
     413/422, 404, 403, 404 Корзины, 429 (30 в минуту на пользователя, `RateLimiter`,
     `Retry-After`, `PUT` и `DELETE`). Публикация не меняет строку `documents` (`version`,
     `updated_at`), историю и `historySequence`.
4. Гонка с Корзиной: `PUT` в транзакции читает документ `FOR KEY SHARE` (не блокирует обычную
   запись комнаты) и проверяет владельца и `trashed_at is null`; перенос в Корзину держит
   `FOR UPDATE`. Публикация документа в Корзине не может остаться.
5. Корзина: `DocumentService.trash` в той же транзакции, что `updateLifecycle`, удаляет
   публикации переносимых документов (`DELETE … RETURNING document_id`) — один документ и
   набор до 50. `POST /documents/trash` отвечает 200 `{ unpublishedIds }` (повтор —
   `{ unpublishedIds: [] }`); archive, unarchive, restore, purge остаются 204. Restore
   публикацию не возвращает. Корзина снимает публикацию и при выключенном выключателе.
   Схема ответа в shared; `requestDocumentLifecycle` читает тело `trash` этой схемой, а
   `documentsTrashAction` отвечает `{ status: "success", unpublishedIds }` (тосты — тикет 05).
6. Удаление навсегда, `DocumentTrashPurger` и удаление аккаунта снимают публикацию каскадом по
   `document_id` (тест на каждый путь).
7. `GET /account/publications` (`account`-контроллер, за `sessionPlugin`, 404 при выключенном
   выключателе) → `{ items: [{ documentId, title, token, publishedAt, updatedAt }] }`: только
   свои документы, архив тоже, по `updated_at desc`.
8. Чистильщик вложений (ADR-0022, решение 6): проход 1 считает ссылками и
   `document_publications.content` документа, наравне с версиями.
9. Выключатель: `WEB_PUBLISHING_ENABLED` в схеме окружения (Zod, по умолчанию `false`),
   `config.webPublishing.enabled`; preload `backend/bun-test.setup.ts` закрепляет `"true"`, как
   закрепляет `HISTORY_RESTORE_ENABLED`, а тест выключенного случая строит свой контроллер;
   строка в `backend/.env.example`.
10. Логи: только событие, id и код; токен никогда.

## Где в коде

- `backend/src/packages/documents/document.service.ts:269` (`findLive`), `:324–337` (`trash`),
  `:352` (`purge`); `document.repository.ts:945` (`findLifecycleForUpdate`), `:977`
  (`updateLifecycle`), `:1058` (`deleteTrashed`), `:1113` (`deleteTrashedBefore`).
- `backend/src/packages/documents/document.controller.ts:186–211` (204 маршрутов жизненного
  цикла).
- `backend/src/packages/document-versions/libs/helpers/prepare-document-snapshot/prepare-document-snapshot.helper.ts:11–39`.
- `backend/src/packages/document-attachments/document-attachment.repository.ts:243–262`
  (ссылки текущего содержимого и версий).
- `backend/src/packages/document-sharing/` (образец маршрутов владельца и отказов 404/403).
- `backend/src/packages/account/account.controller.ts:421–422` (образец 404 выключенных
  маршрутов).
- `backend/src/libs/packages/config/libs/validation-schemas/environment.validation-schema.ts:108`,
  `config.package.ts:57`, `backend/bun-test.setup.ts:38`.
- `backend/src/libs/packages/server-application/server-application.ts:34–44` (контроллеры
  `/documents`).
- `frontend/src/packages/documents/libs/helpers/request-document-lifecycle.helper.ts:64–65`,
  `frontend/src/packages/documents/libs/actions/documents-trash.action.ts`.

## Тесты

Сначала падающие (новый `document-publications.test.ts`, случаи Корзины в
`backend/src/packages/documents/documents.test.ts` и
`backend/src/packages/document-attachments/attachment-sweeper.test.ts` под его advisory lock
5005004, реальный `driftless_test`): `PUT` владельца 201 и повтор 200 с
тем же токеном; участнику 403, чужому 404, в Корзине 404; снимок содержит не записанное
изменение открытой комнаты; `documents.version` и `updated_at` не меняются; `isCurrent` false
после правки; `trash` → 200 `{ unpublishedIds }`, повтор `[]`, Restore без публикации; гонка
`PUT` и `trash`; каскад purge, очистки Корзины и аккаунта; картинка, названная только снимком,
старше 7 дней не удаляется; выключатель — все маршруты эпика 404.

## Критерии приёмки

- [ ] Миграция `0024` создана `db:generate` и применяется: `pnpm --filter @driftless/backend
    test` exit 0 на чистом прогоне.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] Только владелец публикует, обновляет и снимает: участник (editor, viewer) — 403, чужой
      и кривой id — один 404, документ в Корзине — 404; тест каждого случая.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] `PUT` повторно сохраняет токен; `DELETE` и новый `PUT` дают новый токен; снимок берёт
      `findLive`; строка `documents` (`version`, `updated_at`) и история не меняются — тест.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] `POST /documents/trash` → 200 `{ unpublishedIds }` (схема в shared), набор до 50, повтор
      `[]`; остальные маршруты жизненного цикла — 204; Restore публикацию не возвращает — тест.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] Ни при какой гонке `PUT` и `trash` публикация документа в Корзине не остаётся (тест с
      двумя транзакциями в обоих порядках).
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] Purge, `DocumentTrashPurger` и удаление аккаунта удаляют публикацию каскадом — тест.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] Чистильщик оставляет картинку, на которую ссылается только снимок публикации, — тест в
      `attachment-sweeper.test.ts` (без учёта снимков он красный).
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-attachments/attachment-sweeper.test.ts` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] `WEB_PUBLISHING_ENABLED=false` — маршруты `/documents/:id/publication` и
      `GET /account/publications` 404 до чтения сессии; по умолчанию `false`; preload
      закрепляет `"true"` — тест конфига и контроллера.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] 429 с `Retry-After` после 30 `PUT`/`DELETE` в минуту одного пользователя — тест с
      замороженными часами.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] Ни одна строка лога сервиса не содержит токен — тест со шпионом `console`.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
  - evidence: gate pass · `gate fast` exit 0 · mac - · c7f7a1c365ba58db4a0603452f932fb5c3ec505c
  - evidence: review pass · PR #280 · - - · 93421708dd101dfeefe9aab0ae2d0ddbdc1c044a

## Проверка

- `docker compose up -d`; `pnpm --filter @driftless/backend test` — exit 0.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.

## Вне тикета

- Гостевые маршруты `GET /published/…` (тикет 03), страница `/p/[token]` (04), диалог,
  тосты и `/settings` (05); выключатель остаётся `false` до тикета 05.

## Результат

Сделано в ветке `web-publishing/02`.

- Миграция **0024** `document_publications` (из `db:generate`): `document_id` — первичный ключ с каскадом от `documents`, уникальный `token`, `title`, `content`, `content_hash`, `published_at`, `updated_at`.
- Пакет `backend/src/packages/document-publications/` и контракты `shared/src/packages/document-publications/`: `GET`, `PUT`, `DELETE /documents/:id/publication`, `GET /account/publications`. Отказы по ADR-0008 (участнику 403, чужой, кривой id и Корзина — 404), лимит 30 в минуту (`RateLimiter`, `Retry-After: 2`), порядок: выключатель, 401, 413/422, 404, 403, Корзина, 429.
- Снимок берёт `DocumentService.findLive`, иначе сохранённое содержимое; строка `documents` и история не меняются. Хеш — тот же канонический JSON, что у истории: вынесен в `backend/src/libs/helpers/canonical-json/`, не скопирован.
- Гонка с Корзиной: `PUT` читает документ `FOR KEY SHARE` в транзакции записи, Корзина держит `FOR UPDATE`; тест с двумя транзакциями в обоих порядках.
- `POST /documents/trash` → 200 `{ unpublishedIds }` (публикации удаляются в той же транзакции, что `updateLifecycle`); archive, unarchive, restore, purge — по-прежнему 204. Фронтенд: `requestDocumentLifecycle` читает ответ схемой, `documentsTrashAction` отдаёт `unpublishedIds` (нечитаемое тело — `[]`: перенос состоялся). Тосты — тикет 05.
- Purge, `DocumentTrashPurger`, удаление аккаунта — каскад; тест на каждый путь. Чистильщик вложений считает снимок ссылкой (тест красный без этого учёта).
- `WEB_PUBLISHING_ENABLED` (по умолчанию `false`, `config.webPublishing.enabled`); preload закрепляет `"true"`; 404 до чтения сессии проверяет тест с собственными контроллерами.
- Логи: сервис не пишет строк, токен не может попасть в лог (тест со шпионом `console`).
- Существующие тесты, ждавшие 204 от `trash`, переведены на 200 (около 14 файлов).

Не проверено: гостевых маршрутов, страницы и интерфейса нет (тикеты 03–05); работа выключателя в `true` на реальном процессе не гонялась, только на `serverApp` с `app.request`.

Проверка (PR #280, VERIFIED, глубина low): замечаний к доработке нет. Отмечено (low, не блокирует):
- гонка «сначала Корзина» в `document-publications.test.ts:597-640` держит строку рукописной транзакцией (`SELECT … FOR UPDATE`, `UPDATE trashed_at`), а не `DocumentService.trash`; если настоящая Корзина перестанет брать `FOR UPDATE`, это заметит только порядок «сначала публикация»;
- `publish` тратит токен лимита (429) внутри транзакции после блокировки строки: `PUT`, чья запись упала позже, всё равно стоит токен.
