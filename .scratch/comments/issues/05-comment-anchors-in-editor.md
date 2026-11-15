# 05 — Подсветка якорей, «Detached», связь текста и панели (frontend)

Type: task
Status: done 2026-11-15T17:14Z
PR: #129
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

- [x] Подсветка следует за текстом при своих и чужих правках, у viewer'а тоже.
  - evidence: review pass · PR #129 · - - · 238b8b1f4373b5b58d68043ed0b1c0070077b917
- [x] Удалённый текст и смена поколения переводят ветку в «Detached» с причиной; ветка рабочая.
  - evidence: review pass · PR #129 · - - · 238b8b1f4373b5b58d68043ed0b1c0070077b917
- [x] Содержимое документа (`getJSON`, Y.Doc) не меняется от комментариев.
  - evidence: review pass · PR #129 · - - · 238b8b1f4373b5b58d68043ed0b1c0070077b917
- [x] Текст ↔ панель работает мышью и с клавиатуры; подсветка видна в forced colours.
  - evidence: review pass · PR #129 · - - · 238b8b1f4373b5b58d68043ed0b1c0070077b917
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` с кодами выхода; CLAUDE.md обновлён.
  - evidence: review pass · PR #129 · - - · 238b8b1f4373b5b58d68043ed0b1c0070077b917

## Результат

- Расширение `DocumentCommentAnchors` (`libs/extensions/document-comment-anchors.extension.ts`)
  подключено только в `collaborationExtensions` (viewer тоже); узлов и меток не добавляет,
  `document-schema-sync.test.ts` не менялся. Декорации `span.comment-anchor[data-thread-id]`,
  активная ветка — `comment-anchor-active`.
- `resolveCommentAnchor(state, anchor)` (`libs/helpers/`, не в barrel: грузит y-tiptap, как
  `getCommentAnchor`) — обратная функция. Причины «Detached» по факту пробы ADR: оба конца найдены и
  `start >= end` — `deleted`; хотя бы один конец `null` (в том числе удалённый блок или ячейка) —
  `unavailable`; `generation` ветки не равен текущему — `restored` (`null` до первого тикета —
  не отсоединяет).
- Выбор интервала склейки: `COMMENT_ANCHOR_RECOMPUTE_DELAY` = 250 мс после первой чужой правки
  серии (проба: ~116 мс на 200 ветках и 955 КБ, то есть пересчёт занимает меньше половины
  интервала даже на худшем документе). До пересчёта места сдвигаются по разности документов до и
  после правки из Y.Doc (`findDiffStart`/`findDiffEnd`, потому что y-tiptap заменяет документ целиком и
  `tr.mapping` ничего не даёт). Локальная правка идёт только через `tr.mapping`, Y.Doc не читается;
  схлопнувшийся якорь просит один пересчёт, чтобы узнать причину. Новый список веток — пересчёт в
  ближайшей микрозадаче; тот же список или нет изменений — ничего. Таймер и микрозадача после
  `destroy` ничего не делают. Повторный замер — тикет 06.
- Панель: открытые ветки в порядке текста, затем группа «Detached» с причиной и цитатой (ветка
  остаётся рабочей: ответ, resolve); возврат текста (Undo, поздний апдейт) возвращает ветку на место.
  Связь: каретка в якоре, щелчок по подсветке и фокус в ветке делают её активной (`aria-current`,
  прокрутка панели); цитата ветки с местом — кнопка «Show “…” in the text» (выделяет и прокручивает);
  Mod-Alt-J (из текста, каретка в якоре) открывает панель и фокусирует ветку; Escape в ветке — каретка
  в начало якоря. `aria-live`: «New comment from <name>» на чужую новую ветку из уведомления комнаты
  (не своя, не после полного перечитывания, не повтор).
- Токены `comment-highlight`, `comment-highlight-active` в `globals.css` (цифры контраста в
  комментарии: текст ≥ 14,2:1 на активном), подчёркивание вместо цвета в forced colours.
- Диалог restore: строка «Comments on text that changes will be shown as detached.»; ветки
  прежнего поколения после перезагрузки уходят в «Detached» по `generation`.
- Решено без владельца, подтвердить:
  1. Хранилище расширения читается через `editor.storage` (`getCommentAnchorsStore`), а не через
     команды Tiptap: панель не должна загружать расширение (оно тянет `@tiptap/react` и y-tiptap, а
     тесты панели подменяют `@tiptap/react`).
  2. Каретка вне якорей не сбрасывает активную ветку; конец якоря «не внутри» (позиция строго меньше `to`).
  3. «Show in the text» — кнопка вокруг цитаты, а не клик по всей карточке (в карточке есть поля ввода).
  4. Заливка якоря — 60% прозрачности, чтобы подсветка `mark` и выделение присутствия под ней были видны.
- Проверка в браузере (проверяющий, PR #129): backend на 3101 и `next dev` на 3100, один владелец —
  три ветки по Ctrl-Alt-M дают три `span.comment-anchor`; щелчок по второй — одна
  `.comment-anchor-active` и карточка с `aria-current`; удаление абзаца переносит ветку в «Detached»
  с причиной «The commented text was deleted» и цитатой, ответ остаётся; Undo возвращает все три
  якоря; в эмуляции forced colours якоря подчёркнуты без заливки.
- Не проверено: роль viewer, чужие правки второго клиента, Mod-Alt-J и Escape в живом редакторе,
  строка restore-диалога вживую (строгий режим не включался), `aria-live` только на чужое — всё это
  только в тестах jsdom; интервал 250 мс на большом документе и цифры контраста на отрисованной
  странице — тикет 06.
- gate: VERIFIED (PR #129, раунд 1, без замечаний); Review depth: low — по умолчанию.
