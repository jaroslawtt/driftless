# 01 — ADR-0029 и прототип публичной страницы: что открыто, лимиты, Корзина, рендер на 955 KB

Type: task
Status: open
Blocked by: —
Source: ../spec.md (решения 1–16; «Риски», «Тикеты и порядок»); docs/product/critic/web-publishing-2026-11-22.md (замечания 1 и 2, «что не может знать»); ADR-0029

## Суть

Эпик открывает первую точку, где backend отвечает человеку без аккаунта. Прежде чем писать код,
записать в ADR-0029 все шестнадцать решений спеки с причинами и отвергнутыми путями и
прототипом ответить на открытый вопрос решения 14: можно ли нарисовать снимок серверным
компонентом тем же `StaticDocumentContent` и тем же списком расширений, или гость получит
клиентскую страницу с Tiptap, как печать. Код продукта тикет не меняет: прототип живёт во
временной ветке и в PR не входит; в PR — ADR, уточнения ADR-0008, ADR-0011, ADR-0022 и цифры
замера.

## Срез работ

1. Зарезервировать номер ADR 0029 и номер миграции 0024 до записи (правило проекта для
   номеров).
2. Прототип `/p/<token>` во временной ветке: серверный компонент рисует JSON документа 955 KB
   (генератор `bench:document-history`, 7300 абзацев) через `StaticDocumentContent` и
   `getDocumentExtensions`. Проверить, собирается ли он сервером: `get-document-extensions.ts`
   тянет `DocumentCodeBlock` с `ReactNodeViewRenderer` из `"use client"`-модуля
   `@tiptap/react` (замечание критика «что не может знать»). Если нет — то же клиентским
   компонентом, как печать. Для выбранного пути записать: JS первой загрузки страницы
   (`pnpm --filter @driftless/frontend build`, `diagnostics/route-bundle-stats.json`), время до
   HTML и до последней отрисовки на 3 KB и 955 KB (медиана и p95 из 10 загрузок в headless
   Chromium), размер HTML.
3. Замер чтения снимка: `SELECT` публикации по токену и сериализация ответа на 3 KB и 955 KB
   (медиана, p95), чтобы обосновать числа решения 8: 60 страниц в минуту и 300 картинок в минуту
   на адрес клиента (отказ 429), 600 в минуту на токен и 3000 в минуту на процесс (только
   предупреждение), 30 в минуту на владельца (`PUT`, `DELETE`).
4. ADR-0029 (`docs/adr/0029-web-publishing.md`, по-русски, как ADR-0017–0028): сущность
   `document_publications` и токен (43 символа, хранится как есть; отвергнутая альтернатива —
   хеш и показ один раз), снимок через `findLive` и `isCurrent`, картинки — да, файлы — только
   имя, что никогда не видно (комментарии, история, присутствие, имена, email, id), `noindex`
   всегда и почему `/p/` не закрыт в `robots.txt`, `no-store` и `private, no-cache` с `ETag`,
   лимиты с числами и порядок отказов (404 формы без базы, 429 адреса, 404 публикации),
   корзины токена и процесса только предупреждают — со ссылкой на ADR-0024
   (`docs/adr/0024-account.md:228–231`), подделка адреса как принятый предел, Корзина снимает
   насовсем, архив — нет, ответ `POST /documents/trash` 200 `{ unpublishedIds }`, единый 404,
   страница без сессии, заголовки (`no-referrer`, `X-Frame-Options: DENY`,
   `frame-ancestors 'none'`), сервис-воркер, рендер (итог прототипа), `attachmentSource`,
   выключатель `WEB_PUBLISHING_ENABLED`, список «Published pages», вопрос владельцу о жалобах.
5. Точные тексты тостов Корзины (решение 9), записать в ADR дословно:
   - один документ, публикация снята: «Moved to Trash and unpublished»;
   - набор, снята хотя бы одна: «N documents moved to Trash, M unpublished» (например,
     «3 documents moved to Trash, 1 unpublished»; N ≥ 2, 1 ≤ M ≤ N);
   - ни одной снятой: тексты как сейчас («Moved to Trash», «N documents moved to Trash»);
   - Undo остаётся и возвращает документ, но не публикацию.
6. Статус ответа страницы 429 («Too many requests. Try again in a minute.»): может ли
   серверный компонент Next 16 ответить 429, или страница отвечает 200 с `no-store` и
   `noindex`; записать в ADR, что выбрано.
7. В ADR-0008, ADR-0011 и ADR-0022 — раздел «Уточнение 2026-11-xx» со ссылкой на ADR-0029:
   публикация не создаёт участников (0008), Корзина снимает публикацию насовсем и ответ
   `trash` (0011), публичный маршрут картинок и снимки в чистильщике (0022).

## Где в коде

- `frontend/src/_pages/document-editor/libs/extensions/get-document-extensions.ts:86`, `:95`,
  `:140–141` (опция `documentId`, картинка и файл).
- `frontend/src/_pages/document-editor/libs/components/static-document-content/static-document-content.tsx`.
- `frontend/src/_pages/document-print/libs/components/print-document/print-document.tsx`
  (клиентский образец).
- `frontend/src/_pages/document-editor/libs/helpers/get-attachment-url.helper.ts`,
  `document-image.extension.ts:66`, `document-file.extension.ts:92`.
- `backend/src/packages/documents/document.service.ts:269` (`findLive`), `:324` (`trash`).
- `backend/src/packages/documents/document.controller.ts:186–211` (204 маршрутов жизненного
  цикла).
- `backend/src/libs/packages/rate-limiter/rate-limiter.package.ts:15`, `:85`
  (`RateLimiter`, `ProcessRateLimiter`).
- `backend/src/packages/auth/libs/helpers/get-client-address.helper.ts:16`.
- Генератор 955 KB — `backend/src/scripts/benchmark-document-history.ts`
  (`bench:document-history`).

## Тесты

Тестов продукта нет: тикет пишет ADR. Прототип проверяется сборкой и замером в headless
Chromium; цифры — в ADR и в «Результате».

## Критерии приёмки

- [ ] `docs/adr/0029-web-publishing.md` записан, ссылается на спеку и отзыв критика и
      покрывает решения 1–16 (у каждого причина и отвергнутая альтернатива); проверка —
      ревью PR по списку решений спеки.
- [ ] В ADR — итог прототипа: путь рендера (серверный или клиентский) с причиной, JS первой
      загрузки `/p/<token>` в байтах из `route-bundle-stats.json`, время до HTML и до
      отрисовки (медиана и p95) на 3 KB и 955 KB, размер HTML; те же цифры в «Результате».
- [ ] В ADR — замер чтения снимка (медиана, p95 на 3 KB и 955 KB) и числа лимитов:
      отказывает только корзина адреса клиента (429 с `Retry-After`); корзины токена и процесса
      пишут одно предупреждение за окно и не отказывают; порядок отказов 404 формы токена без
      запроса к базе → 429 адреса → единый 404 `{ message: "Page not found" }`.
- [ ] В ADR дословно: «Moved to Trash and unpublished», «N documents moved to Trash, M
      unpublished», тексты без снятой публикации неизменны, Undo публикацию не возвращает;
      `POST /documents/trash` отвечает 200 `{ unpublishedIds }`, archive, unarchive, restore,
      purge — 204.
- [ ] В ADR: ни id документа и владельца, ни email, ни имени, ни текста комментария в
      публичных ответах, HTML и логах; токен не пишется в логи; `X-Robots-Tag: noindex,
    nofollow, noarchive` и `metadata.robots`; `Cache-Control: no-store` страницы и JSON;
      `WEB_PUBLISHING_ENABLED` по умолчанию `false` до тикета 05.
- [ ] ADR-0008, ADR-0011 и ADR-0022 содержат «Уточнение» со ссылкой на ADR-0029
      (`grep -l "0029" docs/adr/0008-*.md docs/adr/0011-*.md docs/adr/0022-*.md` — три файла).
- [ ] Номера ADR 0029 и миграции 0024 зарезервированы до записи (строка в «Результате»).
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.

## Проверка

- `pnpm --filter @driftless/frontend build` во временной ветке прототипа — exit 0, цифры JS.
- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
- `node scripts/check-handoff.mjs` (если менялся `HANDOFF.md`) — exit 0.

## Вне тикета

- Код таблицы, маршрутов, страницы и диалога (тикеты 02–05).
- Ответ владельцу о жалобах на контент и правке `/terms` (вопрос спеки, работу не блокирует).

## Результат
