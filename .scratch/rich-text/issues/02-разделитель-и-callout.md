# 02 — Разделитель и callout

Type: task
Status: done — 2026-09-30, PR #29
Blocked by: 01
Source: [ADR-0009](../../../docs/adr/0009-rich-text-elements.md), решения 1, 3, 4, 8, 9

## Суть

Два новых блока. Разделитель — горизонтальная линия между частями документа. Callout —
выделенная рамкой и фоном заметка с вариантом `info` или `warning`, внутри абзацы и
списки. Оба вставляются через меню «/» и «Insert», проходят shared-схему, сохраняются и
рисуются до маунта редактора так же, как после.

## Срез работ

1. Shared (`shared/src/packages/documents/libs/`):
   - `DocumentNodeType`: `HORIZONTAL_RULE: "horizontalRule"`, `CALLOUT: "callout"`;
   - `CALLOUT_VARIANTS` (`as const`: `info`, `warning`) в `constants/`, тип варианта
     выводится из значения;
   - схема `document-content.validation-schema.ts`: `horizontalRule` без `attrs` и
     `content`; `callout` с `attrs: { variant }` (необязательный, только из
     `CALLOUT_VARIANTS`) и `content` вида `paragraph (paragraph | bulletList |
orderedList | taskList)*` (`z.tuple([paragraphNode], …)`, как у `listItem`). Оба — в
     union `blockNode`;
   - хранимый тип `document-block-node.type.ts`: два новых варианта;
   - `sanitizeDocumentContent`: `callout` с явным `variant` (по умолчанию `info`),
     `horizontalRule` как есть;
   - `getDocumentExcerpt`: callout отдаёт свои абзацы и списки (`getChildren`), разделитель
     — ничего;
   - `getDocumentTitle`: `findFirstHeading` переписать на `switch` с проверкой `never`
     (ADR-0009, решение 8).
2. Frontend, `frontend/src/_pages/document-editor/libs/extensions/`:
   - `get-document-extensions.ts`: убрать `horizontalRule: false` у StarterKit; обновить
     комментарий над функцией (сейчас он объясняет, почему rule выключен);
   - `callout.extension.ts` — свой `Node`: `group: "block"`, `content` как в схеме,
     `defining: true`, attribute `variant` с parseHTML, приводящим неизвестное значение к
     `info` (образец — `document-ordered-list.extension.ts`); `renderHTML` →
     `<aside data-type="callout" data-variant="…" role="note">`; `parseHTML` —
     `aside[data-type="callout"]`;
   - команды: вставить callout с вариантом; внутри callout та же команда меняет вариант;
     Enter в пустом последнем абзаце выводит курсор из callout; Backspace в начале пустого
     единственного абзаца убирает callout.
3. Пункты `DOCUMENT_INSERT_ITEMS`: «Divider», «Callout», «Warning callout».
4. Статичный рендер (`libs/components/static-document-content/static-document-content.tsx`):
   оба node рисуются через `renderHTML` без `nodeMapping`; тест проверяет, что HTML до и
   после маунта совпадает.
5. Стили `.document-content` в `frontend/src/app/globals.css`: `hr` (цвет `border`,
   отступы как у абзаца), `aside[data-type="callout"]` по вариантам. Новые токены
   `--callout-info`, `--callout-info-border`, `--callout-warning`,
   `--callout-warning-border` в `:root` и `@theme inline`; контраст текста на фоне не ниже
   4.5:1. Тема только светлая. Правило «последний блок без нижнего отступа» (`globals.css`
   около `& blockquote > :last-child`) распространить на callout.
6. `CLAUDE.md`: новые nodes в описании схемы и редактора.

## Файлы, общие с другими тикетами эпика

Порядок: 01, затем 02 и 03, затем 04, затем 05. Этот тикет правит те же файлы, что 03, 04 и
05: `DocumentNodeType`, `document-content.validation-schema.ts`,
`document-block-node.type.ts`, `sanitize-document-content.helper.ts`,
`get-document-excerpt.helper.ts`, `get-document-extensions.ts`,
`static-document-content.tsx`, `globals.css`, `DOCUMENT_INSERT_ITEMS`,
`document-schema-sync.test.ts`, `CLAUDE.md`. 02 и 03 можно вести параллельно в разных
worktree, но второй из них перед merge делает rebase и разрешает конфликты в этих файлах.

## Тесты

Shared (vitest):

- схема принимает `horizontalRule` и `callout` обоих вариантов; `422`-случаи: неизвестный
  `variant`, callout без абзаца первым, заголовок или таблица внутри callout, лишний
  attribute;
- `sanitizeDocumentContent` пишет `variant: "info"`, когда его нет;
- `getDocumentExcerpt`: текст callout входит, разделитель — нет;
- `getDocumentTitle`: заголовок внутри цитаты и списка находится, как раньше.

Frontend (vitest, jsdom):

- `document-schema-sync.test.ts`: документ «все блоки и метки» получает `<hr>` и callout;
  типы nodes редактора равны `DocumentNodeType`; `getJSON()` проходит схему;
- вставленный HTML `<aside data-type="callout" data-variant="danger">` становится `info`;
- Enter и Backspace в callout работают, как в срезе работ;
- меню «/»: «Divider», «Callout» вставляют свои блоки;
- статичный рендер разделителя и callout совпадает с HTML редактора.

Backend (`bun test`): `PATCH` с callout и разделителем — 200; с `variant: "danger"` — 422.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Руками в браузере: документ с разделителем и callout обоих вариантов сохраняется и после
  перезагрузки выглядит так же. Сохранение идёт простым JSON (`toPlainDocumentContent`), а
  jsdom кодировку server action не выполняет — attribute `variant` проверяется только здесь.
- Руками: viewer (ADR-0008) видит оба блока, изменить их не может.

## Решения

1. **Callout оборачивает блоки, а не вставляет пустой.** `setCallout(chain, variant)`
   (`libs/helpers/set-callout.helper.ts`) делает то же, что «Quote»: `wrapIn` выделенных блоков, так что
   «/callout» в строке с текстом делает callout из этой строки. Внутри callout та же
   команда меняет `variant` ближайшего callout. Там, где callout начаться не может
   (заголовок — callout открывается абзацем; пункт чек-листа — только абзацы), команда не
   применяется, и оба меню скрывают или гасят пункт. Цена: из заголовка callout не
   сделать, сначала «Text».
2. **Свой обработчик клавиш — только один: Enter в пустой строке не в конце callout
   добавляет строку.** Без него Enter доходит до `liftEmptyBlock` ProseMirror и делит
   callout на два. Два поведения из среза работ ProseMirror уже даёт сам, и своего кода
   для них нет (mutation testing показал, что написанные сначала обработчики ничего не
   меняли): Enter в пустой последней строке выводит её под callout (`liftEmptyBlock`;
   если строка единственная, callout исчезает), Backspace в начале пустой единственной
   строки убирает callout и оставляет строку (`joinBackward` поднимает её, в том числе
   под разделителем). Оба случая держат tests в `callout.extension.test.tsx`.
3. **Разделителя нет ни в callout, ни в пункте чек-листа** (пересмотрено после ревью
   PR #29; вопрос про чек-лист закрыл владелец). `setHorizontalRule` сам ставит линию
   уровнем выше и делит блок, оставляя пустые строки. `isDividerAllowed`
   (`libs/helpers/`) запрещает оба места: пункт «Divider» там не применяется (одной
   командой `chain.command(...)`, потому что цепочка Tiptap применяет шаги, даже когда
   команда в ней вернула `false`), а `DividerInputGuard` не даёт правилам ввода `---`,
   `—-`, `___ `, `*** ` сработать там: символ вводится как текст. Guard — отдельный
   extension, а не часть `Callout`: priority node меняет и порядок в схеме.
4. **Название ищется и внутри callout.** ADR-0009, решение 8, говорит, что в callout
   заголовков нет; это верно только для его прямых детей: пункт списка внутри callout
   держит любой блок (`paragraph block*`), в том числе заголовок. `getHeadingCandidates`
   (switch с `never`) спускается в callout, как в цитату, чтобы такой заголовок не
   терялся молча. Чек-лист, как и раньше, не обходится: в пункте только абзацы.
5. **Хранимый тип callout — `[DocumentParagraphNode, ...DocumentBlockNode[]]`**, как у
   `listItem`. Какие блоки идут после первого абзаца, ограничивает схема
   (`CALLOUT_CHILD_TYPES` и `refine` над общим `blockNode`), а не тип: узкий тип
   потребовал бы отдельной пересборки детей в `sanitizeBlock` ради того же результата.
6. **Фон info светлее blue-50.** На blue-50 (`oklch(0.97 0.014 254.6)`)
   `muted-foreground` (отмеченный пункт чек-листа внутри callout) даёт 4.34:1, ниже 4.5.
   Токен `--callout-info` — `oklch(0.985 0.01 254.6)`: 4.53:1 для `muted-foreground`,
   17:1 для текста. Warning (`oklch(0.987 0.022 95.3)`) даёт 4.56:1 и 17.3:1.
7. **Иконки пунктов** «Divider», «Callout», «Warning callout» добавлены в
   `frontend/src/libs/components/icon/icon.tsx` (формы lucide, как у остальных пунктов
   меню) — файл вне списка тикета, без него пункт меню не собрать.
8. **Тесты shared** — в новом файле `divider-and-callout.test.ts`, а не в
   `documents.test.ts`: тикет 03 правит тот же документ «все узлы», и два PR не должны
   конфликтовать в одном тестовом массиве.
9. **Документ, который кончается разделителем или callout,** в редакторе получает пустую
   строку после них (`TrailingNode` из StarterKit, так же как после списка или цитаты
   сегодня). Статичный рендер до маунта этой строки не рисует, поэтому низ такого
   документа при маунте вырастает на одну строку; тест на совпадение HTML берёт документ,
   который кончается абзацем.
10. **Команда callout — helper, а не команда extension.** Срез работ просит «команды»;
    сначала `setCallout` жил в `callout.extension.ts` и `DOCUMENT_INSERT_ITEMS`
    импортировал его оттуда. Страница редактора — серверный компонент и импортирует
    barrel констант, а `@tiptap/react` помечен `"use client"`: на сервере его значения —
    client references, и `Node.create` падал при загрузке страницы («Node.create is not a
    function», найдено в браузере, jsdom этого не видит). Поэтому `setCallout` — в
    `libs/helpers/set-callout.helper.ts` с одними type-импортами Tiptap, а test
    `document-insert-items.constant.test.ts` импортирует barrel с пустым моком
    `@tiptap/react`. Команда через `addCommands` потребовала бы module augmentation
    `interface Commands` (правило линтера про префикс `I`) и всё равно не решила бы
    импорт на сервере.
11. **Вариант callout хранится явно.** `sanitizeDocumentContent` пишет `variant: "info"`,
    даже когда его не прислали. Выравнивание в тикете 03 значение по умолчанию не пишет,
    чтобы байты уже сохранённых документов не менялись; сохранённых callout ещё нет,
    поэтому причины опускать `variant` нет.
12. **Правки ревью PR #29.** Пункт меню переименован в «Info callout»: «Callout»
    молча делал warning-callout info-callout. У `aside` есть `aria-label` «Info» /
    «Warning»: `role="note"` без имени читается одинаково. Вариант виден не только по
    цвету: иконка в левом отступе (CSS `::before` с `mask-image`, не содержимое
    документа, курсор до неё не доходит). В forced colors у callout рамка, у warning
    полоса пунктиром. При печати фон и иконка сохраняются (`print-color-adjust: exact`).
    Край callout — полоса слева 4px цвета `--callout-*-border`: 3.8:1 к странице и
    3.6:1 (info) / 3.7:1 (warning) к фону; светлая рамка 1.25–1.42:1 убрана. Выделенный
    целиком callout обводится, как разделитель. Вставленный или загруженный `aside`,
    который начинается списком, получает пустой первый абзац, а вложенный callout отдаёт
    свои блоки внешнему (`getContent` у правила parseHTML); раньше в первом случае
    callout пропадал, во втором оставался пустой внешний.
