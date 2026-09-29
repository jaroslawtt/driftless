# 03 — Роль в редакторе и диалог Share

Type: task
Status: done — 2026-09-29, PR #23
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
  «Reset link». Ниже, через разделитель, «People with access»: email, роль, «Remove»;
  пусто — «Only you have access». Внизу диалога строка `aria-live="polite"`
  («Saving…» на время запроса; «Copied», «Removed <email>», «Link turned off»,
  «Link reset. The old link no longer works.», при отказе буфера «Couldn't copy.
  Select the link and copy it.» — гаснут через 2 с). Строки владельца в списке нет:
  backend не отдаёт его email в `/sharing`, а «you» без email ничего не добавляет к
  «Only you have access».
- **Новая ссылка создаётся с ролью «Can view»**: безопасный вариант, поднять до «Can
  edit» — один выбор.
- **Одно изменение за раз** (пересмотрено на ревью PR #23; первая версия слала
  изменения очередью и показывала роль до ответа с откатом при отказе). Очередь с
  оптимистичным показом давала гонки: откат после Reset возвращал мёртвый токен,
  повторное нажатие выключателя слало второй `DELETE`, смена роли после выключения
  заново создавала ссылку, а порядок терялся при закрытии и открытии диалога. Теперь,
  пока запрос в пути, все элементы, меняющие доступ, неактивны (`aria-disabled`, их
  обработчики ничего не делают; не `disabled` — он сбрасывает фокус клавиатуры, и
  фокус выпал бы из диалога), в строке уведомлений «Saving…», а диалог показывает
  только ответ backend: без оптимистичного показа и без отката. «Copy link» на это
  время тоже неактивна (повторное ревью): во время Reset или выключения ссылка на
  экране вот-вот перестанет работать. Никакое уведомление не заменяет «Saving…», пока
  запрос в пути. Запрос, бросивший ошибку сразу, не оставляет диалог неактивным:
  `inFlight` занимается до того, как запрос может завершиться.
- **Состояние запроса, ошибка и уведомление живут в `ShareDialogRoot`**, а не в
  содержимом, которое Radix размонтирует при закрытии. Открытие во время запроса
  показывает «Saving…» и грузит `GET /sharing` только после ответа, так что загрузка
  видит изменение. Отказ, пришедший при закрытом диалоге, показывается при следующем
  открытии; отказ, который пользователь видел, закрытие диалога убирает. Ответ на
  загрузку прежнего открытия по-прежнему отбрасывается (счётчик загрузок, есть тест).
- **Выключение ссылки спрашивает** (`AlertDialog`, как Reset): «Turn off the link?
  People who haven't opened it yet won't be able to join. Turning it on again creates
  a new link. People who already joined keep access.» Кнопка подтверждения
  `destructive`, как и у Reset. Фокус после «Cancel» и после подтверждения —
  на выключателе (у этого `AlertDialog` нет trigger'а, фокус возвращается вручную).
- **Remove — без подтверждения**, как в Google Docs: удалённого можно вернуть той же
  ссылкой, а подтверждение на каждого участника замедляет чистку списка. Вместо
  подтверждения — «Removed <email>» в строке уведомлений.
- **Ошибки — текстом в диалоге** (`role="alert"`): сообщение backend (`{ message }`) или
  общее; следующее удачное изменение его убирает. Ошибка загрузки — «Couldn't load
  sharing settings. …» и «Try again». Каждое открытие диалога грузит состояние заново
  (участники могли присоединиться).
- **Живые области вне `aria-busy`** (`aria-busy` убран совсем): alert и строка
  уведомлений стоят в корне диалога. Каждое сообщение рисуется в узле с ключом из
  счётчика, поэтому одинаковое сообщение подряд («Copied», тот же отказ) — новый узел,
  и диктор читает его снова.
- **Длинный список участников**: `DialogContent` ограничен высотой экрана
  (`max-h-[calc(100svh-2rem)] overflow-y-auto overscroll-contain`), заголовок и
  выключатель достижимы прокруткой.
- **Фокус.** При открытии фокус берёт сам диалог (`onOpenAutoFocus`), после загрузки —
  выключатель; так же после «Try again». Radix возвращает фокус на Share при закрытии,
  на «Reset link» после подтверждения и отмены. После «Remove» фокус переходит на
  заголовок «People with access» (`tabIndex={-1}`), только если он был на кнопке
  удалённой строки или уже выпал на страницу; фокус, уведённый пользователем за время
  запроса, остаётся на месте.
- **Смена роли при мягкой навигации** (ревью PR #23): `DocumentSaveProvider` получает
  `key` из `<id>:<access>`. Провайдер решает один раз, при создании, сохраняет ли
  страница вообще; без ключа по роли `router.refresh` с новой ролью оставил бы viewer'у
  рабочий saver, а editor'у — отсутствие saver'а.
- **Права отняли во время работы** (ревью PR #23): 403 (владелец сделал viewer'ом) и 404
  (удалил из участников или удалил документ) на сохранение — отдельный конечный статус
  `forbidden`: «You no longer have access to edit this document. Your edits here aren't
  saved.» и Reload, без Retry — тот же запрос отказали бы снова. Сохранение
  останавливается навсегда, как при конфликте версий. Только у
  `documentUpdateAction`: у создания (`POST`) нет документа, доступ к которому можно
  потерять, и его 403/404 остаются обычной ошибкой с Retry.
- **Server actions** — по одному файлу на маршрут, общий `requestDocumentSharing`: id
  документа и участника проверяются как UUID до запроса, роль — `documentRoleUpdate`,
  ответ — shared-схемой; `joinedAt` в браузер не уходит (не показывается). `next` для
  401 — страница документа, так что после входа пользователь вернётся в редактор.
- **Подписи ролей** («Can view» / «Can edit») продублированы в
  `document-editor/libs/constants/share-role-options.constant.ts`: константа тикета 04
  живёт в `_pages/documents/`, а импорт между страницами нарушает границы;
  перенос её в `libs/` — за следом этого тикета.
