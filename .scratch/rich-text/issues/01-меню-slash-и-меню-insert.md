# 01 — Меню «/» и меню «Insert» для существующих блоков

Type: task
Status: claimed — 2026-09-29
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

## Решения

1. **`command(chain)`, а не `command(editor, range?)`.** Одна и та же функция должна
   и выполнять пункт, и отвечать на `editor.can()`, а `editor.can()` — не editor, а
   цепочка без dispatch. Поэтому пункт получает цепочку команд и дописывает в неё своё
   изменение: `runInsertItem(editor, item, range?)` (`libs/helpers/`) строит
   `editor.chain().focus()` и, для меню «/», сначала `deleteRange(range)`;
   `canInsertItem` строит `editor.can().chain()`. Тип пункта по-прежнему выводится из
   значения (`DocumentInsertItem = (typeof DOCUMENT_INSERT_ITEMS)[number]`), форма
   проверяется `satisfies`.
2. **Параметр, не отдельная функция.**
   `getDocumentExtensions(editedLabel, { isEditable })`, по умолчанию `false`: вызовы
   без второго аргумента (статичный рендер, `getSchema`, schema-sync test) получают
   набор без меню, и схема от параметра не зависит. `DocumentWorkspace` читает `isEditable` один раз при создании редактора:
   смена роли на странице и так пересоздаёт workspace (ключ `<id>:<access>`). Вдобавок
   `allow` проверяет `editor.isEditable`.
3. **Radix `Popover` с `PopoverAnchor virtualRef`** (экспорт добавлен в `ui/ui.ts`):
   `onOpenAutoFocus`/`onCloseAutoFocus` → `preventDefault`,
   `updatePositionStrategy="always"` (якорь один на editor и читает текущий rect «/»
   из store, поэтому позиция пересчитывается каждый кадр, пока меню открыто),
   `collisionPadding` — меню переворачивается над строкой у нижнего края окна.
   Содержимое popover — `role="presentation"`, внутри `role="listbox"`: при «No
   results» listbox пуст, а текст «No results» лежит рядом, не внутри listbox.
4. **Состояние меню — store вне React.** Extension держит на каждый editor маленький
   store (`getSlashMenuStore`, WeakMap по editor): Suggestion пишет в него пункты,
   стрелки и Enter обрабатываются там же (`onKeyDown`), компонент читает его через
   `useSyncExternalStore` и отдаёт обратно клик и наведение мыши. Escape первым ловит
   Radix (слушатель на document в фазе capture) и закрывает меню через
   `exitSuggestion`; `/запрос` остаётся, и дальнейший ввод в том же запросе меню не
   открывает (так устроен `dismissedRange` у Suggestion). Клик или фокус вне меню и
   вне текста (например, на toolbar) закрывает меню так же; фокус и клик **в самом
   тексте** Radix не считает «снаружи» (`onInteractOutside` → `preventDefault`): иначе
   autofocus нового документа, пришедший после открытия меню, или возврат в окно
   закрывали бы меню. Клик в другом месте текста уводит курсор из `/запроса`, и
   Suggestion закрывает меню сам.
5. **Enter при «No results»** не перехватывается: строка разбивается как обычно, меню
   закрывается.
6. **Фильтр — по началу слова** названия или синонима, без учёта регистра: `hea` →
   три заголовка, `h2` → Heading 2, а `ist` — ничего. Подстрока в середине слова давала
   бы шум от одной-двух букв.
7. **«Text» виден и на строке, которая уже абзац.** `setParagraph` на абзаце
   возвращает `false`, и `can()` прятал бы «Text» почти везде, а тесты тикета ждут все
   пункты в пустой строке. Команда пункта —
   `first([setParagraph, «строка уже абзац»])`: на абзаце выбор только удаляет
   `/запрос`, из списка — поднимает строку.
8. **Списки и цитата — переключатели, как кнопки toolbar** (`toggleBulletList` и
   т. д.): в списке того же вида пункт снимает список. `can()` прячет то, что в этом
   месте невозможно (например, заголовки и цитату в пункте чек-листа).
9. **«Insert» — отдельный компонент** `libs/components/insert-menu/insert-menu.tsx` по
   образцу `BlockTypeMenu`, в `formatting-toolbar.tsx` — одна строка и разделитель,
   последним в toolbar. Пункты, которые `can()` не пропускает, показаны неактивными
   (`disabled`), а не скрыты: меню toolbar сохраняет форму.
10. **Иконки** Text, Heading 1–3 и Numbered list добавлены в `Icon`
    (`~/libs/components/icon/icon.tsx`) — формы lucide в том же штрихе: у дизайна своих
    нет.
11. **`/documents/new`.** «/» в строке под названием — правка: документ перестаёт быть
    пустым, шаблоны прячутся, первая правка создаёт документ. Если выбранный пункт
    оставляет текст пустым (пустой Heading 2), документ снова пустой: шаблоны
    возвращаются и toolbar снова неактивен — то же правило «шаблоны, пока текст пуст».
12. **Insert в строке-названии неактивна** (после ревью PR #27). «/» в названии не
    открывается (ADR-0009, решение 6), а Insert могла бы превратить название в абзац или
    цитату. Правило одно для обоих путей: пока курсор в названии, кнопка Insert
    `aria-disabled`, меню не открывается, а `title` объясняет почему («Blocks can't be
    inserted into the title»). Проверка названия — общий helper `isInDocumentTitle`
    (`libs/helpers/`), им пользуются и extension меню «/», и toolbar.
13. **Мелочи меню «/» после ревью.** Нажатие мышью в любом месте списка (поле, промежуток
    между пунктами, «No results») не забирает фокус из текста: `onMouseDown` →
    `preventDefault` на самом `PopoverContent`, клик по пункту по-прежнему выбирает его.
    Стрелки при пустом списке не перехватываются, как и Enter: курсор уходит со строки.
    `hideWhenDetached`: когда «/» прокручен за край колонки, список прячется, а не
    рисуется поверх toolbar. Активный пункт прокручивается в видимую часть и при смене
    списка, а не только при движении стрелками. Виртуальный якорь пересоздаётся для
    нового editor (`useMemo` по editor и store). Пункт меню «/» выглядит как
    `DropdownMenuItem` меню Insert (размер, отступы, цвет иконки у активного пункта).
