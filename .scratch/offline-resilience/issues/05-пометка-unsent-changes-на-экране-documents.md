# 05 — Экран Documents отмечает документы с неотправленными правками в этом браузере (frontend)

Type: task
Status: claimed 2026-11-02T13:12Z
Branch: offline-resilience/05
Blocked by: 01 — нужен пакет `local-copies` (индекс по `userId`) и записи `document:<id>`
Source: [ADR-0014](../../../docs/adr/0014-offline-local-copies.md), решение 9;
решение владельца 2026-10-27

## Суть

Строка документа на экране Documents (`/`, все вкладки, карточки и таблица), у которого в
IndexedDB этого браузера есть запись `document:<id>` вошедшего пользователя, показывает
бейдж «Unsent changes» после названия, вне ссылки, рядом с бейджем «Shared», если он есть.
Пометку рисует клиент после чтения store; сервер о копиях не знает, и HTML страницы без
пометки. Пометка исчезает, когда копия удалена (ack в другой вкладке, Discard changes,
Sign out). Черновики (`draft:<id>`) строк не имеют и не помечаются.

## Где в коде

Пути — от `frontend/src/_pages/documents/`, если не сказано иначе.

- Новый `libs/components/local-changes-provider/` — клиентский context вокруг заголовка и
  списка в `documents.tsx` (рядом с `DocumentsColumnsProvider`, `:207`): `userId` от
  страницы (`getCurrentUser()`, `documents.tsx:111`), множество id документов с записями.
  Чтение — при монтировании, при `visibilitychange` на `visible` и по сообщению
  `{ type: "changed", userId }` канала `driftless-local-copies`; компоненты читают через
  `useSyncExternalStore` (на сервере и при hydration — пустое множество).
- `frontend/src/libs/packages/local-copies/` — `readDocumentIdsWithLocalCopies(userId)`
  (индекс `userId`, только `document:`-ключи); сообщение `changed` после каждой записи,
  создающей или удаляющей запись (не после каждого дописанного обновления).
- Новый `libs/components/unsent-changes-badge/unsent-changes-badge.tsx` — вид
  `SharedBadge` (`libs/components/shared-badge/shared-badge.tsx`).
- `libs/components/recent-document-row/recent-document-row.tsx:84` и
  `libs/components/documents-table-row/documents-table-row.tsx:98` — бейдж после
  `SharedBadge`, вне `<a>`.
- `CLAUDE.md`: абзац экрана Documents — пометка.

## Решено при согласовании (2026-10-27)

- **Пометка в этом эпике** (решение владельца 2026-10-27). Это не список документов без
  сети: экран по-прежнему требует backend, пометка только у строк, которые он вернул.
- **Текст и доступность** (предложение тикета, принимается при согласовании):
  - видимый текст бейджа — «Unsent changes»; читается обычным текстом после названия, как
    «Shared»; accessible name ссылки — по-прежнему название;
  - у бейджа `title` — «Changes made in this browser haven't reached the server yet. Open
    the document to send them.» Это только подсказка мышью: клавиатура и screen reader
    её не получают, поэтому смысл должен держаться на видимом тексте «Unsent changes»;
    бейдж не фокусируется и не дублирует фразу скрытым текстом;
  - цвет текста `foreground-600` на белом и на `row-selected` (контраст ≥ 4.5:1, как у
    «Shared»); иконки нет — только текст, чтобы пометка не держалась на цвете;
  - появление пометки после монтирования не объявляется (`aria-live` нет): это состояние,
    а не событие; ширина названия усечена (`truncate`), так что высота строки не
    меняется и ничего не прыгает.
- **Ключ — вошедший пользователь**: копии другого `userId` пометок не дают.

## Вопросы, которые надо решить

- Документ с копией, которого нет на текущей странице (страница 2, фильтр): счётчика нет —
  предлагаю ничего не показывать вне строк.

## Тесты (сначала падают)

vitest, `fake-indexeddb`.

- `documents.test.tsx`:
  - запись `document:<id>` этого пользователя — у его строки «Unsent changes» в карточках
    и в таблице; у других строк нет; запись другого `userId` — пометки нет;
  - имя ссылки строки — название без «Unsent changes»;
  - сообщение `changed` после удаления записи — пометка исчезла без перезагрузки;
  - IndexedDB недоступен — пометок нет, ошибок нет.
- `unsent-changes-badge` test: текст и `title`.

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце. Набрать без сети в документе,
закрыть вкладку, открыть `/`: у строки «Unsent changes» в карточках и в `/?view=table`;
VoiceOver читает название, затем «Unsent changes». Открыть документ, дождаться «Saved»,
вернуться: пометки нет. Строка выбрана в таблице — бейдж читаем на `row-selected`.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Пометка есть ровно у документов с записью этого пользователя в этом браузере.
- `CLAUDE.md` описывает пометку.
