# 04 — Мост через Next: потоковая загрузка и скачивание с сессией (frontend)

Type: task
Status: claimed 2026-11-16T21:52Z
Branch: attachments/04
Blocked by: 02
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Браузер не ходит в бэкенд напрямую, а серверные действия режут тело на 2 MB.
Дать два route handler'а Next, которые стримят файл в обе стороны, превращая
куку `session` в `Authorization: Bearer`. Интерфейса вставки нет (тикет 05).

## Срез работ

1. Спайк здесь не делается: он выполнен в тикете 01, результат записан в ADR.
   Реализовать путь, который выбрал ADR. Если ADR велит исключить путь
   `/api/documents/…/attachments` из `matcher` прокси, исключить: защита
   остаётся в самом обработчике.
2. `POST /api/documents/<documentId>/attachments`: идентификатор документа из пути проверяется как UUID;
   токен берётся только из `frontend/src/libs/packages/session/` (новая функция
   рядом с `requestApiWithSessionOrUnauthorized`, принимающая поток и
   возвращающая ответ без разбора тела); `request.body` передаётся в бэкенд как
   `ReadableStream` с `duplex: "half"`, заголовки `Content-Length` и
   `X-Attachment-Name` копируются, остальные заголовки клиента не
   переправляются. 401 — ответ 401 без редиректа и без удаления куки.
3. `GET /api/documents/<documentId>/attachments/<attachmentId>`: оба id проверяются как UUID; стримит ответ бэкенда;
   переносит только `Content-Type`, `Content-Length`, `Content-Disposition`,
   `ETag`, `Cache-Control`, `X-Content-Type-Options`,
   `Content-Security-Policy`; `If-None-Match` уходит в бэкенд; 404/403 — как
   есть. Образ ответа не кэшируется общими кэшами (`private`).
4. Обрыв клиента отменяет запрос к бэкенду (`AbortSignal`); обрыв бэкенда
   закрывает ответ клиенту; нехватка места и таймауты — 502/504 с понятным
   JSON, без утечки адреса бэкенда.
5. Клиентская функция `uploadAttachment({ documentId, file, onProgress, signal })`
   на `XMLHttpRequest` (у `fetch` нет хода отправки): отдаёт ход загрузки,
   отмену и типизированный результат (`created` или причина отказа по кодам
   тикета 02); ответ проверяется схемой из `shared`.
6. Серверные действия для малых вызовов (`attachmentsListAction`,
   `attachmentDeleteAction`, `attachmentCopyAction`) через
   `requestApiWithSession` и общий помощник, как `requestDocumentVersions`.
7. `CLAUDE.md`: путь загрузки и скачивания, почему не серверное действие и не
   подписанный URL.

## Где в коде

- новый `frontend/src/app/api/documents/[documentId]/attachments/route.ts` и
  `frontend/src/app/api/documents/[documentId]/attachments/[attachmentId]/route.ts` (по образцу
  `frontend/src/app/api/notifications/unread-count/route.ts`).
- `frontend/src/libs/packages/session/session.package.ts` и `session.ts` —
  единственное место, которое читает куку.
- `frontend/src/proxy.ts` — `matcher`, если спайк потребует.
- `frontend/next.config.ts` — только если спайк покажет нужду; лимит
  серверных действий (`bodySizeLimit: "2mb"`) не поднимать.
- новый `frontend/src/packages/attachments/` (api, actions, `upload-attachment`).
- `CLAUDE.md`.

## Тесты

- Route handler с поддельным бэкенд-сервером: поток 25 MiB доходит целиком, память
  не растёт на размер файла; 401 без редиректа; чужие заголовки не уходят;
  перехваченный `Cookie` не уходит в бэкенд.
- Скачивание: заголовки переносятся, `ETag`/304, 404.
- Обрыв клиента отменяет запрос к бэкенду.
- `uploadAttachment`: ход, отмена, причины отказа, неверный ответ.

## Критерии приёмки

- [ ] Файл 25 MiB загружается и скачивается через Next потоком, как записано в ADR (спайк тикета 01).
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/packages/attachments` exit 0 (25 MiB sha256 round trip, node http backend) · mac - · 904f29adebaf7b95b19c3c1ec7a85bcb438b19e0
- [ ] Токен сессии не виден браузеру и не уходит никуда, кроме бэкенда.
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/packages/attachments` exit 0 (browser Cookie and Authorization not forwarded) · mac - · 904f29adebaf7b95b19c3c1ec7a85bcb438b19e0
- [ ] Лимит серверных действий не изменён.
  - evidence: commit pass · feat(attachments): Next streaming bridge for upload and download (attachments/04) · - - · 904f29adebaf7b95b19c3c1ec7a85bcb438b19e0
- [ ] Запрос без сессии даёт 401 без редиректа.
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/packages/attachments` exit 0 (401 JSON, no redirect, cookie kept) · mac - · 904f29adebaf7b95b19c3c1ec7a85bcb438b19e0
- [ ] Заголовки безопасности бэкенда доходят до браузера без изменений.
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/packages/attachments` exit 0 (security headers and 304) · mac - · 904f29adebaf7b95b19c3c1ec7a85bcb438b19e0
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные; `CLAUDE.md` обновлён.
  - evidence: gate pass · `gate fast` exit 0 · mac - · 904f29adebaf7b95b19c3c1ec7a85bcb438b19e0

## Результат

Реализовано по ADR: путь `/api/documents/<id>/attachments[/<id>]` исключён из `matcher`
прокси (тест в `proxy.test.ts`), два route handler'а в `frontend/src/app/api/documents/`,
логика в `frontend/src/packages/attachments/api/attachments-bridge.ts`, токен только через
`requestApiStreamWithSession` пакета `session`. `uploadAttachment` на XHR, три серверных
действия, CLAUDE.md обновлён.

Решено без владельца: `credentials: "omit"` в потоковом `fetch` (иначе на 401 undici
пытается повторить потоковое тело и падает сетевой ошибкой, скрывая 401); 5xx бэкенда
превращаются в 502 без деталей, 499 при обрыве клиента; таймауты 10 мин на загрузку и
30 с на заголовки скачивания. Next не отдаёт `Content-Length` потокового ответа браузеру
(идёт `Transfer-Encoding: chunked`), остальные заголовки доходят без изменений.
