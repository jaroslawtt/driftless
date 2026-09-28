# 03 — Роль в редакторе и диалог Share

Type: task
Status: open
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
