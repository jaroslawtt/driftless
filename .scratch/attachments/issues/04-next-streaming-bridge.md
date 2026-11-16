# 04 — Мост через Next: потоковая загрузка и скачивание с сессией (frontend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: attachments/04
Blocked by: 02
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Браузер не ходит в бэкенд напрямую, а серверные действия режут тело на 2 MB.
Дать два route handler'а Next, которые стримят файл в обе стороны, превращая
куку `session` в `Authorization: Bearer`. Интерфейса вставки нет (тикет 05).

## Срез работ

1. Спайк первым делом, результат — в описание PR и в ADR (тикет 01): проходит
   ли тело 25 MiB через `frontend/src/proxy.ts` и route handler потоком, без
   буферизации в память и без отказа по размеру (в Next 16 у `proxy` есть
   собственный предел клонируемого тела; проверить в
   `node_modules/next/dist/docs/` и руками). Если путь `/api/attachments`
   нужно исключить из `matcher` прокси, исключить: защита остаётся в самом
   обработчике. Если потоковая передача невозможна, остановиться и вернуть
   решение владельцу (решение 1 спеки).
2. `POST /api/attachments?documentId=<uuid>`: идентификатор проверяется как UUID;
   токен берётся только из `frontend/src/libs/packages/session/` (новая функция
   рядом с `requestApiWithSessionOrUnauthorized`, принимающая поток и
   возвращающая ответ без разбора тела); `request.body` передаётся в бэкенд как
   `ReadableStream` с `duplex: "half"`, заголовки `Content-Length` и
   `X-Attachment-Name` копируются, остальные заголовки клиента не
   переправляются. 401 — ответ 401 без редиректа и без удаления куки.
3. `GET /api/attachments/<id>?documentId=<uuid>`: стримит ответ бэкенда;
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

- новый `frontend/src/app/api/attachments/route.ts` и
  `frontend/src/app/api/attachments/[id]/route.ts` (по образцу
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

- [ ] Файл 25 MiB загружается и скачивается через Next потоком; результат
      спайка записан.
- [ ] Токен сессии не виден браузеру и не уходит никуда, кроме бэкенда.
- [ ] Лимит серверных действий не изменён.
- [ ] Запрос без сессии даёт 401 без редиректа.
- [ ] Заголовки безопасности бэкенда доходят до браузера без изменений.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные; `CLAUDE.md` обновлён.
