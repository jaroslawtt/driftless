# 02 — Вложения: хранилище на диске, таблица, маршруты, пределы, копирование (backend)

Type: task
Status: done 2026-11-16T18:46Z
PR: #165
Branch: attachments/02
Blocked by: 01
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Дать бэкенду вложения: приём потока, проверка типа по байтам, запись на
локальный диск через `IAttachmentStorage`, строка в базе, скачивание,
список, удаление, копирование между документами и пределы. Узлов в тексте
ещё нет (тикет 03), мост через Next — тикет 04. Контракты `shared` идут здесь.

## Срез работ

1. Конфигурация: `ATTACHMENTS_DIR` в схеме окружения и в `config`
   (`attachments: { dir }`). Значение по умолчанию в dev — каталог внутри
   репозитория (например `backend/.data/attachments`), добавленный в
   `.gitignore`; запись в `backend/.env.example`. В тестах каталог временный,
   его создаёт и удаляет сам тест.
2. Интерфейс `IAttachmentStorage` (`write(key, stream)`, `read(key)`,
   `delete(key)`, `exists(key)`, `list()` для уборщика) и единственная
   реализация `LocalDiskAttachmentStorage`: ключ проверяется по шаблону UUID до
   обращения к диску, путь `ab/cd/<uuid>`, запись во временный файл в
   `<dir>/tmp` и `rename`, счётчик байт на лету, на превышении предела поток
   обрывается и временный файл удаляется. Сервис знает только интерфейс.
3. Таблица `document_attachments`: `id` uuid, `document_id` (каскад),
   `uploader_id` (`ON DELETE SET NULL`), `name`, `content_type` (определённый по
   байтам), `kind` (`image` | `file`, проверка), `size_bytes`, `sha256`, `width`
   и `height` (nullable), `storage_key`, `created_at`; индекс по
   `(document_id, created_at)`. Миграцию получить `db:generate`, без заранее
   назначенного номера.
4. Контракты в `shared/src/packages/attachments/`: DTO и `z.strictObject`-схемы
   ответа, списка, копирования (`{ sourceAttachmentId }`), `AttachmentsApiPath`,
   `AttachmentErrorCode`, `AttachmentLimit` (файл 25 MiB, картинка 10 MiB и
   40 Мпикс, 16 384 px по стороне, 100 вложений и 200 MiB на документ, 2 GiB на
   владельца документа) и список `ATTACHMENT_IMAGE_TYPES`.
5. Маршруты за `sessionPlugin`, под `/documents/:id/attachments`:
   - `POST /` — сырое тело, имя в `X-Attachment-Name` (UTF-8, percent-encoded);
     доступ проверяется до чтения тела; нужен `Content-Length`: без него 411 без
     `code`, а тело короче или длиннее заголовка обрывает приём и ничего не
     записывает (ADR-0022, решение 2); ответ 201
     `{ id, kind, name, size, contentType, width, height }`.
   - `GET /` — список вложений документа (любая роль).
   - `GET /:attachmentId` — поток файла (мост Next отдаёт его по адресу
     `/api/documents/<documentId>/attachments/<attachmentId>`, тот же id
     документа, контракт ADR тикета 01); заголовки по спеке
     (`nosniff`, `Content-Security-Policy`, `ETag`, `Cache-Control: private,
     no-cache`, `Content-Disposition: attachment` кроме картинок из списка,
     `filename*=`); `If-None-Match` → 304 после повторной проверки доступа.
   - `DELETE /:attachmentId` — только владелец документа, 204; строка и файл.
   - `POST /copy { sourceAttachmentId }` — владелец или редактор целевого
     документа, чтение исходного вложения обязательно; новый файл и новая
     строка (файл копируется, не делится); исходное, которого вызывающий не
     видит, — 404.
6. Права: загрузка, копирование — владелец и редактор (наблюдатель 403);
   документ в корзине, чужой и удалённый участник — 404 на все маршруты;
   вложение другого документа по этому id — 404. Архивный документ работает как
   обычный. Доступ читается в транзакции запроса, строку `documents` не
   блокируем (блокировка задержала бы запись комнаты).
7. Пределы под `pg_advisory_xact_lock` на документ и на владельца до вставки,
   отказ ничего не записывает и удаляет временный файл: 413 `file-too-large`
   (по `Content-Length` и по счётчику потока), 413 `image-too-large`, 422
   `invalid-name`, 422 `invalid-image` (заголовок картинки не читается),
   422 `image-dimensions`, 409 `document-limit`, 409 `owner-quota`, 503
   `storage-unavailable` (запись не удалась). SVG и любой тип вне списка
   картинок — `kind: file`, `application/octet-stream`.
8. Очистка имени (NFC, управляющие символы, разделители пути, точки и пробелы по
   краям, 255 байт) и определение типа/размеров по первым байтам — чистые
   функции в `libs/helpers/`.
9. Лимит записи в 30 в минуту на пользователя через существующий `TokenBucket`
   (`backend/src/libs/packages/token-bucket/`): 429 с `Retry-After`.
10. `CLAUDE.md`: таблица, маршруты, заголовки, пределы, `IAttachmentStorage`,
    `ATTACHMENTS_DIR`, ограничение «один процесс, один диск».

## Где в коде

- новый `backend/src/packages/document-attachments/` (model → entity →
  repository → service → controller, barrel, `libs/packages/attachment-storage/`
  для интерфейса и `LocalDiskAttachmentStorage`, colocated тесты), по
  `.claude/architecture.md`.
- новый `shared/src/packages/attachments/` и экспорт из `shared/src/index.ts`.
- `backend/src/libs/packages/config/config.package.ts`,
  `libs/types/app-config.type.ts`, `libs/validation-schemas/environment.validation-schema.ts`,
  `config.test.ts`.
- `backend/src/libs/packages/server-application/server-application.ts` —
  регистрация контроллера.
- `backend/src/index.ts` — проверить `maxRequestBodySize` у `Bun.serve`
  (по умолчанию 128 MiB) и привести его в согласие с пределом.
- `backend/src/packages/documents/document.repository.ts` — существующие
  проверки доступа (`findAccessible`, `findAccessibleVersion`) переиспользовать.
- `backend/drizzle/` — миграция и journal.
- `backend/.env.example`, `.gitignore`.
- `CLAUDE.md`.

## Тесты

- `bun test` с временным каталогом: загрузка, повтор, чтение, удаление,
  копирование, 304.
- Тип по байтам: PNG с расширением `.txt`, `Content-Type: image/svg+xml` с
  телом PNG, SVG, HTML, пустой файл, усечённый PNG.
- Путь: имена `../../x`, `a/b`, NUL, длинное имя; ключ не из UUID не доходит
  до диска.
- Роли и состояния: viewer 403, чужой 404, корзина 404, архив работает, удалённый
  участник 404, вложение чужого документа 404.
- Пределы 409/413/422 и что временный файл исчез, диск и строки не изменены.
- Заголовки скачивания: `nosniff`, CSP, `attachment` для SVG и PDF, inline для PNG.

## Критерии приёмки

- [x] Файл виден только через `IAttachmentStorage`; `ATTACHMENTS_DIR` читается
      из окружения, dev-каталог в `.gitignore`.
  - evidence: review pass · PR #165 · - - · 85dcd7abda85a726b597d9aec2138a09f06c7693
- [x] Тип определяется по байтам, SVG отдаётся только как скачивание.
  - evidence: review pass · PR #165 · - - · 85dcd7abda85a726b597d9aec2138a09f06c7693
- [x] Ни один путь на диске не строится из пользовательских данных.
  - evidence: review pass · PR #165 · - - · 85dcd7abda85a726b597d9aec2138a09f06c7693
- [x] Наблюдатель получает 403 на загрузку, но скачивает; корзина и чужой — 404.
  - evidence: review pass · PR #165 · - - · 85dcd7abda85a726b597d9aec2138a09f06c7693
- [x] Отказы по пределам имеют коды из списка, ничего не записывают и не
      оставляют временных файлов.
  - evidence: review pass · PR #165 · - - · 85dcd7abda85a726b597d9aec2138a09f06c7693
- [x] Копирование создаёт новый файл и новую строку в целевом документе.
  - evidence: review pass · PR #165 · - - · 85dcd7abda85a726b597d9aec2138a09f06c7693
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные; `CLAUDE.md` обновлён.
  - evidence: review pass · PR #165 · - - · 85dcd7abda85a726b597d9aec2138a09f06c7693

## Результат

Бэкенд вложений готов: пакет `backend/src/packages/document-attachments/`
(model, entity, repository, service, controller, barrel), `IAttachmentStorage` с
единственной реализацией `LocalDiskAttachmentStorage`, контракты в
`shared/src/packages/attachments/`, миграция `0019_thin_stephen_strange.sql`
(получена `db:generate`), `ATTACHMENTS_DIR` в конфигурации, `.env.example` и
`.gitignore` (`backend/.data/`), `CLAUDE.md`.

Решения по месту (ADR не менялся):

- `write` возвращает «подготовленный» объект (`commit()` делает `rename`,
  `discard()` убирает временный файл): так порядок ADR (временный файл →
  транзакция с замками и вставкой → `rename` → коммит) выполняется без
  расширения списка методов интерфейса.
- Тип и размеры считает прозрачный поток-инспектор (`createUploadInspector`)
  на пути в хранилище: картинка выше 10 MiB обрывает приём сразу; для заголовка
  хранится первый 1 MiB (JPEG с длинными APP-сегментами, у которых кадровый
  заголовок дальше 1 MiB, получит `invalid-image`).
- Пустой файл — `kind: file`, 0 байт (кода для него в ADR нет). Усечённый PNG —
  `invalid-image`.
- Тело, не совпавшее с `Content-Length` (короче, длиннее, оборванное), и
  нечисловой заголовок — 400 без `code`; 400 добавлен в `HttpCode` вместе с 411.
  Порядок: доступ → 429 → 411/400 → 413 → имя → тело.
- `/` и `\` в имени заменяются на `_` (имя не путь, а только отображается):
  `../../x` → `_.._x`.
- Лимит записи 30 в минуту считает загрузку, копирование и удаление; пустая
  квота владельца и документа считаются в транзакции под замками документа,
  затем владельца.
- `maxRequestBodySize` Bun = 25 MiB + 1 MiB запаса, чтобы файл чуть выше предела
  получил 413 `file-too-large` с кодом, а не голый ответ Bun.
- Прелоад тестов (`bun-test.setup.ts`) направляет `ATTACHMENTS_DIR` во
  временный каталог прогона и удаляет его в конце.

Проверки: `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды 0 (744 теста
бэкенда проходят, в том числе 38 новых: хелперы, диск, маршруты, роли,
пределы, копирование, лимит записи). Не проверено: загрузка настоящего файла
25 MiB по HTTP через `Bun.serve` (тесты идут через `app.request`, без сокета и
без `maxRequestBodySize`); поведение нескольких процессов (вне эпика).

Проверка (verify-02, PR #165): VERIFIED, глубина low. Группы находок:
Act on — нет; Noted — нет; Dismissed — нет.

- Consider (долг, в тикет 07): нет теста с параллельными загрузками на пределе
  документа и квоте владельца — удаление `lockDocument` или `lockOwner`
  (`document-attachment.service.ts:312-313`) оставляет все 38 тестов
  зелёными. Нужен тест: две параллельные загрузки на пределе, ровно один 201 и
  один 409.
