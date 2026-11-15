# 04 — Панель комментариев: создание, ответы, resolve, правка и удаление (frontend)

Type: task
Status: done 2026-11-15T16:48Z
PR: #127
Branch: comments/04
Blocked by: 03
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Дать в редакторе панель «Comments»: список веток, создание ветки по выделенному
тексту, ответы, «Resolve» / «Reopen», правку и удаление своих комментариев, живое
обновление от уведомлений тикета 03. Подсветка якорей в тексте, порядок по месту в
документе и «Detached» (обратимое: ветка может вернуться к тексту) — тикет 05; здесь ветки идут по времени создания, а якорь
только записывается.

## Срез работ

1. `frontend/src/packages/document-comments/` (образец
   `frontend/src/packages/document-versions/`): server actions на каждый маршрут
   тикета 02 через общий `requestDocumentComments` (ids проверены как UUID, ответ —
   общей схемой, 401 → `/session-expired?next=/documents/<id>`, причины `forbidden`,
   `not-found`, `generation-changed`, `rate-limited`, `invalid`, `unreachable`
   — исход неизвестен — и по одной на каждый 409-код ADR-0019, «API»:
   `thread-limit`, `total-limit`, `comment-limit`, `thread-resolved`,
   `operation-conflict`; поля ответа — `ThreadSummary` / `ThreadDetail` из ADR).
2. Хелпер `getCommentAnchor(editor, ydoc)` (`libs/helpers/`): из текущего
   непустого выделения — две позиции через `absolutePositionToRelativePosition`
   (`@tiptap/y-tiptap`, отображение y-tiptap из `ySyncPluginKey`), base64,
   цитата (текст выделения в одну строку, ≤ 200 code points по графеме с «…»).
   Пустое выделение или выделение в заголовке-названии документа — `null`
   (кнопка недоступна, с `title`, почему).
3. Кнопка «Comment» в `EditorTopBar` (после «Version history») и Mod-Alt-M для
   всех ролей, включая viewer'а; не на черновике, не в Trash, не после конечного
   статуса соединения (как `DocumentVersionHistory`). Открывает панель с полем
   новой ветки и цитатой.
4. Панель (`libs/components/document-comments-panel/`): `aside` «Comments» справа
   от текста на широком окне, shadcn `Sheet` на узком; вкладки «Open» / «Resolved»
   (решённые — страницами «Load older»); ветка — цитата, комментарии (полное имя,
   «You», «Deleted user», относительное время `getRelativeTimeLabel`, «(edited)»),
   поле ответа, «Resolve» / «Reopen», меню своего комментария «Edit» / «Delete»
   (удаление — `AlertDialog`; удаление первого — «Delete thread»). Кнопки
   показываются по правам ADR, но отказ сервера (403) объясняется в ветке.
   Текст — `white-space: pre-wrap`, без HTML.
5. Отправка: поле блокируется (`aria-disabled`) на время запроса, `requestId`
   создаётся с черновиком и сохраняется для «Try again» после неизвестного исхода;
   успех показывается только по ответу сервера; ветка добавляется из ответа.
   `generation-changed` — «This document was restored. Select the text again.»
   `beforeunload` спрашивает, пока в любом поле есть неотправленный текст.
6. Живое обновление (хук `useDocumentComments`): подписка из тикета 03; по
   уведомлению — `GET` ветки, ответ применяется только при большей `version`
   (ADR); 404 убирает ветку; «перечитать всё» и открытие панели — полный `GET`.
   Ответы, пришедшие после закрытия панели, смены документа или пользователя,
   отбрасываются (эпоха, как в `useDocumentVersionHistory`). 404/403 от любого
   вызова очищает загруженное и показывает «You no longer have access».
7. Счётчик открытых веток на кнопке «Comment» («Comments, 3 open»).
8. `CLAUDE.md`: раздел о панели.

## Где в коде

- Новый `frontend/src/packages/document-comments/` (образец
  `frontend/src/packages/document-versions/libs/helpers/request-document-versions.helper.ts`).
- `frontend/src/_pages/document-editor/libs/components/editor-top-bar/editor-top-bar.tsx`,
  новый `libs/components/document-comments-panel/`, новый хук в
  `libs/hooks/` (образец `use-document-version-history.hook.ts`), новый хелпер в
  `libs/helpers/`.
- `frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`
  (подписка, `generation`, `beforeunload`).
- `frontend/src/_pages/document-editor/libs/components/document-workspace/document-workspace.tsx`
  (место панели рядом с текстом).
- `frontend/src/libs/components/ui/` — shadcn `Sheet`, `Tabs`, `Textarea`,
  `AlertDialog`, `DropdownMenu` (добавить CLI, если нет).

## Тесты

Vitest: действия — каждая причина отказа и `unreachable`; `getCommentAnchor` на
реальном редакторе с Y.Doc (выделение в абзаце, через два абзаца, в ячейке
таблицы, пустое, в заголовке-названии); панель — роли (viewer создаёт и отвечает,
не видит чужих «Edit»/«Delete», editor решает чужую ветку, владелец удаляет
любую), повтор с тем же `requestId`, `generation-changed`, отказ по пределу
остаётся в ветке, уведомление с меньшей `version` игнорируется, 404 убирает
ветку, запоздавший ответ после закрытия панели отброшен, `beforeunload` с
неотправленным текстом; доступность (имена кнопок, фокус после отправки и
удаления, `aria-live` строки).

## Критерии приёмки

- [ ] Владелец, editor и viewer создают ветку по выделению и отвечают; права кнопок совпадают с ADR, отказ сервера объяснён.
  - evidence: review pass · PR #127 · - - · 9b274af58ae278a268091e430a36a926b7ff51e6
- [ ] Второй открытый клиент видит изменения без перезагрузки; после переподключения список полный.
  - evidence: review pass · PR #127 · - - · 9b274af58ae278a268091e430a36a926b7ff51e6
- [ ] Повтор после неизвестного исхода не создаёт дубля; неотправленный текст не теряется молча.
  - evidence: review pass · PR #127 · - - · 9b274af58ae278a268091e430a36a926b7ff51e6
- [ ] Отзыв доступа и Trash очищают панель.
  - evidence: review pass · PR #127 · - - · 9b274af58ae278a268091e430a36a926b7ff51e6
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода; CLAUDE.md обновлён.
  - evidence: review pass · PR #127 · - - · 9b274af58ae278a268091e430a36a926b7ff51e6

## Результат

- `frontend/src/packages/document-comments/`: восемь server actions на маршруты тикета 02 через
  `requestDocumentComments` (UUID-проверка, схемы `shared`, 401 → `/session-expired`, причины
  `forbidden`, `not-found`, `invalid`, `rate-limited`, `unreachable` и по одной на каждый 409-код).
- `getCommentAnchor(editor)` (`libs/helpers/`): две относительные позиции Yjs через `ySyncPluginKey`,
  base64, цитата ≤ 200 code points по графеме с «…»; пустое выделение, заголовок-название и редактор
  без Yjs — `null`. Сигнатура без `ydoc`: фрагмент и отображение берутся из состояния y-tiptap.
- `DocumentCommentsProvider` (внутри `DocumentSaveProvider`), `useDocumentComments`, кнопка
  `DocumentCommentsButton`, панель `DocumentCommentsPanel` (`aside` от 1024px, `Sheet` уже),
  ветка, поле комментария. В `DocumentSave` добавлены `getGeneration` и `setHasUnsentCommentText`
  (`beforeunload` спрашивает при неотправленном тексте, обход Reload сохранён).
- Решено без владельца, подтвердить:
  1. Кнопка «Comment» не блокируется без выделения: она открывает панель (читать комментарии
     должны все), а `title` объясняет, почему ветка не начинается. Ветка начинается только при
     допустимом выделении.
  2. Список даёт `ThreadSummary` (только первый комментарий): остальные комментарии подгружаются
     кнопкой «Show N more comments» (один `GET` ветки), без запроса на каждую ветку.
  3. Открытые ветки идут по времени создания, старые сверху; решённые — как страницы сервера.
  4. Список открытых читается при каждой синхронизации и при открытии панели, а не только при
     открытой панели: счётчик на кнопке не должен устаревать. Закрытие панели отбрасывает
     ответы в полёте и перечитывает открытые.
  5. `requestId` сохраняется на черновик и при правке текста после неизвестного исхода (повтор
     с другим телом даст `operation-conflict`, а не дубль; тогда id заменяется).
  6. 403 на запись (resolve, правка, удаление, ответ) объясняется в ветке, 404 на запись убирает
     ветку; «You no longer have access» — только на чтение списка/ветки.
- Не проверено: ручная проверка в браузере (у проекта нет Browser-профиля, создаёт его только
  пользователь).
- Проверка: раунд 1 — REJECTED ([med] счётчик запросов в полёте в `use-document-comments.hook.ts`
  обнулялся при закрытии панели и уходил в минус, поздний ответ применялся после второго
  закрытия); раунд доработки (9b274af: счёт по эпохе, тест двух циклов открытия/закрытия) —
  VERIFIED. Gate fast зелёный (EXIT=0). Проверяющий прогнал два браузера (владелец и viewer):
  ответ viewer'а появился у владельца без перезагрузки, счётчик на кнопке обновился.
- Долги (Consider, не блокируют):
  - Ответ списка, прочитанный до изменения, перезаписывает более новое состояние: теряет только
    что созданную ветку или возвращает удалённую уведомлением (`use-document-comments.hook.ts`,
    `loadOpen` → `setThreads`).
  - На `/documents/new` нет `DocumentCommentsProvider`: страница, создавшая документ, не
    показывает кнопку «Comment» до перезагрузки (`document-editor.tsx`).
- Noted: кнопка не блокируется на пустом выделении и в заголовке (решение 1 выше; тикет просил
  недоступную кнопку с `title`) — ждёт подтверждения владельца.
- Файл `document-comments-panel.test.tsx` больше 1000 строк (1011): предупреждение gate.
