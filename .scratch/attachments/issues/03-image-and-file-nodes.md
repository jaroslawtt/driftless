# 03 — Узлы image и file: схема, санитайзер, проверка Y.Doc, редактор и рендер (shared)

Type: task
Status: done 2026-11-16T20:35Z
PR: #167
Branch: attachments/03
Blocked by: 02
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Научить документ двум новым блокам, `image` и `file`, с атрибутом
`attachmentId`. Правило `CLAUDE.md`: новый узел требует изменения схемы
содержимого, санитайзера, проверки Y.Doc, статического рендера и
`document-schema-sync.test.ts` в одном тикете, иначе документ с узлом получит 422.
Вставки через интерфейс нет (тикет 05): узлы пока читаются и рисуются.

## Срез работ

1. `DocumentNodeType.IMAGE = "image"` и `FILE = "file"`; схема
   `documentContentValidationSchema`: оба — блочные атомы без содержимого, где
   допустим блок, кроме выноски, пункта чек-листа и ячейки таблицы (как
   `codeBlock` и таблица). `image.attrs`: `attachmentId` (UUID строчными),
   `alt` (до 200 кодовых точек, без управляющих символов, по умолчанию `""`);
   `file.attrs`: `attachmentId`, `name` (до 255 байт, подсказка), `size`
   (целое 0–25 MiB). Любой другой атрибут — отказ.
2. `sanitizeDocumentContent`: нормализует `alt` и `name`, добавляет явные
   значения по умолчанию, не пропускает чужих атрибутов; `getDocumentTitle`
   (исчерпывающий `switch`), `getDocumentExcerpt` (пропускает узлы),
   `getDocumentSearchText` (не включает ни `alt`, ни имя: вложения поиском не
   индексируются, решение 5 спеки).
3. `checkYjsDocument` и его правила: узел принимается, неизвестные атрибуты —
   4422; восстановление добавляет, но не удаляет (`getDocumentContentRepairs`
   узлов не трогает). Отметить, что сервер не проверяет существование файла:
   узел с id удалённого вложения валиден.
4. Расширения Tiptap `DocumentImage` и `DocumentFile`
   (`libs/extensions/`): атомы, `draggable`, `parseHTML` читает только
   собственный `data-*` и сбрасывает всё остальное (`src` из вставленного HTML
   не принимается: вставка чужого `<img src>` не создаёт узел); `renderHTML` для
   статического рендера. Узел-вид (`image`): `<img src="/api/documents/<documentId>/attachments/<attachmentId>">`
   с `alt`; `documentId` не атрибут узла: страница передаёт его опцией
   расширений (`getDocumentExtensions(…, { documentId })`) и видам узлов, и
   статическому рендеру, чтобы копия узла в другой документ не несла чужого id
   (без опции, например в предпросмотре версии, показывается «Файл
   недоступен»); у `alt`, `loading="lazy"`, при ошибке загрузки показывает «Файл недоступен»;
   `file`: карточка с именем, размером и ссылкой «Скачать». Оба подключаются в
   `getDocumentExtensions` для редактора и статического рендера, без новых
   записей в `DOCUMENT_INSERT_ITEMS` (тикет 05).
5. Стили в `globals.css` по токенам (картинка не шире колонки, фокусное кольцо,
   принудительные цвета); в `StaticDocumentContent` те же атрибуты без сдвига
   при монтировании.
6. **Версия схемы и совместимость (решение ADR тикета 01, развилка 5).**
   Новая схема — строгое надмножество старой. В
   `get-document-schema-version` добавить список принятых прежних версий
   (`ACCEPTED_PREVIOUS_SCHEMA_VERSIONS`, значение — хеш схемы до `image` и
   `file`) и функцию `isDocumentSchemaVersionAccepted(version)`: текущая или
   из списка. Её используют: чтение и восстановление версии истории
   (`document-version.service.ts`, оба места сравнения), проверка локальных
   копий в редакторе. Билет и upgrade комнаты (4426) остаются на строгом
   равенстве: старый открытый клиент перезагружается, это допустимо.
   Проверка содержимого схемой остаётся настоящей проверкой.
7. `document-schema-sync.test.ts`: узлы редактора равны `DocumentNodeType`,
   `getJSON()` каждого проходит схему.
8. `CLAUDE.md`: раздел узлов (атрибуты, где допустимы, пустой путь `src`).

## Где в коде

- `shared/src/packages/documents/libs/enums/document-node-type.enum.ts`,
  `libs/types/document-block-node.type.ts`,
  `libs/validation-schemas/document-content.validation-schema.ts`,
  `libs/helpers/sanitize-document-content/`, `get-document-title/`,
  `get-document-excerpt/`, `get-document-search-text/`.
- `shared/src/packages/collaboration/libs/helpers/` — `checkYjsDocument`,
  `getDocumentContentRepairs`, конвертеры Y.Doc.
- `shared/src/packages/collaboration/libs/helpers/get-document-schema-version/get-document-schema-version.helper.ts`
  и `helpers.ts` (экспорт `isDocumentSchemaVersionAccepted`).
- `backend/src/packages/document-versions/document-version.service.ts`
  (сравнения около :212 и :443), `libs/helpers/prepare-document-snapshot/`
  (запись остаётся текущей версией).
- `frontend/src/_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`
  (сравнения `copy.schemaVersion` около :391 и :1399),
  `frontend/src/libs/packages/local-copies/` (чтение записей других версий),
  `abandoned-local-copy.tsx`.
- `frontend/src/_pages/document-editor/libs/extensions/get-document-extensions.ts`,
  новые `document-image.extension.ts`, `document-file.extension.ts`,
  `document-schema-sync.test.ts`.
- `frontend/src/_pages/document-editor/libs/components/static-document-content/static-document-content.tsx`.
- `frontend/src/app/globals.css`.
- `CLAUDE.md`.

## Тесты

- Схема: валидный и невалидный узел (нет id, id не UUID, лишний атрибут,
  `src`, узел в ячейке таблицы, в выноске, в пункте чек-листа).
- `sanitizeDocumentContent`: идемпотентность, значения по умолчанию.
- `checkYjsDocument`: документ с узлами проходит; узел с лишним атрибутом — 4422.
- Вставка HTML с `<img src="https://…">` не даёт узла `image`.
- Статический рендер равен HTML редактора для обоих узлов; схема-синхронизация.
- Совместимость: версия истории, сохранённая при предыдущей схеме, читается
  (`compatible: true`) и восстанавливается после изменения; версия с чужой
  схемой по-прежнему `unsupported-schema`; локальная копия предыдущей схемы
  применяется, а не «устаревшая»; ticket и upgrade со старым хешем — 4426.
- Узел `image` получает `documentId` из опции, не из атрибута; копия узла в
  другой документ не переносит id.
- Заголовок, выдержка и поисковый текст документа с узлами не меняются.

## Критерии приёмки

- [x] Документ с узлами `image` и `file` сохраняется, открывается комнатой и
      проходит `POST /documents` без 422.
  - evidence: review pass · PR #167 · - - · e20071011a9bc968cac83575a716187d4b5ea941
- [x] Вставленный HTML с `src` не создаёт ссылку на внешний ресурс.
  - evidence: review pass · PR #167 · - - · e20071011a9bc968cac83575a716187d4b5ea941
- [x] Версии истории и локальные копии предыдущей схемы остаются читаемыми и восстанавливаемыми; тесты это показывают.
  - evidence: review pass · PR #167 · - - · e20071011a9bc968cac83575a716187d4b5ea941
- [x] Узлы не появляются в выдержке, заголовке и `search_text`.
  - evidence: review pass · PR #167 · - - · e20071011a9bc968cac83575a716187d4b5ea941
- [x] `document-schema-sync.test.ts` зелёный; статический рендер не двигает
      вёрстку при монтировании.
  - evidence: review pass · PR #167 · - - · e20071011a9bc968cac83575a716187d4b5ea941
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные; `CLAUDE.md` обновлён.
  - evidence: review pass · PR #167 · - - · e20071011a9bc968cac83575a716187d4b5ea941

### Результат (реализация)

- Узлы `image` и `file`: `DocumentNodeType`, схема содержимого (`z.strictObject`,
  `attachmentId` — UUID строчными, любой другой атрибут отказ), санитайзер
  (`alt: ""` по умолчанию, NFC, обрезка), `getDocumentTitle` / excerpt /
  search text пропускают оба узла; `checkYjsDocument` и конвертеры Y.Doc
  менять не пришлось (они общие), тесты фиксируют 4422 на лишний атрибут.
- Расширения `DocumentImage` / `DocumentFile`, опция `documentId` у
  `getDocumentExtensions`, проводка `documentId` через `DocumentWorkspace`,
  `PendingDocumentWorkspace` и `CollaborativeDocumentWorkspace`. Страница
  черновика и предпросмотр версии `documentId` не передают («File unavailable»).
- `ACCEPTED_PREVIOUS_SCHEMA_VERSIONS = ["9bca6e84"]` и
  `isDocumentSchemaVersionAccepted` (shared); использованы в
  `document-version.service.ts` (чтение и восстановление) и в
  `document-save-provider.tsx` (применение копий и признак «устаревшей»).
  Билет и upgrade комнаты не менялись (строгое равенство, 4426).
- Решено без владельца: ошибка загрузки картинки подменяет блок на
  «File unavailable» в DOM узла-вида (статический рендер этого не умеет, он
  без JS); `download` в ссылке файла ставится из подсказки `name`.

Проверка (verify-03, PR #167): VERIFIED со второго круга, глубина low. Первый
круг — REJECTED: `parseHTML` узлов брал `data-alt`, `data-name` и `data-size`
из вставленного HTML без пределов схемы, и вставленный узел с длинным или
многострочным именем или размером больше 25 MiB комната отвергала с 4422.
Исправлено в e200710: общие `normalizeAttachmentAlt` / `Name` / `Size`
(`shared/src/packages/documents/libs/helpers/normalize-attachment-text/`)
используют и санитайзер, и `getAttrs` обоих расширений; тесты вставки на
каждый случай; текущий хеш схемы закреплён литералом `27efd735`. Группы
находок: Act on — закрыто во втором круге; Consider — нет; Noted — вставленный
узел может нести `attachmentId` другого документа: адрес строится из
`documentId` страницы, поэтому показывается «File unavailable» и ничего не
утекает; Dismissed — нет.
