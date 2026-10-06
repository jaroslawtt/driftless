# 01 — Websocket-сервер, ticket, комнаты Yjs и хранение состояния

Type: task
Status: open
Blocked by: —
Source: [ADR-0010](../../../docs/adr/0010-real-time-collaboration-crdt.md), решения 1–10

## Суть

Backend получает websocket-endpoint `GET /collaboration/yjs/:documentId`, через который
несколько клиентов `y-websocket` правят один документ в реальном времени. Вход — по
одноразовому ticket из `POST /documents/:id/collaboration-ticket`. Комната документа
живёт в памяти процесса, принимает правки только от owner'а и editor'а, проверяет каждую
правку shared-схемой и пишет состояние Y.Doc в базу вместе с выведенными из него
`content`, `title` и `excerpt`. Документ, который ещё не открывался совместно, комната
строит из `content` сама. Frontend в этом тикете не меняется: всё проверяется
bun tests с настоящим сервером и клиентами `y-websocket`.

Тикет самый большой в эпике. Если по ходу он не помещается в один PR, делить по слоям
ADR-0010, решение 2: (а) shared helper'ы и колонка с ленивой миграцией, (б) транспорт,
ticket и Yjs-комната.

## Срез работ

1. Shared (`shared/src/packages/`):
   - новый пакет `collaboration/` (или раздел в `documents/`, решить при работе):
     константа имени фрагмента `"default"`, `CollaborationApiPath`
     (`/collaboration`, `/:protocol/:documentId`), `CollaborationCloseCode`
     (`as const`, коды из решения 9), DTO и Zod-схема ответа ticket
     `{ ticket, expiresAt, access }`, запроса `{ schemaVersion }`;
   - `getDocumentSchemaVersion()` — короткий хеш отсортированных `DocumentNodeType` и
     `DocumentMarkType`;
   - `documentContentToYXmlFragment(content, fragment)` и
     `yXmlFragmentToDocumentContent(fragment)` — без ProseMirror, в формате `y-tiptap`
     (ADR-0010, решение 6). Второй убирает пустые `attrs` у marks;
   - `yjs` 13.6.33 в `shared/package.json`, ровно.
2. Backend, база (`backend/src/packages/documents/`):
   - `document.model.ts`: `collaborationState: bytea("collaboration_state")` через
     `customType` (в `drizzle-orm` 0.45.3 `bytea` нет), nullable;
   - миграция `0006` из `db:generate`;
   - репозиторий: чтение состояния с доступом (`findAccessible` + колонка, только для
     комнаты), `saveCollaborationState({ id, state, content, title, excerpt })` —
     один `UPDATE` с `version + 1` и `updated_at = now()`, возвращает, нашлась ли строка;
     `initCollaborationState` — `UPDATE … WHERE collaboration_state IS NULL`;
   - `PATCH /documents/:id` у документа с `collaboration_state IS NOT NULL` — `409`
     с текущей версией (временная защита до тикета 03, ADR-0010, решение 11).
3. Backend, ticket (`backend/src/packages/collaboration/`, новый пакет по
   `.claude/architecture.md`):
   - `POST /documents/:id/collaboration-ticket` за `sessionPlugin`, тело
     `{ schemaVersion }` до 1 KiB; ответ `{ ticket, expiresAt, access }`; нет доступа —
     `404` как в `document.service.ts:189-197`. Маршрут монтируется под `/documents`
     рядом с `documentSharingController`
     (`server-application/server-application.ts:13-19`);
   - хранилище ticket в памяти: Map по SHA-256, 30 s, одно использование, с `userId`,
     `documentId`, хешем токена сессии, `schemaVersion`. Токен — `generate()` из
     `backend/src/libs/packages/token/`.
4. Backend, транспорт (`backend/src/packages/collaboration/`):
   - маршрут `GET /collaboration/:protocol/:documentId` (`ApiPath.COLLABORATION` в
     `shared/src/libs/enums/api-path.enum.ts`): проверка `Origin` против
     `FRONTEND_ORIGIN`, ticket, сессия, доступ (роль из базы), версия схемы; отказ —
     HTTP `401`/`403`/`404` до upgrade; затем `server.upgrade(request, { data })`, где
     `server` — `c.env` (Bun передаёт его вторым аргументом `fetch`);
   - объект `websocket` для `Bun.serve`: `open`/`message`/`close`, `maxPayloadLength`
     2 MiB; `backend/src/index.ts` экспортирует его рядом с `fetch` и `port`;
   - `FRONTEND_ORIGIN` в `backend/src/libs/packages/config/` (Zod, URL с одним origin) и
     в `backend/.env.example`.
5. Backend, реестр комнат и протокол:
   - интерфейс `CollaborationProtocol` (ADR-0010, решение 2) и реестр: одна комната на
     документ, одно обещание создания, закрытие через 30 s после последнего соединения
     с записью в базу, `4409` при другом протоколе, запись всех комнат по `SIGTERM`;
   - Yjs-комната: сообщения `y-websocket` (`0` sync, `1` awareness, `3` запрос
     awareness), sync step 1 серверу при `open`; от viewer'а — только step 1 и awareness;
     правка owner'а и editor'а — через пробный Y.Doc, `documentContentValidationSchema`
     и `getLinkHref`, затем основной Y.Doc, рассылка остальным и ack автору; отказ —
     `close 4422`;
   - awareness пересылается всем соединениям комнаты, включая автора (`y-websocket`
     закрывает соединение без входящих сообщений 30 s, а клиент обновляет awareness
     раз в 15 s); проверка `clientID` и `user` — тикет 04;
   - запись: debounce 2 s, не реже раза в 10 s, при закрытии комнаты; `content` после
     `sanitizeDocumentContent`, `title` и `excerpt` из него; строка не найдена — `4404`
     всем;
   - ленивая миграция: `collaboration_state IS NULL` → Y.Doc из `content` с пустым
     абзацем в конце, если документ кончается не абзацем (как `addTrailingParagraph`).
6. `GET /documents/:id` берёт `content`, `title` и даты у открытой комнаты, если она
   есть (интерфейс, переданный `DocumentService` в `documents.ts`; ADR-0010, решение 7).
7. Зависимости backend, ровно: `yjs` 13.6.33, `y-protocols` 1.0.7, `lib0` 0.2.119;
   devDependency `y-websocket` 3.1.0 для тестов.
8. `CLAUDE.md`: websocket-endpoint, ticket, комнаты, колонка, временный `409` у `PATCH`.

## Файлы, общие с другими тикетами эпика

`shared/src/packages/documents/libs/enums/documents-api-path.enum.ts`,
`document.controller.ts`, `document.service.ts`, `document.repository.ts`, barrel
`documents.ts`, `CLAUDE.md`. Тикет 03 удаляет из них `PATCH`, тикет 05 добавляет
уведомления в `document-sharing.service.ts` и `auth.service.ts`. Порядок: 01, затем 02,
затем 03, 04 и 05.

## Тесты

Shared (vitest):

- `documentContentToYXmlFragment` → `yXmlFragmentToDocumentContent` возвращает тот же
  JSON для документа «все блоки и метки» (тот же документ, что в
  `document-schema-sync.test.ts`); результат проходит `documentContentValidationSchema`;
- marks без attribute выходят без `attrs`; link — со всеми пятью attribute, как пишет
  Tiptap;
- `getDocumentSchemaVersion()` меняется, если в `DocumentNodeType` добавить тип (test на
  копии списка, не на самом enum).

Backend (`bun test`, сервер на порту `0`, клиенты `WebsocketProvider` с `disableBc`):

- ticket: `404` без доступа; `401` без сессии; ответ проходит shared-схему; второй
  upgrade с тем же ticket — отказ; ticket старше 30 s — отказ; чужой `Origin` — `403`;
  другая `schemaVersion` — отказ;
- два editor'а правят одновременно и сходятся; viewer видит обе правки, его правка не
  доходит ни до сервера, ни до editor'ов;
- правка, которая даёт недопустимый узел (`Y.XmlElement("script")`) или ссылку
  `javascript:`, не применяется и не рассылается, автор получает `4422`, остальные
  соединения работают;
- запись: после паузы 2 s в базе `content`, `title`, `excerpt` из Y.Doc, `version`
  вырос на 1; awareness запись не запускает; закрытие последнего соединения записывает
  сразу (без ожидания debounce в тесте — через fake timers или параметр задержки);
- ленивая миграция: документ, созданный через `POST /documents`, открывается в
  комнате с тем же текстом; документ, который кончается разделителем, получает пустой
  абзац в Y.Doc; два одновременных первых подключения строят один Y.Doc (текст не
  удвоен);
- `GET /documents/:id` при открытой комнате отдаёт текст, которого ещё нет в базе;
- `PATCH` документа с состоянием — `409`;
- тесты удаляют только свои строки (`afterEach` по id), комнаты закрываются в
  `afterEach`, как требует CLAUDE.md для общей `driftless_test`.

## Проверка вручную

Браузерной части нет. Руками: `pnpm --filter @driftless/backend dev`, два клиента
`y-websocket` из скрипта в scratch-папке против `localhost:3001`; правка одного видна
второму, после остановки процесса (`Ctrl+C`, это `SIGINT` — проверить, что запись
срабатывает и на нём) текст в `documents.content`.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Миграция `0006` сгенерирована `db:generate` и применяется на чистую базу.
- В логах сервера нет текста документа и ticket'ов (`toSafeLogEntry`).

## Решения

_Пусто: заполняется при работе. Открытые вопросы:_

- где живёт shared-часть: отдельный пакет `collaboration` или раздел `documents`;
- нужен ли `SIGINT` наравне с `SIGTERM` (dev-сервер останавливают `Ctrl+C`);
- как тест ждёт debounce: параметр задержки у реестра или fake timers Bun;
- проверять ли правку на пробной копии или копировать Y.Doc на каждую правку — замерить
  на документе в 700 KB.
