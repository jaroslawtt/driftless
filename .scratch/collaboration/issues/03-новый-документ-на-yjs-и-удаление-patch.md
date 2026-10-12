# 03 — Новый документ на Yjs; `PATCH`, `409` и автосохранение удаляются

Type: task
Status: done — 2026-10-12, PR #42
Blocked by: 02
Source: [ADR-0010](../../../docs/adr/0010-real-time-collaboration-crdt.md), решения 6, 11

## Суть

`/documents/new` открывает черновик сразу на локальном Y.Doc. Первая правка создаёт
документ `POST /documents` с состоянием Y.Doc, сервер выводит из него `content`,
`title` и `excerpt`; затем тот же Y.Doc подключается к комнате, адрес меняется на
`/documents/<id>` через `history.replaceState`, как сегодня, и курсор остаётся на месте.
После этого у frontend нет ни одного вызова `PATCH`, и путь сохранения ADR-0007
удаляется целиком: `PATCH /documents/:id`, `409`, автосохранение и их тексты.

## Срез работ

1. Shared: `DocumentCreateRequestDto` и `documentCreateValidationSchema` получают
   `state` (base64 Y-обновления, предел длины в `DocumentValidationRule`); `content`
   из запроса уходит или становится необязательным (решить, ниже).
2. Backend (`backend/src/packages/documents/`):
   - `POST /documents`: состояние декодируется, Y.Doc строится, `content` выводится
     `yXmlFragmentToDocumentContent` и проходит ту же проверку, что правки комнаты;
     `collaboration_state` пишется вместе с документом; неправильное состояние — `422`;
   - удалить `PATCH /documents/:id`, `DocumentService.update`,
     `DocumentRepository.updateIfVersion`, `findAccessibleVersion`,
     `DocumentVersionConflictError`, `DocumentForbiddenError` (если больше не нужен),
     `documentUpdateValidationSchema`, `DocumentVersionConflictResponseDto` и их tests.
3. Frontend:
   - `NewDocumentWorkspace` на том же workspace, что тикет 02: локальный Y.Doc из
     `NEW_DOCUMENT` (`documentContentToYXmlFragment`), первая правка (шаблон тоже) —
     `documentCreateAction` с `state`, затем provider, затем `replaceState`;
   - правки между отправкой `POST` и подключением остаются в Y.Doc и уходят при
     подключении (sync step 2); статус «Saving…» до ack;
   - удалить `documentUpdateAction`, `createAutosave`, `createDocumentSaver`, ветку
     `conflict` и «Someone else changed this document», `toPlainDocumentContent`, если
     больше не нужен (`POST` шлёт base64), и их tests;
   - Share появляется после создания, как сегодня.
4. `CLAUDE.md`: убрать описание `PATCH`, `409`, `createAutosave`, `version` как
   оптимистичной блокировки; описать создание документа с состоянием.

## Файлы, общие с другими тикетами эпика

`document.controller.ts`, `document.service.ts`, `document.repository.ts`,
`document-save-provider.tsx`, `save-status.tsx`, `CLAUDE.md` — после 02; 04 и 05 идут
после этого тикета или параллельно с rebase.

## Тесты

Shared (vitest): схема запроса принимает base64 в пределах длины, отклоняет не-base64 и
слишком длинную строку.

Backend (`bun test`):

- `POST` с состоянием: `201`, `content`, `title`, `excerpt` выведены из состояния;
  комната затем открывается с тем же текстом без ленивой миграции;
- `POST` с состоянием, где недопустимый узел или ссылка `javascript:` — `422`;
- `PATCH /documents/:id` — `404` (маршрута нет).

Frontend (vitest, jsdom):

- первая правка вызывает `documentCreateAction` один раз с `state`, вторая — ни одного
  HTTP-вызова (она уходит в Y.Doc);
- правка во время `POST` после подключения оказывается в Y.Doc, отправленном в комнату;
- `replaceState`, а не `router.replace` (существующий test остаётся).

## Проверка в браузере

- «New document» → набрать название и текст быстро, не дожидаясь ответа `POST` — после
  перезагрузки весь текст на месте, без удвоения.
- Шаблон как первая правка — документ создан с текстом шаблона.
- Owner создаёт документ, сразу делится ссылкой; editor открывает её во втором
  контексте, пока owner печатает — оба видят одно и то же.
- Network: ни одного `PATCH`.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- `grep` по репозиторию не находит `documentUpdateAction`, `updateIfVersion`,
  `DocumentVersionConflictError`, «Someone else changed this document».

## Решения

Приняты при реализации.

- **Тело `POST /documents` — только `{ state }`** (`z.strictObject`, `z.base64()`):
  `content` и `title` из запроса убраны. Сервер выводит `content`, `title` и `excerpt`
  из состояния так же, как запись комнаты (название — первый заголовок, иначе
  «Untitled», как у комнаты); сверка с присланным JSON была бы вторым источником
  правды, который клиент всё равно строит из того же Y.Doc. Старое тело — `422`.
- **Предел `state` — `DocumentValidationRule.STATE_MAX_LENGTH` = 1 572 864 символа
  base64** (1.5 MiB), то есть 1.125 MiB состояния: Y.Doc с содержимым до 1 MiB
  примерно равен JSON (замер тикета 01: 838 KB JSON, 801 KB состояния), запас 12 %, и
  тело остаётся внутри лимита 2 MiB. Сверх — `422` (схема), а action отвечает
  `too-large` без запроса. Содержимое больше 1 MiB внутри допустимого `state` —
  `422` от проверки.
- **`DocumentForbiddenError` остаётся**: его бросает `document-sharing` (owner-only
  маршруты, `403`). Из контроллера documents его ветка ушла вместе с `PATCH`.
- **`findAccessibleVersion` остаётся** (бриф велел удалить): им читают роль
  вызывающего `CollaborationService` (ticket) и `DocumentSharingService`. Удалены
  `updateIfVersion`, `DocumentService.update`, `DocumentVersionConflictError`,
  `documentUpdateValidationSchema`, `DocumentVersionConflictResponseDto`,
  `DocumentErrorMessage.VERSION_CONFLICT`.
- **`checkYjsDocument` переехал в shared** (`packages/collaboration`): его зовут и
  комната, и `POST /documents` (`readDocumentState` в documents), а documents не
  импортирует collaboration. Там же `encodeCollaborationState` /
  `decodeCollaborationState` (base64 через `btoa`/`atob`, одинаково в браузере и Bun).
- **Ссылка `javascript:` в состоянии — `422` целиком**, как `4422` комнаты; прежний
  JSON-`POST` молча снимал метку. Законный редактор такой ссылки не пишет
  (`getLinkHref` в `DocumentLink`).
- **Починка структуры на `POST`** — как у комнаты, только добавлением (пустой Y.Doc
  сохраняется с одним пустым абзацем); редактор получит починку из комнаты при
  подключении.
- **Создание сразу на первую правку, без паузы 1 s**: черновик не ждёт, правки за
  запросом остаются в Y.Doc и уходят sync step 2 при подключении. Один запрос за
  раз; ошибка не повторяется сама — следующая правка или Retry шлют весь Y.Doc
  снова; размонтирование после ошибки шлёт ещё раз (best effort), как прежний
  flush. `pagehide`/`visibilitychange` больше ничего не шлют (нечего досылать: паузы
  нет).
- **Счёт неподтверждённых правок до соединения**: пока соединения нет, правки
  черновика считает `DocumentSaveProvider` в том же `pendingChanges`; ответ `POST`
  подтверждает то, что он нёс. `hasUnconfirmedChanges` соединения больше не требует
  первой синхронизации, поэтому правка, сделанная во время `POST`, держит
  `beforeunload` до ack комнаты. У сохранённого документа до синхронизации своих
  правок не бывает — поведение то же.
- **Статус созданного черновика до первой синхронизации — «Saving…», а не
  «Connecting…»** (последние правки уходят с ней); дальше — статус соединения.
  «· version N» в строке статуса черновика убрано (тикет 02 оставлял его до этого
  тикета): `version` считает записи комнаты.
- **Отмена на `/documents/new` — Yjs UndoManager**, как у сохранённого документа:
  правки в пределах 500 ms склеиваются в один шаг (test «выделить всё и удалить»
  теперь закрывает шаг `stopCapturing`, а не `closeHistory`).
- **Tests комнаты** (`collaboration.test.ts`): документ «до Yjs» создаётся прямо через
  репозиторий (`collaboration_state` NULL), потому что `POST` теперь всегда пишет
  состояние; tests `PATCH`/`409` удалены, `4409` проверяется прямой записью в строку
  между чтением комнаты и её первой записью. Новые: комната открывается из
  присланного состояния со структурами клиента и ничего не пишет; правка, сделанная
  после `POST`, доходит при подключении того же Y.Doc без удвоения.
- **Открытый вопрос (не исправлено): адрес возвращается на `/documents/new`.** Проверка
  в браузере: после создания адрес — `/documents/<id>` (наш `replaceState`, Next
  синхронизирует его своим), но server actions Next 16.2.9 продолжают слать POST на
  `state.canonicalUrl` = `/documents/new`, и открытие Share (`documentSharingGetAction`)
  вернуло адрес на `/documents/new` (видно патчем `history.replaceState`: вторая запись —
  из `HistoryUpdater` Next с деревом `documents/new`). Редактор и соединение при этом
  работают с созданным документом; перезагрузка в таком состоянии откроет новый
  черновик. Механизм `replaceState(null, "", path)` не менялся этим тикетом (так было и
  с `PATCH` автосохранения), на `main` не проверялось.
- **Открытый вопрос (не исправлено, как и на `main`): повтор создания.** Если server
  action дошёл до backend и документ создан, а браузер получил исключение (обрыв
  ответа), Retry создаст второй документ. Исправление — ключ идемпотентности
  (`?draft=` uuid черновика, уникальный на владельца), ему нужна миграция.

### Правки по ревью PR #42

- **Размер состояния после применения.** Сжатый набор удалений растёт при
  применении (структура дробится по удалённым символам): 1.13 MB запроса дают
  4.7 MB состояния. `readDocumentState` меряет `Y.encodeStateAsUpdate` и отвечает
  `422`, если состояние больше `DocumentValidationRule.STATE_MAX_BYTES` (4 MiB) — тот
  же предел, что у комнаты (`MAX_STATE_BYTES` теперь берётся из shared); иначе
  комната открыла бы документ и отвечала `4413` на каждую правку.
- **«Saved» после неудачного создания объявляется снова**: одна
  `useRecoveryAnnouncement` в `SaveStatus` на черновик и его соединение.
- **Уход во время `POST`**: если ответ пришёл после размонтирования и за запросом
  были правки, `sendAfterLeaving` подключает тот же Y.Doc один раз и закрывает
  соединение после ack, отказа или через 30 s.
- **Уход до ack комнаты** — с сохранённого документа или с созданного черновика:
  если комната не подтвердила правки вкладки, `DocumentSaveProvider` закрывает
  соединение страницы и отдаёт Y.Doc в `sendAfterLeaving` (одно соединение, ≤ 30 s,
  закрывается на ack, на конечном статусе, на смене роли). Не для viewer (его правки
  сервер отбрасывает) и не после конечного статуса соединения страницы: после
  «reloaded elsewhere» отправка этого Y.Doc удвоила бы текст, после другого отказа
  комната отказала бы снова. Цена: ещё один ticket.
- **`knownClientIds` рядом с Y.Doc.** Клиенты, которых страница видела в состоянии
  сервера, живут в `DocumentSaveProvider` рядом с Y.Doc, как `pendingChanges`, и
  передаются в каждое `createCollaborationConnection`. Раньше набор был свой у
  каждого соединения, и досылающее соединение отправило бы Y.Doc в комнату,
  пересобранную из JSON.
- **Ticket досылающего соединения не делает redirect.** `collaborationTicketAction`
  через `requestApiWithSession` вызывает `redirect()` без cookie и на 401, а
  redirect из server action уводит ту страницу, на которой пользователь уже
  находится (выход из аккаунта на `/documents/A` с неподтверждённой правкой отправил
  бы на `/sign-in?next=/documents/A`). `collaborationTicketAfterLeavingAction` идёт
  через `requestApiWithSessionOrUnauthorized` и отвечает `unauthorized`; соединение
  на нём закрывается (`unavailable`), cookie не трогается.
- `documentCreateAction(null | undefined)` — `invalid`, без исключения.
- **Адрес возвращался на `/documents/new` — обход Next 16.2.9.** Причина (проверено
  в браузере с записью `history.replaceState` и запросов server actions): наш
  `replaceState` шёл в микрозадаче сразу за ответом `documentCreateAction`, когда
  очередь действий роутера Next ещё держала само создание. `replaceState` запускает в
  Next восстановление состояния роутера (restore); действие, отправленное в это окно, —
  ticket комнаты, который соединение просит сразу после `setDocument`, — начиналось
  со старого состояния, слало POST на `/documents/new`, и следующее действие (открытие
  Share) возвращало этот адрес в строку. На `main` те же шаги не воспроизводятся:
  следующий `PATCH` приходил через секунду, после восстановления (вывод: правка во
  время создания там дала бы ту же гонку). Исправление: `replaceState`, `setDocument`
  и подключение — в `setTimeout(0)` после ответа, когда Next уже закончил с
  созданием; если страницу покинули раньше, вместо этого `sendAfterLeaving`. Это наш
  обход поведения Next 16.2.9: при обновлении Next проверить снова (test
  «адрес меняется только через макрозадачу…» держит порядок, но не саму очередь
  Next). Альтернатива — общий layout для `/documents/new` и `/documents/[id]`, чтобы
  `router.replace` не пересоздавал редактор, — отдельным тикетом при желании.
