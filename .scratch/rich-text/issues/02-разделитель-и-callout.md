# 02 — Разделитель и callout

Type: task
Status: open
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
