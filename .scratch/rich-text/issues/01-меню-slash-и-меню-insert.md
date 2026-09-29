# 01 — Меню «/» и меню «Insert» для существующих блоков

Type: task
Status: open
Blocked by: none
Source: [ADR-0009](../../../docs/adr/0009-rich-text-elements.md), решение 6

## Суть

Пользователь вставляет блок, введя `/` в тексте: появляется список блоков, ввод его
фильтрует, стрелки и Enter выбирают. Тот же список доступен из меню «Insert» в toolbar.
В этом тикете список содержит только блоки, которые редактор уже умеет: заголовки 1–3,
маркированный, нумерованный и чек-лист, цитату, абзац. Схема содержимого в shared не
меняется. Задача тикета — инфраструктура, на которую тикеты 02–05 добавляют по записи.

## Срез работ

1. Пакет `@tiptap/suggestion` ровно `3.31.3` (без `^`) в `frontend/package.json`;
   `pnpm install` из корня.
2. Список пунктов `DOCUMENT_INSERT_ITEMS` в
   `frontend/src/_pages/document-editor/libs/constants/` (`as const`, экспорт из
   `constants.ts`): `id`, `label`, `keywords` (синонимы для поиска: «h1», «title», «todo»,
   «checkbox»…), `icon` (имя из `Icon`, `~/libs/components/components`), `command(editor,
range?)`. Тип пункта выводится из значения, а не пишется руками.
3. Extension `SlashMenu` рядом с остальными в `libs/extensions/` на `Suggestion`:
   - `char: "/"`, открытие только в начале строки или после пробела;
   - `allow`: не в `codeBlock` (появится в тикете 04 — условие пишется по имени node уже
     сейчас) и не в первой строке-заголовке документа;
   - пункт показывается, только если `editor.can()` для его команды истинно;
   - команда сначала удаляет `/запрос` (`range`), затем меняет блок;
   - подключается в `get-document-extensions.ts` только для редактируемого документа
     (viewer меню не получает; `getDocumentExtensions` сегодня принимает только
     `editedLabel` — добавить параметр или отдельную функцию, решить и записать в
     «Решения»).
4. Компонент `SlashMenu` в `libs/components/slash-menu/`:
   - позиция — от `clientRect` Suggestion; предложение: Radix `Popover` из `radix-ui` с
     `Popover.Anchor virtualRef` и `onOpenAutoFocus` → `preventDefault` (фокус не уходит из
     текста). Выбранный способ — в «Решения»;
   - `role="listbox"`, пункты `role="option"` с `id` и `aria-selected`; поле текста на
     время открытого меню получает `aria-controls`, `aria-activedescendant`,
     `aria-autocomplete="list"` и теряет их при закрытии; роль поля не меняется
     (ADR-0009, решение 6);
   - стрелки вверх/вниз с переходом через край, Enter выбирает, Escape закрывает и
     оставляет введённый текст, клик мышью выбирает;
   - «No results» при пустом фильтре, число найденных — в `aria-live="polite"`;
   - стили — токенами темы (`popover`, `accent`, `foreground-600`), тема только светлая.
5. Меню «Insert» в `libs/components/formatting-toolbar/formatting-toolbar.tsx` по образцу
   `BlockTypeMenu` (`libs/components/block-type-menu/block-type-menu.tsx`): shadcn
   `DropdownMenu` внутри `Toolbar.Button asChild`, пункты из `DOCUMENT_INSERT_ITEMS`,
   после выбора курсор возвращается в текст (`onCloseAutoFocus`, как там). Кнопка
   неактивна (`aria-disabled`), пока редактора нет и пока документ пустой (`isInert`).
6. `CLAUDE.md`, раздел «Document editor»: меню «/», меню «Insert», `DOCUMENT_INSERT_ITEMS`
   как единственное место, куда добавляется новый блок.

## Файлы, общие с другими тикетами эпика

Порядок работы: 01, затем 02 и 03, затем 04, затем 05. Каждый следующий тикет правит:
`get-document-extensions.ts`, `DOCUMENT_INSERT_ITEMS`, `formatting-toolbar.tsx`,
`frontend/package.json` и `pnpm-lock.yaml`, `CLAUDE.md`. Тикет 01 закладывает форму этих
мест так, чтобы новый блок был одной записью в списке, а не правкой компонента меню.

## Тесты (vitest, jsdom)

jsdom не умеет вводить текст в `contenteditable` и измерять выделение: `/` вставляется
командой редактора (экземпляр — `element.editor`), `Range.getClientRects` и
`document.elementFromPoint` заглушены, как в существующих тестах редактора.

- `/` в пустой строке открывает меню со всеми пунктами; `/hea` оставляет три заголовка;
  `/zzz` — «No results»;
- стрелки двигают `aria-selected` и `aria-activedescendant` поля, Enter применяет пункт:
  строка становится заголовком 2 / списком / цитатой, текст `/запрос` удалён;
- Escape закрывает меню, `/запрос` остаётся текстом, атрибуты ARIA с поля сняты;
- `/` в середине слова (`a/b`) и в первой строке-заголовке меню не открывает;
- viewer: меню нет;
- меню «Insert»: пункт вставляет блок, курсор в тексте; кнопка `aria-disabled` у пустого
  нового документа;
- `document-schema-sync.test.ts` не меняется и остаётся зелёным (новых nodes нет).

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Руками в браузере: меню «/» работает с клавиатуры и мышью; экранный диктор (VoiceOver)
  объявляет текущий пункт и число результатов; меню не перекрывается краем окна у нижней
  строки документа.
- Руками в браузере: документ, в который блоки вставлены через «/» и через «Insert»,
  сохраняется и после перезагрузки выглядит так же (сохранение идёт простым JSON через
  `toPlainDocumentContent`; jsdom кодировку server action не проверяет).
