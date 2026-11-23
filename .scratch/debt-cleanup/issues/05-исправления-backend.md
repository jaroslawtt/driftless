# 05 — Backend: частота комментариев, очистка Корзины, уведомления при восстановлении, встраивание картинок, удаление аккаунта

Type: task
Status: done 2026-11-23T11:28Z
PR: #299
Blocked by: 01, 02
Source: ../spec.md (решение 5; «Зачем» — Backend); docs/product/critic/debt-cleanup-2026-11-23.md (решение владельца о взаимоблокировке удаления аккаунта)

## Суть

Пять исправлений backend без новых маршрутов и миграций:

- запись комментария тратит токен частоты (30 записей в минуту на пользователя) до проверки
  доступа, так что ответы 404 и повторы того же запроса съедают лимит;
- почасовая очистка Корзины удаляет документы, но не говорит реестру комнат забыть сохранённое
  состояние закрытой комнаты и таймер истории этих документов (удаление владельцем говорит);
- уведомление `COMMENTS` (сообщение 5 комнаты: «ветка комментариев изменилась») теряется, пока
  восстановление версии держит комнату, даже если восстановление документ не заменило;
- картинка опубликованной страницы защищена от встраивания в чужой `iframe` только
  `X-Frame-Options`, без `frame-ancestors` в CSP, хотя ADR-0029 (решение 12) его обещал;
- удаление аккаунта может ответить 500: его транзакция и запись уведомления этому пользователю
  блокируют друг друга (та же пара, что в логе тестов, тикет 01), а повтора на SQLSTATE `40P01`
  (код взаимоблокировки) в backend нет.

Тикет идёт после 01 (его тесты ложатся в файлы, чью очистку меняет 01) и после 02 (тесты реестра
комнат в `collaboration-room-registry.test.ts`, который меняет 02).

## Срез работ

1. **Комментарии.** Перед транзакцией — только `peek` корзины частоты: пустая — 429 сразу, без
   базы. Сам токен тратится внутри записи после проверки доступа и после поиска повтора по
   `requestId`; 404 и повтор (200 с тем же результатом) токен не тратят. Пять мест:
   создание ветки, ответ, правка, удаление, resolve/reopen. Порядок отказов дописывается в
   `CLAUDE.md` (раздел «Comments storage and API»).
2. **Очистка Корзины.** `deleteTrashedBefore` возвращает id удалённых строк (сейчас число).
   `DocumentTrashPurger` после каждой пачки зовёт `onDocumentsPurged(ids)` слушателя
   жизненного цикла; слушателя ему ставит barrel `collaboration` рядом с
   `documentService.setLifecycleListener(collaborationRooms)`. Падение слушателя пишется в лог
   через `toSafeLogEntry` и пачку не отменяет.
3. **Уведомления во время удержания.** `onCommentThreadChanged` при `entry.isFrozen` запоминает
   последнее уведомление на ветку; `release` (документ не заменён, комната продолжает работу)
   рассылает запомненное в порядке прихода; закрытие или замена комнаты (`detach`, ветка с
   `close`) его выбрасывает — клиенты перечитают список при синхронизации после переподключения.
4. **CSP гостевой картинки.** `published-document.controller.ts` отдаёт
   `Content-Security-Policy: default-src 'none'; sandbox; frame-ancestors 'none'`; мост Next
   передаёт заголовок как есть, `frontend/next.config.ts` не меняется. Маршрут вложений участника
   не меняется. В ADR-0029 — датированное «Уточнение» к решению 12: запрет встраивания для
   `/api/published/*` даёт CSP backend. `CLAUDE.md` («Web publishing, the guest routes», «the guest
   page») — новое значение.
5. **Удаление аккаунта.** Общий помощник `withDeadlockRetry(work, { attempts: 3 })` в
   `backend/src/libs/helpers/`: повторяет `work` только при SQLSTATE `40P01`, остальные ошибки
   бросает сразу. Транзакция `AccountService.deleteAccount` идёт через него. Повтор безопасен:
   пароль и email проверены до транзакции, внутри только замки и удаления, а повтор после чужого
   успешного удаления находит пустую строку и уходит в существующую ветку «удалил кто-то другой».
   Порядок замков отвергнут (спека, решение 5): запись уведомления ссылается на пользователя тремя
   внешними ключами (получатель, автор, владелец документа), порядок их проверок задаёт Postgres.

## Где в коде

- `backend/src/packages/document-comments/document-comment.service.ts:210`, `:326`, `:408`,
  `:461`, `:532` (`takeWriteToken` до `withAccess`), `:731–741` (сам метод);
  `backend/src/libs/packages/token-bucket/token-bucket.package.ts:31` (`peek`).
- `backend/src/packages/documents/libs/packages/trash-purger/trash-purger.package.ts:89–112`
  (`purgeExpired`); `backend/src/packages/documents/document.repository.ts:1133`
  (`deleteTrashedBefore`); `backend/src/packages/documents/documents.ts:31`
  (`documentTrashPurger`); `backend/src/packages/documents/document.service.ts:386` (вызов
  слушателя при удалении владельцем); `backend/src/packages/collaboration/collaboration.ts:58`.
- `backend/src/packages/collaboration/libs/packages/room-registry/room-registry.package.ts:344–362`
  (`onCommentThreadChanged`, условие `isFrozen` на `:351`), `:423–434` (`onDocumentsPurged`),
  `:901` (удержание начинается), `:954–969` (закрытие при другом поколении), `:971–976`
  (`detach`), `:978–990` (`release`).
- `backend/src/packages/document-publications/published-document.controller.ts:34`;
  `frontend/next.config.ts:23–34`; `docs/adr/0029-web-publishing.md:94`.
- `backend/src/packages/account/account.service.ts:454–479` (транзакция удаления);
  `backend/src/packages/account/account.repository.ts:59–70` (`lockOwnedForDeletion`);
  `backend/src/packages/notifications/notification.service.ts:167–178` (`recordMany`).

## Тесты

Сначала падающие:

- `document-comments.test.ts`: 31 запрос записи к документу без доступа (404) — следующая
  запись к своему документу проходит; 31 повтор одного `requestId` — то же; 31-я настоящая
  запись — 429.
- Тест очистки Корзины (`documents.test.ts` или тест пакета, под advisory lock 5005002, как
  остальные тесты очистки): шпион слушателя получает id ровно удалённых документов; падение
  слушателя не мешает следующей пачке.
- `collaboration-room-registry.test.ts`: уведомление во время удержания не уходит сразу, уходит
  после `release`, и не уходит, если комната закрыта со сменой поколения.
- `published.test.ts`: CSP картинки — `default-src 'none'; sandbox; frame-ancestors 'none'`;
  `published-attachment-bridge.test.ts`: мост передаёт его без изменений.
- `account-deletion.test.ts`: взаимоблокировка воспроизводится детерминированно. Отдельное
  соединение вставляет уведомление пользователю про его документ и держит транзакцию; удаление
  встаёт в ожидание; держатель просит `FOR KEY SHARE` на второй документ пользователя, который
  удаление уже заперло. У держателя `SET deadlock_timeout = '10s'`, поэтому Postgres отменяет
  удаление. Без исправления ответ 500; с ним — 204 после того, как держатель закончит. Плюс тест
  помощника: другая ошибка не повторяется, после трёх `40P01` ошибка уходит наружу.

## Критерии приёмки

- [ ] Ответы 404 и повторы записи комментария не тратят лимит, 31-я настоящая запись — 429
      (`pnpm --filter @driftless/backend test src/packages/document-comments` exit 0).
  - evidence: review pass · PR #299 · - - · 88ce4602f539e3c70cc1ca8ca04233141b04b3f5
- [ ] Почасовая очистка зовёт `onDocumentsPurged` с id удалённых документов (тест очистки
      зелёный).
  - evidence: review pass · PR #299 · - - · 88ce4602f539e3c70cc1ca8ca04233141b04b3f5
- [ ] Уведомление `COMMENTS`, пришедшее во время удержания, рассылается после `release` и
      выбрасывается при закрытии (тест реестра зелёный).
  - evidence: review pass · PR #299 · - - · 88ce4602f539e3c70cc1ca8ca04233141b04b3f5
- [ ] Гостевая картинка отдаёт `frame-ancestors 'none'` в CSP, мост его не меняет, ADR-0029
      получил «Уточнение» (`grep -n "frame-ancestors" docs/adr/0029-web-publishing.md`, тесты
      `published.test.ts` и `published-attachment-bridge.test.ts` зелёные).
  - evidence: review pass · PR #299 · - - · 88ce4602f539e3c70cc1ca8ca04233141b04b3f5
- [ ] Тест взаимоблокировки удаления аккаунта красный без `withDeadlockRetry` и зелёный с ним
      (проверка мутацией, вывод в «Результат»).
  - evidence: review pass · PR #299 · - - · 88ce4602f539e3c70cc1ca8ca04233141b04b3f5
- [ ] `CLAUDE.md` описывает порядок отказов записи комментариев, новый CSP и повтор удаления
      аккаунта.
  - evidence: review pass · PR #299 · - - · 88ce4602f539e3c70cc1ca8ca04233141b04b3f5

## Проверка

- `pnpm lint`, `pnpm typecheck`, `pnpm test` — exit 0.
- `pnpm e2e:web-publishing` — exit 0 (картинка с новым CSP по-прежнему видна на `/p/<token>`).

## Вне тикета

- `frame-ancestors` у вложений участника и аватаров.
- Повтор на `40P01` в других транзакциях: только там, где лог покажет взаимоблокировку.
- `generation` в `GET /documents/:id` (спека, «Вне эпика»).

## Результат

Сделано (ветка `debt-cleanup/05`):

1. Комментарии: `peekWriteToken` в начале пяти записей, `takeWriteToken` внутри транзакции после проверки доступа и поиска повтора `requestId`. 404, повтор и resolve/reopen «в уже достигнутое состояние» токен не тратят; 31-я настоящая запись — 429. Существующие тесты лимита на 30 записей переписаны на чередование resolve/reopen (повтор resolve теперь бесплатен).
2. Очистка Корзины: `deleteTrashedBefore` возвращает `string[]`, `DocumentTrashPurger.setLifecycleListener`, barrel `collaboration` ставит реестр; падение слушателя пишется в лог и пачку не отменяет (тест: 150 документов, две пачки 100 и 50, слушатель падает, обе доходят).
3. Реестр комнат: `heldNotices` (последнее уведомление на ветку, в порядке прихода), рассылка в `release`, сброс в `detach` и при закрытии после неудачного коммита.
4. CSP гостевой картинки: `default-src 'none'; sandbox; frame-ancestors 'none'`, тесты `published.test.ts`, `web-publishing-process.test.ts`, мост; ADR-0029, решение 12 — «Уточнение 2026-11-23»; `next.config.ts` не менялся (его комментарий про CSP остаётся верным по смыслу).
5. `withDeadlockRetry` (`backend/src/libs/helpers/`), тест помощника (4 случая) и детерминированный тест взаимоблокировки в `account-deletion.test.ts`.

Проверка мутацией (в помощнике условие повтора заменено на `if (true)`, т.е. без повтора):

```
code: "40P01",
...
expect((await deletion)?.status).toBe(204);
Expected: 204
Received: 500
(fail) POST /account/delete > a deadlock with a notification write to the user is retried: 204 after the writer finishes [1466.03ms]
 13 pass
 1 fail
```

С исправлением: 14 pass, 0 fail.

Команды: `pnpm lint` exit 0, `pnpm typecheck` exit 0, `pnpm test` exit 0 (vitest 3784 passed; bun 1119 pass, 0 fail).

Не выполнено: `pnpm e2e:web-publishing` отложен — порт 3100 занят чужим процессом (`lsof`: node, PID 97376). Картинка `/p/<token>` с новым CSP проверена только тестами; CSP без `frame-ancestors` в `sandbox`-политике браузер для `<img>` не блокирует, но в браузере это не смотрели.
