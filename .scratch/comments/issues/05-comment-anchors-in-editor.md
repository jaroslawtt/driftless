# 05 — Подсветка якорей, «Detached», связь текста и панели (frontend)

Type: task
Status: open 2026-11-15T14:33Z
Branch: comments/05
Blocked by: 04
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Показать в тексте, к чему относится каждая открытая ветка, и связать текст с
панелью в обе стороны. Подсветка — декорации ProseMirror, не метка: содержимое
документа, история и поиск не меняются. Ветка, чей текст удалён или которая
создана в прежнем поколении документа (до restore), уходит в «Detached».

## Срез работ

1. Расширение `DocumentCommentAnchors` (`libs/extensions/document-comment-anchors.extension.ts`):
   плагин с состоянием «ветки и их позиции»; на локальной транзакции сдвигает декорации через
   `tr.mapping`, а на транзакции из Y.Doc (чужая правка, Undo) и на смену
   списка веток пересчитывает абсолютные позиции через
   `relativePositionToAbsolutePosition` (`@tiptap/y-tiptap`, отображение из
   `ySyncPluginKey`) и строит `DecorationSet` из
   `Decoration.inline(from, to, { class: "comment-anchor", "data-thread-id" })`;
   активная ветка — `comment-anchor-active`. Ветка «Detached» (ADR-0019, решение 2), без
   декорации, если: `start >= end` («The commented text was deleted»); хотя бы
   один конец `null` — элемент ещё не пришёл, правка потеряна, **или удалён целый
   блок или ячейка** (подпись «The commented text was deleted or is not
   available»); `generation` не текущий («From before a restore»). «Detached» обратимо: Undo удаления
   и пришедшее обновление возвращают ветку к тексту, панель переносит её назад
   в порядок документа (spec, решение 2). Расширение подключается в
   `getDocumentExtensions` только с `collaboration` (и у viewer'а); ни
   `StaticDocumentContent`, ни просмотр версий его не получают.
   `document-schema-sync.test.ts` не меняется: узлов и меток не прибавилось.
2. Токены `comment-highlight`, `comment-highlight-active` в
   `frontend/src/app/globals.css` (светлая тема; контраст текста ≥ 4.5:1,
   цифры в комментарии, как у `highlight-*`), forced colours — подчёркивание.
   Подсветка поверх `mark[data-color]` и выделения присутствия остаётся читаемой.
3. Панель из тикета 04: открытые ветки по месту якоря в документе, затем
   «Detached» с причиной («The commented text was deleted» /
   «The commented text was deleted or is not available» / «From before a
   restore») и цитатой; ветка «Detached» остаётся рабочей.
4. Связь: щелчок по подсветке или каретка внутри якоря делает ветку активной в
   панели (`aria-current`, прокрутка панели); выбор ветки в панели выделяет её
   текст в редакторе и прокручивает к нему (не для «Detached»). Mod-Alt-J — фокус
   из текста в ветку под кареткой; Escape в ветке — фокус обратно в текст на
   начало якоря. Строка `aria-live="polite"`: «New comment from <name>» при чужом
   уведомлении (не своё, не при полном перечитывании).
5. Restore: диалог `document-version-restore-dialog` получает строку «Comments on
   text that changes will be shown as detached.»; после перезагрузки на новое
   поколение ветки прежнего уходят в «Detached».
6. Стоимость: пересчёт декораций не делает работы, если ни документ, ни список
   веток не изменились; дизайн и цифра полного пересчёта — из пробника ADR (тикет 01), повторный
   замер на больших документах — в тикете 06.
7. `CLAUDE.md`: расширение, токены, клавиши.

## Где в коде

- Новый `frontend/src/_pages/document-editor/libs/extensions/document-comment-anchors.extension.ts`;
  `libs/extensions/get-document-extensions.ts`, `libs/extensions/extensions.ts`.
- Образец плагина с декорациями и пересчётом:
  `libs/extensions/document-collaboration-caret.extension.ts`.
- `libs/components/document-comments-panel/` (тикет 04),
  `libs/components/document-version-restore-dialog/document-version-restore-dialog.tsx`,
  `libs/components/static-document-content/static-document-content.tsx` (только
  проверить, что подсветки нет).
- `frontend/src/app/globals.css`.

## Тесты

Vitest на реальном редакторе с двумя Y.Doc, связанными в памяти (как
`libs/extensions/collaboration.test.ts`): подсветка на месте; чужая вставка до
якоря и внутри — подсветка сдвигается и растёт; чужое удаление всего текста —
ветка в «Detached»; Undo удаления — ветка возвращается к тексту (по факту пробы ADR);
якорь, который не находится, — «Detached» до прихода обновления, потом в тексте;
якорь через абзацы и в ячейке таблицы; якорь на элементах, которых ещё нет у
клиента, появляется после прихода обновления; ветка с другим `generation` —
«Detached» с причиной restore; `getJSON()` не содержит следов комментариев;
`StaticDocumentContent` без подсветки; Mod-Alt-J / Escape / выбор в панели;
`aria-live` только на чужое; restore-диалог показывает строку.

## Критерии приёмки

- [ ] Подсветка следует за текстом при своих и чужих правках, у viewer'а тоже.
- [ ] Удалённый текст и смена поколения переводят ветку в «Detached» с причиной; ветка рабочая.
- [ ] Содержимое документа (`getJSON`, Y.Doc) не меняется от комментариев.
- [ ] Текст ↔ панель работает мышью и с клавиатуры; подсветка видна в forced colours.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода; CLAUDE.md обновлён.
