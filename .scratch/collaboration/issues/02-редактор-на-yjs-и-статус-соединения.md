# 02 — Редактор на Yjs и статус соединения

Type: task
Status: done — 2026-10-07, PR #39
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

- **Обёртка над `WebsocketProvider`, не свой provider.** Переподключение библиотеки
  выключено, а не обойдено: `shouldReconnect` всегда `false`, и обработчик
  `connection-close` сразу ставит `shouldConnect = false`, так что `setupWS`, который
  y-websocket планирует после каждого закрытия, ничего не делает (и после закрытия
  watchdog'ом, где `shouldReconnect` не вызывается). Попытки, ticket в
  `provider.params`, адрес в `provider.serverUrl` и пауза (100 ms, удваивается, не
  больше 2.5 s, сброс после синхронизации) — в `createCollaborationConnection`.
- **Конечные коды — сообщение и Reload, без переподключения** (решение с владельцем):
  4400 «This document can't be opened for editing.», 4403 «You no longer have access to
  this document.», 4404 «This document was deleted.», 4409 «This document was changed
  elsewhere.», 4413 «This document is too large to save.», 4422 «This change couldn't be
  saved.», 4426 «A new version is available.», 4429 «Too many changes at once. Your
  latest edits may not be saved.», любой другой 44xx «The connection to this document
  was closed.», ticket `not-found` «This document is no longer available to you.»,
  `contentError` «This document has content this page can't show.». Редактор становится
  только для чтения. 4000, 1012 и 4401 переподключаются с новым ticket: для 4401 запрос
  ticket отвечает 401, и action уводит на `/session-expired`.
- **Защита от удвоения текста** (решение с владельцем). В ответе ticket нет версии, а
  записи комнаты поднимают `version`, поэтому сравнение версий не годится. Соединение
  запоминает client id из каждого state vector сервера (sync step 1 и ack). Если при
  переподключении sync step 1 сервера не знает хотя бы одного из них, комната построена
  из JSON заново (другие структуры, в том числе после смены `SEED_CONVERTER_VERSION`
  тикета 01): клиент не отвечает sync step 2, не шлёт свой Y.Doc и показывает «This
  document was reloaded elsewhere» с Reload. Цена принята: сервер, упавший с
  незаписанными правками комнаты, тоже требует Reload. Test —
  `create-collaboration-connection.helper.test.ts`, «комната пересобрана из JSON: клиент
  не шлёт свой Y.Doc и останавливается»; без проверки test падает (проверено подменой).
- **«· version N» в строке статуса убрано** у сохранённого документа: `version` теперь
  считает записи комнаты. У черновика `/documents/new` осталось до тикета 03.
- **Первая синхронизация: 5 s**, потом «Offline» поверх статичного текста; попытки
  продолжаются. Обрыв после синхронизации — «Offline» сразу.
- **Редактор монтируется только после синхронизации**: до неё
  `PendingDocumentWorkspace` (та же рамка и статичный HTML, без редактора). Редактор
  над ещё пустым Y.Doc записал бы туда свой пустой абзац для всех. После синхронизации
  рамка монтируется заново (содержимое и высота те же, проверено в браузере; прокрутка
  колонки, если её успели сдвинуть до синхронизации, сбрасывается).
- **Присутствие — не чаще 10 раз в секунду** уже сейчас: слушатель awareness
  provider'а заменён своим, который копит изменённых клиентов и отдаёт их provider'у раз
  в 100 ms. Курсора в этом тикете нет; `awareness` соединения открыт для тикета 04.
- **`CollaborationReadOnly`** (сверх среза): `editable: false` не останавливает команду
  Tiptap, а с Collaboration любая правка документа уходит в Y.Doc и на сервер. Плагин
  отбрасывает локальную правку документа, пока редактор только для чтения (viewer,
  конечное состояние); удалённые правки проходят.
- **Viewer** шлёт sync step 1, ответ sync step 2 (пустое обновление, 5 байт) и
  awareness; сообщений-update (0/2) от своих правок нет — проверено в браузере по
  кадрам websocket. Y.Doc viewer'а всё же может измениться: см. открытый вопрос про
  y-tiptap ниже.
- **Неподтверждённые правки считаются по обновлениям, а не по state vector**
  (повторное ревью PR #39). Удаление уходит в набор удалений и state vector не
  двигает: удалённый без связи блок показывался «Saved» и терялся при закрытии вкладки
  без вопроса. Теперь страница держит рядом с Y.Doc два счётчика (сделано своих
  обновлений, подтверждено), соединение помнит, сколько было сделано к моменту каждого
  отправленного update или sync step 2, а ack подтверждает самое старое; при закрытии
  записи отправок сбрасываются, и следующий sync step 2 несёт всё, включая весь набор
  удалений. Счётчики переживают пересоздание соединения на том же Y.Doc. Tests —
  `create-collaboration-connection.helper.test.ts`, «только удаление без связи…»,
  «удаление, отправленное за правкой в полёте…», «новое соединение на том же Y.Doc…»
  (все три падали на прежнем коде), «Yjs сменил clientID…», «destroy до истечения 5 s…».
  Сравнение client id из пункта ниже этим заменено.
- **«Saved» сравнивает только свои client id** (ревью PR #39). Сервер шлёт ack одному
  автору правки, остальным — только саму правку, поэтому state vector сервера у
  получателя отстаёт по чужим client id. Сравнение всех client id держало читателя в
  «Saving…» и спрашивало «Leave site?». Теперь сравниваются только client id, под
  которыми правил этот клиент; у viewer'а неподтверждённых правок не бывает вовсе.
  Tests — `create-collaboration-connection.helper.test.ts`, «чужая правка от сервера
  (без ack) — Saved…» и «viewer: даже изменённый локально Y.Doc…».
- **Закрытие сторожем provider'а** (30 s без сообщений, `event === null`) тоже идёт
  через нашу попытку с новым ticket: без `shouldConnect = false` y-websocket открыл бы
  свой сокет со старым одноразовым ticket, пока наш ещё запрашивается. Test — «закрытие
  сторожем provider'а…»; без строки он падает.
- **Смена роли, которую страница не отрисовала**: если через 5 s после
  `router.refresh()` соединение ещё живо (refresh не прошёл или вернул прежнюю роль),
  конечное состояние `access-changed` — «Your access to this document changed.» и
  Reload.
- **`COLLABORATION_URL`**: в production только `wss:`; негодное значение сервер пишет в
  лог один раз на значение, вместо молчаливого бесконечного «Offline».
- **`fixTables` пропускает удалённую правку не только ради эха**: y-tiptap не пишет в
  Y.Doc починку, приложенную к пачке с удалённой правкой, и документ редактора
  разошёлся бы с Y.Doc (test «таблица со строкой короче остальных…»).
- **`enableContentCheck`** ловит немногое: y-tiptap строит узлы через
  `createChecked` и сам удаляет то, что не строится. До `doc.check()` доходит, например,
  `code` вместе с другой меткой (test на странице).
- **Смена роли из ticket** (`access` не та, что у страницы) — `router.refresh()`:
  страница ключует provider по `<id>:<access>` и начинает редактор заново.
- **Перезагрузка «устаревшей» страницы по Back/Forward убрана** вместе с
  `savedVersions`: сохранённый документ больше не шлёт `PATCH`, а комната отдаёт
  текущее состояние. Tests автосохранения (`PATCH`) перенесены на черновик, который
  первая правка уже создала: он сохраняется автосохранением до тикета 03.
- **Открытый вопрос: y-tiptap сам удаляет опустевший контейнер.** Две одновременные
  правки, опустошившие список, дают у каждого клиента пустой `bulletList`, который
  ProseMirror не строит, и y-tiptap удаляет этот элемент из Y.Doc
  (`collaboration.test.ts`, «слияние, которое опустошило список»). Тикет 01 во втором
  круге сделал починку сервера добавляющей (пустой пункт), чтобы третий клиент, дописавший
  пункт в тот же список, его не потерял; удаление на клиентах эту потерю возвращает.
  У viewer'а то же удаление расходит его Y.Doc с комнатой: сервер обновление viewer'а
  отбрасывает и чинит список добавлением пункта, а viewer остаётся без списка до
  Reload. `CollaborationReadOnly` этого не останавливает (y-tiptap пишет в Y.Doc мимо
  transaction). Здесь не исправлено: нужна правка поведения y-tiptap или схемы.
- **Открытый вопрос: «Yjs was already imported» в логе Next dev-сервера** (Node, не
  браузер; появляется уже при компиляции `/sign-in`, где редактора нет). Код
  совместной правки вынесен из barrel helper'ов, который читает серверная страница, —
  предупреждение осталось (проверено на :3100 после правки), то есть Yjs грузит
  что-то общее для `/sign-in`, вероятно `@shared/index`. В консоли браузера
  предупреждения нет.
