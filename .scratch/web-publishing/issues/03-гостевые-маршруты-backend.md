# 03 — Backend гостя: `GET /published/:token` и картинки снимка, лимит адреса, единый 404

Type: task
Status: done 2026-11-22T01:29Z
PR: #282
Blocked by: 02
Source: ../spec.md (решения 4–8, 10, 12, 15; «Риски» — первый анонимный вход); docs/product/critic/web-publishing-2026-11-22.md (замечание 2); ADR-0029

## Суть

Первые маршруты backend без `sessionPlugin`. Гость по токену получает снимок —
`{ title, content, publishedAt, updatedAt }` и ничего больше — и байты картинок, названных в
снимке. Любое «нет» — один и тот же 404. Отказывает только корзина адреса клиента; корзины
токена и процесса лишь предупреждают, чтобы скрипт с подменой адресов не мог выключить
опубликованную страницу. Выключатель всё ещё `false` в main (тесты закрепляют `"true"`).

## Срез работ

1. Контроллер `publishedController` под `ApiPath.PUBLISHED` (`/published`), без
   `sessionPlugin`, в `server-application.ts`; сервис в пакете `document-publications`.
2. `GET /published/:token`. Порядок: выключатель (404) → токен не формы 43 символов base64url —
   404 без запроса к базе → корзина адреса клиента (`getClientAddress` из
   `X-Driftless-Client-Address`; 60 в минуту, 429 `{ message }` с `Retry-After`) → корзины
   токена (600 в минуту) и процесса (3000 в минуту) — одно `console.warn` фиксированного текста
   за окно, без токена, запрос идёт дальше → поиск публикации (с `documents.trashed_at is null`
   как вторая защита) → 404 `{ message: "Page not found" }` или 200
   `{ title, content, publishedAt, updatedAt }` (`z.strictObject` в shared).
3. `GET /published/:token/attachments/:attachmentId`. Тот же порядок, корзина адреса 300 в
   минуту. Байты отдаются, только если вложение (а) принадлежит документу публикации, (б) его id
   в `getDocumentAttachmentIds(снимок)`, (в) `kind = image` и тип из списка картинок, найденный
   по байтам; иначе — тот же 404. `If-None-Match` → 304 только после всех проверок. Файл,
   пропавший с диска, — 404.
4. Заголовки. JSON: `Cache-Control: no-store`, `X-Robots-Tag: noindex, nofollow, noarchive`,
   `Referrer-Policy: no-referrer`. Картинка: те же, что у участника
   (`Cache-Control: private, no-cache`, `ETag`, `X-Content-Type-Options: nosniff`,
   `Content-Security-Policy: default-src 'none'; sandbox`), `Content-Disposition: inline;
filename*=UTF-8''…`, плюс `X-Robots-Tag` и `Referrer-Policy: no-referrer`. Ни `public`, ни
   `max-age`.
5. Одинаковый 404 (тело и заголовки) для: выключателя, неверной формы, неизвестного токена,
   снятой публикации, документа в Корзине, удалённого документа и удалённого аккаунта,
   чужого вложения, вложения не из снимка, не-картинки.
6. Граница модуля: публичный контроллер и сервис не импортируют `document-comments`,
   `document-versions`, `collaboration`, `sessions`, `user-avatars` (тест читает их импорты).
7. Логи: событие и код; ни токена, ни id документа, ни адреса клиента.

## Где в коде

- `backend/src/libs/packages/server-application/server-application.ts:24–55`
  (`ApiPath` → контроллеры), `shared/src/libs/enums/api-path.enum.ts:1`.
- `backend/src/packages/document-attachments/document-attachment.controller.ts:113–117`
  (заголовки), `:238` (`inline` только картинке) — образец потока, `ETag` и 304.
- `backend/src/libs/packages/attachment-storage/` (`IAttachmentStorage`, `detectAttachmentType`).
- `backend/src/packages/auth/libs/helpers/get-client-address.helper.ts:16`.
- `backend/src/libs/packages/rate-limiter/rate-limiter.package.ts:15`, `:85`
  (`RateLimiter`, предупреждающий `ProcessRateLimiter`).
- `backend/src/packages/document-sharing/share-link.controller.ts` (404 формы токена без базы).
- `shared/src/packages/documents/libs/helpers/get-document-attachment-ids/get-document-attachment-ids.helper.ts`.
- `backend/src/libs/helpers/content-disposition/`, `to-safe-log-entry/`.

## Тесты

Сначала падающие (`published.test.ts`, реальный `driftless_test`, временный
`ATTACHMENTS_DIR`, замороженные часы корзин): каждый путь «нет» — один и тот же 404 (выключатель,
форма без запроса к базе — шпион репозитория, неизвестный, снятая, Корзина, purge, аккаунт,
чужое вложение другой опубликованной страницы, вложение того же документа не из снимка,
текстовый файл, SVG); 61-й запрос с одного адреса — 429; 601 запрос на один токен с разных
адресов — все 200, одно предупреждение; 304 только у живой публикации; ответ не содержит
id документа, id и email владельца, его имени и текста комментария; граница модуля.

## Критерии приёмки

- [ ] Маршруты стоят без `sessionPlugin`; гость без `Authorization` получает 200 с ключами
      ровно `title`, `content`, `publishedAt`, `updatedAt` (схема `z.strictObject`, тест).
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications/published.test.ts` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065
  - evidence: review pass · PR #282 · - - · 7c812b31ecccc880db38b421d67ba397e1722451
- [ ] Все случаи пункта 5 — один 404 с одинаковым телом `{ message: "Page not found" }` и
      заголовками (табличный тест); токен не той формы не доходит до базы (шпион).
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications/published.test.ts` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065
  - evidence: review pass · PR #282 · - - · 7c812b31ecccc880db38b421d67ba397e1722451
- [ ] Отдаётся только картинка из снимка своей публикации; файл, SVG, вложение не из снимка и
      чужое — 404 (отрицательный тест на каждый путь).
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications/published.test.ts` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065
  - evidence: review pass · PR #282 · - - · 7c812b31ecccc880db38b421d67ba397e1722451
- [ ] Отказывает только корзина адреса: 61-я страница и 301-я картинка с одного адреса — 429 с
      `Retry-After`; корзины токена и процесса при исчерпании пишут одно предупреждение за окно и
      отвечают 200 — тест.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications/published.test.ts` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065
  - evidence: review pass · PR #282 · - - · 7c812b31ecccc880db38b421d67ba397e1722451
- [ ] Заголовки: JSON — `no-store`, `X-Robots-Tag: noindex, nofollow, noarchive`,
      `no-referrer`; картинка — `private, no-cache`, `ETag`, `nosniff`,
      `default-src 'none'; sandbox`, `inline`, `X-Robots-Tag`; 304 только после проверки
      публикации — тест.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications/published.test.ts` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065
  - evidence: review pass · PR #282 · - - · 7c812b31ecccc880db38b421d67ba397e1722451
- [ ] Ни тело, ни заголовки ответов не содержат id документа, id и email владельца, его имени,
      текста комментария; логи (шпион `console`) не содержат токена — тест.
- [ ] Тест границы модуля: публичный код не импортирует комментарии, историю, комнаты,
      сессии, аватары.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications/published.test.ts` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065
  - evidence: review pass · PR #282 · - - · 7c812b31ecccc880db38b421d67ba397e1722451
- [ ] `WEB_PUBLISHING_ENABLED=false` — оба маршрута 404 — тест.
  - evidence: test-run pass · `pnpm --filter @driftless/backend test src/packages/document-publications/published.test.ts` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065
  - evidence: review pass · PR #282 · - - · 7c812b31ecccc880db38b421d67ba397e1722451
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 0c06bd7b1dcc49e45a60044d28bb22dfb44e1065

## Проверка

- `docker compose up -d`; `pnpm --filter @driftless/backend test` — exit 0.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.

## Вне тикета

- Мост Next `/api/published/…` и страница (тикет 04); проверка отдельным процессом (06).

## Результат
Сделано в ветке `web-publishing/03`.

- `publishedDocumentController` и `PublishedDocumentService` (`backend/src/packages/document-publications/`), монтаж под `ApiPath.PUBLISHED` (`/published`) без `sessionPlugin`; контракты в shared (`PublishedApiPath`, `publishedDocumentValidationSchema`, пределы в `DocumentPublicationRule`). Миграции нет.
- Порядок: выключатель, форма токена и id вложения (404 без запроса к базе), корзина адреса (60 страниц / 300 картинок в минуту, 429 с `Retry-After`), корзины токена (600) и процесса (3000) — одно `console.warn` фиксированного текста за окно, запрос идёт дальше, затем поиск (`findLiveByToken` с `trashed_at is null`).
- Картинка только при четырёх условиях: id назван в снимке, вложение этого документа, `kind = image`, тип из списка; `If-None-Match` → 304 после всех проверок; пропавший файл — 404.
- Один 404 `{ message: "Page not found" }` с одинаковыми заголовками для всех отказов (табличный тест на 13 случаев); заголовки страницы и картинки по ТЗ, `X-Robots-Tag` и `Referrer-Policy` на каждом ответе.
- Тест границы модуля читает импорты контроллера и сервиса. `ServerApplication` требует запись для каждого `ApiPath`, поэтому в 11 существующих тестовых сборках добавлена строка `[ApiPath.PUBLISHED]`.
- CLAUDE.md: в абзац «Web publishing» добавлен абзац про гостевые маршруты.

Не проверено: работа на реальном процессе (только `serverApp.app.request` и собственные `Hono`); время ответа существующего и несуществующего токена не сравнивалось; корзина токена и предупреждения живут в одном процессе. Выключатель по-прежнему `false`. Браузерных проверок нет (backend-тикет).

Проверка (PR #282, VERIFIED, глубина low): замечаний к доработке нет.
- Обдумать (долг для тикета 06): вторая защита `trashed_at is null` в `findLiveByToken` (`document-publication.repository.ts`) не закреплена своим тестом — мутант, заменяющий её на `true`, оставляет `published.test.ts` зелёным: тест попадает в Корзину только через API, а она удаляет публикацию в той же транзакции. Нужен тест, который вставляет публикацию документа в Корзине напрямую.
- Отмечено (low): проверки `kind = image` и типа по байтам у маршрута картинки по отдельности не покрыты (единственный не-картинка в тестах — SVG, он не проходит обе); привязка `findAttachment` к `documentId` перекрыта проверкой снимка (защита в глубину).
- Не проверено по пункту 6: текст комментария в ответах не искался (снимок не несёт комментариев по построению; id и email владельца и шпион логов проверены) — пункт остаётся без строки evidence, проверка за тикетом 06.
