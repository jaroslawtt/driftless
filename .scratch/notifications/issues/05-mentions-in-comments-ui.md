# 05 — Упоминания в панели комментариев (frontend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/05
Blocked by: 03
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

В поле нового комментария и ответа ввод «@» открывает список людей с доступом; выбранный остаётся в тексте как `@Name`, запрос несёт `mentions` с диапазонами, комментарий показывает упомянутых подсвеченными. Узел Tiptap не добавляется, схема содержимого документа не меняется (упоминания только в комментариях, решение ADR).

## Срез работ

1. Серверное действие `documentMentionableAction` и схемы в `frontend/src/packages/document-comments/` и `frontend/src/packages/documents/` по образцу существующих (`requestDocumentComments`).
2. В `comment-field.tsx`: «@» в начале слова открывает список (`role="listbox"`, стрелки, Enter, Escape, `aria-activedescendant`, число найденных в `aria-live`), поиск по началу имени с задержкой 200 мс; выбор вставляет `@Name ` и запоминает диапазон; правка или удаление внутри диапазона сбрасывает упоминание.
3. Диапазоны живут в провайдере вместе с текстом поля (`DocumentCommentsProvider`), закрытие панели ничего не теряет; `requestId` и повтор после `unreachable` несут те же `mentions`.
4. В `comment-thread-card.tsx` упомянутые подсвечиваются по диапазонам из ответа, без HTML (`white-space: pre-wrap` сохраняется); у себя подсветка выделена.
5. Отказ 422 `invalid-mention` показывается в поле с сохранением текста; сообщение «Not everyone you mentioned can see this document».
6. Зритель использует список так же, как остальные роли.
7. `CLAUDE.md`: дополнение «Comments panel».

## Где в коде

- `frontend/src/_pages/document-editor/libs/components/document-comments-panel/comment-field.tsx`, `comment-thread-card.tsx`, `document-comments-provider.tsx`, `get-comment-failure-message.helper.ts`.
- `frontend/src/packages/document-comments/`, `frontend/src/packages/documents/`.
- `CLAUDE.md`.

## Тесты

Vitest: список по «@», выбор клавиатурой, диапазон сбрасывается при правке, `mentions` уходят в запрос, подсветка по диапазонам, 422 сохраняет текст, зритель получает список, закрытие панели сохраняет упоминания.

## Критерии приёмки

- [ ] Упоминание выбирается мышью и клавиатурой, список доступен для скринридера.
- [ ] В комментарии упомянутый подсвечен; текст не интерпретируется как HTML.
- [ ] Ввод «@name» без выбора из списка не создаёт упоминания.
- [ ] Схема содержимого документа и `getDocumentExtensions` не изменены.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
