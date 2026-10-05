# 03 — Новый документ на Yjs; `PATCH`, `409` и автосохранение удаляются

Type: task
Status: open
Blocked by: 02
Source: [ADR-0010](../../../docs/adr/0010-real-time-collaboration-crdt.md), решения 6, 11

## Суть

`/documents/new` открывает черновик сразу на локальном Y.Doc. Первая правка создаёт
документ `POST /documents` с состоянием Y.Doc, сервер выводит из него `content`,
`title` и `excerpt`; затем тот же Y.Doc подключается к комнате, адрес меняется на
`/documents/<id>` через `history.replaceState`, как сегодня, и курсор остаётся на месте.
После этого у frontend нет ни одного вызова `PATCH`, и путь сохранения ADR-0007
удаляется целиком: `PATCH /documents/:id`, `409`, автосохранение и их тексты.

## Срез работ

1. Shared: `DocumentCreateRequestDto` и `documentCreateValidationSchema` получают
   `state` (base64 Y-обновления, предел длины в `DocumentValidationRule`); `content`
   из запроса уходит или становится необязательным (решить, ниже).
2. Backend (`backend/src/packages/documents/`):
   - `POST /documents`: состояние декодируется, Y.Doc строится, `content` выводится
     `yXmlFragmentToDocumentContent` и проходит ту же проверку, что правки комнаты;
     `collaboration_state` пишется вместе с документом; неправильное состояние — `422`;
   - удалить `PATCH /documents/:id`, `DocumentService.update`,
     `DocumentRepository.updateIfVersion`, `findAccessibleVersion`,
     `DocumentVersionConflictError`, `DocumentForbiddenError` (если больше не нужен),
     `documentUpdateValidationSchema`, `DocumentVersionConflictResponseDto` и их tests.
3. Frontend:
   - `NewDocumentWorkspace` на том же workspace, что тикет 02: локальный Y.Doc из
     `NEW_DOCUMENT` (`documentContentToYXmlFragment`), первая правка (шаблон тоже) —
     `documentCreateAction` с `state`, затем provider, затем `replaceState`;
   - правки между отправкой `POST` и подключением остаются в Y.Doc и уходят при
     подключении (sync step 2); статус «Saving…» до ack;
   - удалить `documentUpdateAction`, `createAutosave`, `createDocumentSaver`, ветку
     `conflict` и «Someone else changed this document», `toPlainDocumentContent`, если
     больше не нужен (`POST` шлёт base64), и их tests;
   - Share появляется после создания, как сегодня.
4. `CLAUDE.md`: убрать описание `PATCH`, `409`, `createAutosave`, `version` как
   оптимистичной блокировки; описать создание документа с состоянием.

## Файлы, общие с другими тикетами эпика

`document.controller.ts`, `document.service.ts`, `document.repository.ts`,
`document-save-provider.tsx`, `save-status.tsx`, `CLAUDE.md` — после 02; 04 и 05 идут
после этого тикета или параллельно с rebase.

## Тесты

Shared (vitest): схема запроса принимает base64 в пределах длины, отклоняет не-base64 и
слишком длинную строку.

Backend (`bun test`):

- `POST` с состоянием: `201`, `content`, `title`, `excerpt` выведены из состояния;
  комната затем открывается с тем же текстом без ленивой миграции;
- `POST` с состоянием, где недопустимый узел или ссылка `javascript:` — `422`;
- `PATCH /documents/:id` — `404` (маршрута нет).

Frontend (vitest, jsdom):

- первая правка вызывает `documentCreateAction` один раз с `state`, вторая — ни одного
  HTTP-вызова (она уходит в Y.Doc);
- правка во время `POST` после подключения оказывается в Y.Doc, отправленном в комнату;
- `replaceState`, а не `router.replace` (существующий test остаётся).

## Проверка в браузере

- «New document» → набрать название и текст быстро, не дожидаясь ответа `POST` — после
  перезагрузки весь текст на месте, без удвоения.
- Шаблон как первая правка — документ создан с текстом шаблона.
- Owner создаёт документ, сразу делится ссылкой; editor открывает её во втором
  контексте, пока owner печатает — оба видят одно и то же.
- Network: ни одного `PATCH`.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- `grep` по репозиторию не находит `documentUpdateAction`, `updateIfVersion`,
  `DocumentVersionConflictError`, «Someone else changed this document».

## Решения

_Пусто: заполняется при работе. Открытые вопросы:_

- `content` в `POST`: удалить из запроса или оставить и сверять с выведенным из
  состояния;
- предел длины base64 `state`: из 1 MiB содержимого и замеров ADR-0010 (состояние близко
  к JSON по размеру) — около 1.4 MiB base64, внутри лимита тела 2 MiB;
- нужен ли `DocumentForbiddenError` после удаления `PATCH` (ответы sharing используют
  свои ошибки).
