# 02 — Редактор на Yjs и статус соединения

Type: task
Status: claimed — 2026-10-06
Blocked by: 01
Source: [ADR-0010](../../../docs/adr/0010-real-time-collaboration-crdt.md), решения 1, 3, 7, 9, 11, 12, 13

## Суть

`/documents/[id]` переходит на совместную правку: редактор привязан к Y.Doc через
`@tiptap/extension-collaboration`, Y.Doc синхронизируется с комнатой backend через
`WebsocketProvider` из `y-websocket`, вход — по ticket из server action. Двое в двух
браузерах видят правки друг друга сразу, без `409` и Reload. Отмена — Yjs, только своих
правок. `SaveStatus` для документа показывает состояние соединения. Статичный текст до
маунта остаётся, редактор появляется после первой синхронизации. `/documents/new` в этом
тикете не меняется (тикет 03).

## Срез работ

1. Зависимости frontend, ровно: `yjs` 13.6.33, `y-protocols` 1.0.7, `@tiptap/y-tiptap`
   3.0.9, `@tiptap/extension-collaboration` 3.31.3, `y-websocket` 3.1.0.
2. Ticket (`frontend/src/packages/documents/` или новый `packages/collaboration/`):
   - server action `collaborationTicketAction(documentId, schemaVersion)`: id как UUID,
     `requestApiWithSession` на `POST /documents/:id/collaboration-ticket`, ответ через
     shared-схему, `401` → `/session-expired?next=/documents/<id>`; браузеру —
     `{ ticket, url, access }` или `{ status: "not-found" }`;
   - `COLLABORATION_URL` — серверная переменная рядом с `API_BASE_URL`
     (`frontend/src/libs/packages/api/api.package.ts`), в `frontend/.env.example`.
3. Provider (`frontend/src/_pages/document-editor/libs/`):
   - обёртка над `WebsocketProvider`: `connect: false`, `disableBc: true`, перед каждой
     попыткой — новый ticket в `provider.params`, своя пауза между попытками;
   - обработчик ack (свой тип сообщения в `provider.messageHandlers`): «всё
     подтверждено», когда state vector клиента не опережает серверный;
   - коды закрытия из `CollaborationCloseCode` (shared) переводятся в состояния статуса.
4. Extensions (`libs/extensions/get-document-extensions.ts`):
   - вариант списка для совместного режима: StarterKit с `undoRedo: false` и
     `trailingNode: false`, `Collaboration.configure({ document, field })`, свой
     `TrailingNode`, который пропускает пачку с `isChangeOrigin`;
   - `BlankDocumentTitle`, нормализаторы `DocumentOrderedList`, `DocumentCodeBlock`,
     `DocumentTable` пропускают пачку с `isChangeOrigin` (ADR-0010, решение 13). Одна
     helper-функция на всех, импорт `isChangeOrigin` из
     `@tiptap/extension-collaboration`;
   - `enableContentCheck: true` у редактора, `contentError` → конечное состояние.
5. Workspace (`libs/components/stored-document-workspace/`, `document-workspace/`,
   `document-save-provider/`):
   - для сохранённого документа — `CollaborativeDocumentWorkspace` вместо автосохранения:
     Y.Doc и provider создаются на клиенте, `StaticDocumentContent` виден до `synced`,
     потом монтируется редактор (`immediatelyRender: false` остаётся);
   - viewer: тот же provider, редактор read-only, «View only» вместо статуса; ни одного
     update viewer не отправляет (его Y.Doc не меняется);
   - `SaveStatus` → статус соединения: «Connecting…», «Saving…», «Saved», «Offline —
     changes will sync when you reconnect», конечные состояния с Reload
     (`reloadWithoutPrompt`, как сегодня); `beforeunload` спрашивает при
     неподтверждённых правках.
6. `CLAUDE.md`: раздел «Document editor» — Collaboration, provider, ticket, статус.

## Файлы, общие с другими тикетами эпика

`get-document-extensions.ts`, `document-save-provider.tsx`, `save-status.tsx`,
`document-workspace.tsx`, `CLAUDE.md`. Тикет 03 переводит на тот же workspace
`/documents/new` и удаляет автосохранение; 04 добавляет `CollaborationCaret` в тот же
список extensions и аватары в `editor-top-bar.tsx`; 05 — новые состояния статуса.

## Тесты

Frontend (vitest, jsdom). jsdom не открывает настоящий websocket: два редактора
связываются через два Y.Doc и очередь обновлений в памяти, как в проверке к ADR-0010.

- `document-schema-sync.test.ts`: редактор с Collaboration над фрагментом из
  `documentContentToYXmlFragment` даёт тот же `getJSON()`, что редактор с `setContent`
  того же JSON, для документа «все блоки и метки»;
- два редактора: правка одного видна второму; удалённая правка, после которой документ
  кончается разделителем, не добавляет абзац ни у одного (абзац добавляет только автор);
  одновременная первая правка двух клиентов не даёт двух пустых абзацев в конце;
- нормализаторы не трогают удалённую transaction: вставленный удалённо `start: NaN`
  в нумерованном списке не создаёт локального update (у сервера такой правки нет —
  он её отклонил бы, test проверяет только отсутствие эха);
- `BlankDocumentTitle` на удалённом «выделить всё и удалить» не создаёт update у
  получателя;
- Undo (`Mod-z`) отменяет только свою правку, чужая остаётся;
- `DocumentTitleDelete`: Backspace с выделением от начала названия работает и с
  Collaboration, удалённая transaction проходит как есть (существующий test с
  `y-sync$` остаётся);
- статус: ack → «Saved»; правка без ack → «Saving…»; закрытие с `4403`, `4422`, `4426` →
  своё состояние, редактор read-only;
- server action ticket: схема ответа, `401`, UUID (как `document-sharing-actions.test.ts`).

## Проверка в браузере

Два контекста `playwright-core` (Chrome из `/Applications/Google Chrome.app`,
`playwright-core` в scratch-папке `pw`), два пользователя: owner и editor по ссылке, плюс
viewer.

- Оба печатают в одном абзаце одновременно — тексты сходятся, ни одного `409`.
- Таблица, блок кода с языком, callout, выделение цветом, выравнивание, созданные одним,
  у другого выглядят так же и после перезагрузки обоих (attribute проходят через Y.Doc
  и обратно; jsdom кодировку не проверяет).
- Viewer видит правки вживую, сам изменить не может; в Network нет его update.
- Остановить backend — статус «Offline…»; набрать текст; запустить — текст дошёл до
  второго браузера и до базы.
- Перезагрузка страницы: до маунта виден статичный текст, высота не прыгает.
- Mod-z у одного не отменяет текст другого.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- В консоли браузера нет «Yjs was already imported» и предупреждения Collaboration про
  `undoRedo`.
- Токен сессии и ticket не видны в HTML страницы и в RSC payload (ticket — только в
  ответе action и адресе websocket).

## Решения

_Пусто: заполняется при работе. Открытые вопросы:_

- оставлять ли «· version N» в строке статуса: `version` теперь считает записи комнаты, а
  не сохранения пользователя;
- обёртка над `WebsocketProvider` или свой provider на `y-protocols`, если обёртка
  спорит с переподключением библиотеки (она планирует `setupWS` сама,
  `y-websocket.js:195-205`);
- сколько ждать первую синхронизацию, прежде чем показать «Offline» поверх статичного
  текста.
