# 03 — Роль в редакторе и диалог Share

Type: task
Status: claimed — 2026-09-28
Blocked by: 01, 02
Source: [ADR-0008](../../../docs/adr/0008-document-sharing-by-link.md)

## Суть

Редактор знает, кто его открыл: viewer читает без toolbar и без автосохранения, editor
работает как сегодня, владелец видит кнопку Share и управляет ссылкой и участниками.
Макета диалога Share нет — UX определяем сами и записываем в «Решения».

## Срез работ

1. Роль из `GET /documents/:id` (`access`, тикет 01) идёт через `getDocument`
   (`frontend/src/packages/documents/api/`) в страницу `/documents/[id]` и дальше в
   `StoredDocumentWorkspace` / `DocumentWorkspace`.
2. `viewer`:
   - Tiptap `editable: false` (и `setEditable` при смене, если роль придёт позже);
   - toolbar (`formatting-toolbar`) не рендерится;
   - автосохранение выключено: `DocumentSaveProvider`
     (`frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`)
     не создаёт `createAutosave`, `pagehide` / `visibilitychange` ничего не шлют;
   - в шапке бейдж «View only» на месте `SaveStatus` (по образцу `DraftBadge`);
   - плейсхолдеры «Untitled» / «Start writing» не показываются.
3. `editor` — как сегодня, без кнопки Share.
4. Текст конфликта версии в
   `frontend/src/_pages/document-editor/libs/components/save-status/save-status.tsx:16`
   (сейчас «This document was changed in another tab. Your edits here aren't saved.»)
   → **«Someone else changed this document. Your edits here aren't saved.»** — подходит и
   для другой вкладки, и для другого человека. Кнопка Reload без изменений. Поправить
   комментарии про «another tab» в `document-save-provider.tsx:51, :70` и
   `libs/types/types.ts:22`.
5. Кнопка «Share» в
   `frontend/src/_pages/document-editor/libs/components/editor-top-bar/editor-top-bar.tsx`
   по макету `.scratch/documents/design-editor.dc.html:86` (высота 30px, обводка,
   12.5px) — только при `access === "owner"`; на `/documents/new` не показывается
   (документа ещё нет).
6. Диалог Share — shadcn `Dialog` (добавить CLI, если не установлен; `Select`, `Switch`,
   `AlertDialog` — так же). Макета нет; следовать скиллу `web-design-guidelines`
   (`frontend/.agents/skills/`). Содержимое:
   - переключатель «Anyone with the link» вкл/выкл (`PUT` / `DELETE share-link`);
   - выбор роли ссылки: «Can view» / «Can edit»;
   - поле со ссылкой `${origin}/share/<token>` только для чтения и «Copy link» с
     подтверждением «Copied» в `aria-live`;
   - «Reset link» с подтверждением в `AlertDialog`: «Anyone with the old link won't be
     able to join. People who already joined keep access.»;
   - список участников: email, роль (select «Can view» / «Can edit»), «Remove»; пустой
     список — короткий текст «Only you have access»;
   - открытие диалога загружает `GET /documents/:id/sharing`; ошибки — текстом в
     диалоге, не молча.
7. Server actions в `frontend/src/packages/documents/` (рядом с `documentUpdateAction`):
   чтение состояния, `PUT`/`DELETE`/`regenerate` ссылки, `PATCH`/`DELETE` участника.
   Через `requestApiWithSession`, payload и ответ проверяются shared Zod-схемами из
   тикета 01; в браузер — только нужные поля.
8. `CLAUDE.md`: роль в редакторе, диалог Share — в том же изменении.

## Тесты (vitest, jsdom)

- viewer: редактор не редактируемый, toolbar отсутствует, save action не вызывается
  после попытки ввода командой редактора, бейдж «View only» виден;
- editor: toolbar есть, автосохранение работает, кнопки Share нет;
- владелец: Share открывает диалог; вкл/выкл ссылки, смена роли, reset после
  подтверждения, смена роли и удаление участника вызывают свои actions;
- конфликт: `SaveStatus` показывает новый текст;
- actions: ответ, не прошедший схему, становится ошибкой; 401 → `/session-expired`.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Руками в двух браузерах: владелец включает ссылку «Can view», второй пользователь
  открывает её и не может править; владелец меняет роль участника на «Can edit», второй
  после перезагрузки правит; одновременная правка даёт у второго сохранившего новый
  текст конфликта.
- Решения по UX диалога записаны в «Решения» этого тикета.

## Решения

Приняты при реализации; ADR-0008 не меняется.

- **Роль живёт в контексте `DocumentSaveProvider`**, а не в props каждого компонента:
  страница передаёт `document.access` один раз, `StoredDocumentWorkspace`, `SaveStatus`,
  `ViewOnlyBadge` и `ShareDialog` читают его оттуда. `/documents/new` передаёт `owner`:
  черновик открывает только автор.
- **Viewer не создаёт saver вообще** (не только `createAutosave`): `onEdit` — пустая
  функция, слушатели `pagehide` / `visibilitychange` не ставятся, размонтирование ничего
  не шлёт. Команды Tiptap в режиме чтения по-прежнему меняют документ (так устроен
  Tiptap), поэтому «не сохранять» держится на провайдере, а не на `editable: false`.
- **Поле viewer'а помечено `aria-readonly="true"`**, иначе экранный диктор объявляет
  `role="textbox"` как редактируемое. Подсказки «Untitled» / «Start writing» убраны и
  в статичном HTML до маунта (`hasPlaceholders`), иначе при подмене на редактор они бы
  исчезали.
- **«View only» стоит на месте `SaveStatus`**, а сам `SaveStatus` у viewer'а не
  рисуется вместе с alert-областью: сохранять нечего, сообщать не о чем.
- **Share на `/documents/new` появляется, как только первая правка создала документ**,
  а не никогда: тикет убирал кнопку, «потому что документа ещё нет», — после создания
  причина пропадает, а владелец остаётся на той же странице. До создания кнопки нет.
- **«Shared by <email>» участнику не показывается.** `GET /documents/:id` не отдаёт
  владельца, а добавить его — правка контракта и backend за следом тикета. Кто
  поделился, видно в «Shared with me» (тикет 04). Кнопки Share у editor и viewer нет.
- **Диалог без макета.** Заголовок «Share document», подзаголовок одной строкой. Сверху
  выключатель «Anyone with the link» с описанием состояния; когда ссылка есть — роль
  ссылки «People with the link: Can view / Can edit», поле «Share link» только для
  чтения (фокус выделяет всю ссылку, на случай отказа буфера) и «Copy link», под ними
  строка `aria-live="polite"` («Copied», «Link reset. The old link no longer works.»,
  при отказе буфера «Couldn't copy. Select the link and copy it.»; гаснет через 2 с) и
  «Reset link». Ниже, через разделитель, «People with access»: email, роль, «Remove»;
  пусто — «Only you have access». Строки владельца в списке нет: backend не отдаёт его
  email в `/sharing`, а «you» без email ничего не добавляет к «Only you have access».
- **Новая ссылка создаётся с ролью «Can view»**: безопасный вариант, поднять до «Can
  edit» — один выбор.
- **Изменения уходят по очереди**, в порядке, в котором сделаны (одна цепочка promise):
  два быстрых выбора роли одного участника не приходят на backend наоборот. Роль из
  списка показывается сразу и откатывается при отказе; включение/выключение ссылки,
  reset и удаление участника показываются после ответа. Элементы не блокируются
  `disabled` на время запроса: отключённый элемент теряет фокус клавиатуры.
- **Ошибки — текстом в диалоге** (`role="alert"`): сообщение backend (`{ message }`) или
  общее; следующее удачное изменение его убирает. Ошибка загрузки — «Couldn't load
  sharing settings. …» и «Try again». Каждое открытие диалога грузит состояние заново
  (участники могли присоединиться); ответ на прежнее открытие отбрасывается.
- **Фокус.** Radix `Dialog` держит фокус внутри и возвращает его на Share при закрытии;
  `AlertDialog` reset — на «Reset link». После «Remove» фокус переходит на заголовок
  «People with access» (`tabIndex={-1}`): кнопка с фокусом исчезает вместе с участником.
- **Server actions** — по одному файлу на маршрут, общий `requestDocumentSharing`: id
  документа и участника проверяются как UUID до запроса, роль — `documentRoleUpdate`,
  ответ — shared-схемой; `joinedAt` в браузер не уходит (не показывается). `next` для
  401 — страница документа, так что после входа пользователь вернётся в редактор.
- **Подписи ролей** («Can view» / «Can edit») продублированы в
  `document-editor/libs/constants/share-role-options.constant.ts`: константа тикета 04
  живёт в `_pages/documents/`, а импорт между страницами нарушает границы;
  перенос её в `libs/` — за следом этого тикета.
