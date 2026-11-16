# 04 — Упоминания в комментариях (backend)

Type: task
Status: done 2026-11-16T15:26Z
PR: #155
Branch: notifications/04
Blocked by: 03
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Комментарии получают упоминания: таблица, общие схемы, проверка доступа упомянутых, список кандидатов и производитель `mention`. Этот тикет идёт после 03: оба правят `document-comment.service.ts` и `document-comment-listener.interface.ts`, общих файлов в одной волне быть не должно.

## Срез работ

1. Таблица `document_comment_mentions (comment_id, user_id, range_start, range_end)` с каскадом по комментарию и пользователю, модель без импорта `config`, миграция из `pnpm --filter @driftless/backend db:generate`.
2. Общие схемы в `shared/src/packages/document-comments/`: поле `mentions` (`{ userId, start, end }`, не более 20, диапазоны в code points внутри тела, `z.strictObject`) в запросах создания треда, ответа и правки комментария; `mentions` в ответе комментария; код отказа `invalid-mention`: 422 в новом перечне `DocumentCommentUnprocessableCode` (`shared/src/packages/document-comments/libs/constants/`), не в `DocumentCommentErrorCode`, все значения которого контроллер отдаёт как 409 (`document-comment.controller.ts:54`, :68); контроллер отдаёт его 422 через `HTTPException` с `code` и не добавляет в набор `CODES`. Первичный ключ `(comment_id, range_start)`, индекс `(user_id)`, `check (range_start >= 0 and range_end > range_start and range_end <= 2000)`.
3. Сервис: каждый `userId` должен иметь доступ к документу сейчас (владелец, `document_members`, в том числе через пространство), иначе 422 `invalid-mention` без названия документа и без раскрытия, кто существует; правка заменяет упоминания; запись упоминаний в той же транзакции, что комментарий, под теми же блокировками (строку документа не блокировать).
4. `GET /documents/:id/mentionable?q=` для любой роли с доступом: `{ items: [{ id, fullName }] }`, без email, не более `NotificationLimit.MENTIONABLE_MAX` = 10, поиск по началу **любого слова** `full_name` без учёта регистра (`escapeLikePattern`), порядок `full_name COLLATE "und-x-icu"`, `id`, без самого вызывающего, `q` 0–100 символов без управляющих (пустой допустим), 422 для неверного `q`; 404 без доступа и для Trash. Ограничитель 120 запросов в минуту на пользователя (`NotificationLimit.MENTIONABLE_PER_MINUTE`, корзины внутри `DocumentCommentService`, как корзины записей) принадлежит пакету `document-comments`; 429 с `Retry-After`.
5. Производитель `mention` через `IDocumentCommentWriteListener.onCommentWritten` тикета 03: сервис комментариев сам считает `addedMentionIds` (при создании все упомянутые, при правке разность старого и нового набора `userId`) и передаёт их в событии; упомянутый получает `mention` вместо `comment-reply` по тому же комментарию, **если у него включён тип `mention`** (иначе `comment-reply`, как другие авторы треда); при правке уведомление только за новых; не автору; упоминание себя разрешено и молчит; идемпотентность — частичный уникальный индекс `(user_id, comment_id) where type = 'mention'`.
6. `CLAUDE.md`: дополнение «Comments storage and API» и «Notification producers».

## Где в коде

- `backend/src/packages/document-comments/document-comment.service.ts`, `document-comment.repository.ts`, `document-comment.controller.ts`, `libs/interfaces/document-comment-write-listener.interface.ts` (создан тикетом 03; `document-comment-listener.interface.ts` не меняется), `libs/exceptions/`.
- `shared/src/packages/document-comments/libs/validation-schemas/`, `libs/constants/document-comment-error-code.constant.ts` (не меняется), новый `libs/constants/document-comment-unprocessable-code.constant.ts`, `libs/constants/document-comment-limit.constant.ts` (`MENTIONS_MAX` = 20).
- Новый: `backend/src/packages/document-comments/document-comment-mention.model.ts`.
- `backend/src/packages/notifications/` (из 02 и 03), `CLAUDE.md`.

## Тесты

- Уведомление `mention` пишется после ответа POST без `await`: тест ждёт `settled()` барреля `notifications` перед проверкой строк.
Реальная БД: упомянуть человека без доступа — 422 и в ответе нет названия документа; `mentionable` не отдаёт email, зритель его читает, Trash — 404; правка не шлёт повторное `mention`; упомянутый получает один `mention`, а не `mention` и `comment-reply`; каскад при удалении комментария; запись комнаты не задерживается. Vitest для схем.

## Критерии приёмки

- [x] Упоминание без доступа отвергнуто 422 с `code: "invalid-mention"`, тело комментария остаётся простым текстом.
  - evidence: review pass · PR #155 · - - · 7169fae
- [x] Упомянутый с отключённым `mention` и включённым `comment-reply` получает `comment-reply`.
  - evidence: review pass · PR #155 · - - · 7169fae
- [x] `mentionable` не отдаёт email; зритель его читает.
  - evidence: review pass · PR #155 · - - · 7169fae
- [x] `document-comments` не импортирует `notifications`.
  - evidence: review pass · PR #155 · - - · 7169fae
- [x] Миграция сгенерирована `db:generate`.
  - evidence: review pass · PR #155 · - - · 7169fae
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
  - evidence: review pass · PR #155 · - - · 7169fae

## Результат

Таблица `document_comment_mentions`, миграция `0018_broad_la_nuit` (из `db:generate`),
`mentions` в запросах и ответах комментариев, `DocumentCommentUnprocessableCode`,
`GET /documents/:id/mentionable`, производитель `mention` с вытеснением
`comment-reply`; раздел «Mentions in comments» и дополнение «Notification
producers» в `CLAUDE.md`.

Решено при реализации (ADR молчал или допускал два прочтения):

1. Диапазоны считаются в code points **обрезанного** тела (его же сохраняет схема
   тела); `mentions` в запросе необязательно (`.optional()`, а не `.default([])`),
   чтобы тип запроса на frontend не потребовал нового поля до тикета 06.
2. Правка проверяет доступ у **каждого** `userId` запроса, не только у новых
   (ADR: «каждый userId должен иметь доступ сейчас»): оставленное упоминание
   того, кто потерял доступ, даёт 422, пока клиент его не уберёт.
3. Повтор уже применённого запроса упоминания не проверяет и не пишет (возврат
   до проверки), как и остальные записи.
4. Ограничитель `mentionable` — второй набор корзин в `DocumentCommentService`;
   `DocumentCommentError` получил `retryAfterSeconds` (2 у записи, 1 у
   `mentionable`), статическое поле сервиса убрано.
5. Производитель сам перепроверяет доступ упомянутых (`findReadableUserIds`:
   не Trash, владелец или участник), потому что доступ мог смениться после
   проверки в сервисе комментариев; `told` берётся из ответа `recordMany`
   (включая уже существовавшую строку `mention`).
6. Фикстуры комментариев в трёх frontend-тестах получили `mentions: []`.

Мутации (каждая поймана тестом, откачена): вычитание упомянутых из адресатов
`comment-reply` убрано; вычитаются все упомянутые, а не получившие `mention`;
проверка доступа выключена; `addedMentionIds` равен всем новым id; совпадение по
началу слова выключено; отображение 422 `code` выключено; автор не исключён.

gate: VERIFIED — PR #155, merge-коммит 0ee32f3 (verify-04 с первого круга; мутанты M1, M3 и свой пойманы). Малый круг после проверки (7169fae): тест 429 на замороженных часах вместо реального времени, запись упоминаний и ответов — отдельные задачи (сбой упоминаний не теряет ответы), в CLAUDE.md — бэкенд и фронтенд выкатываются вместе; гейт fast на 7169fae зелёный (прогнан оркестратором). Не сделано (low): `mentionable` не находит слово после дефиса или апострофа («Anna-Maria», «O'Brien»).
