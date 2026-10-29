# 04 — Sign out стирает локальные копии пользователя, с предупреждением (frontend)

Type: task
Status: claimed 2026-10-29T18:11Z
Blocked by: 01 — нужен пакет `local-copies` (индекс по `userId`, store `meta`)
Source: [ADR-0014](../../../docs/adr/0014-offline-local-copies.md), решение 7;
решение владельца 2026-10-27

## Суть

Перед отправкой формы Sign out клиент проверяет локальные копии вошедшего пользователя.
Есть — `AlertDialog` предупреждает, что неотправленные правки удалятся из этого браузера;
«Sign out anyway» стирает все записи этого `userId`, сообщает остальным вкладкам через
`BroadcastChannel` и отправляет форму. Нет копий — форма уходит как сегодня. Страница
ошибки, у которой нет данных о пользователе, берёт его из store `meta`, куда каждая
страница с `AppSidebar` пишет последнего вошедшего. Истечение сессии копий не трогает.

## Где в коде

Пути — от `frontend/src/`.

- `libs/components/user-menu/user-menu.tsx:16-58` — проп `userId`; `onSubmit` формы
  (`:49`) с `preventDefault`, проверка копий, `AlertDialog` (shadcn), затем
  `requestSubmit()` формы. Пункт меню не закрывает меню (`:52-54`) — диалог открывается
  поверх него; фокус после «Cancel» — на пункт «Sign out».
- `libs/components/app-sidebar/app-sidebar.tsx:12`, `:65` — передать `userId` и `email`;
  клиентский эффект пишет `meta.lastUser = { userId, email }`.
- Вызовы `AppSidebar`: `_pages/document-editor/document-editor.tsx:122-126`, `:221-225`
  (`userId` уже есть), `_pages/documents/libs/components/documents-sidebar/documents-sidebar.tsx:52-55`
  (взять из `getCurrentUser()` в `documents.tsx:111`).
- `_pages/app-error/app-error.tsx:21-39` — форма Sign out через тот же клиентский
  обработчик с пользователем из `meta`; диалог называет email: «Unsaved changes of
  <email> in N documents will be deleted from this browser.» Без JavaScript — как
  сегодня, копии остаются (комментарий).
- `libs/packages/local-copies/` — `deleteLocalCopiesOfUser(userId)`,
  `countLocalCopiesOfUser(userId)` (число документов), `readLastUser` / `writeLastUser`,
  канал `driftless-local-copies` с сообщением `{ type: "signed-out", userId }`.
- `_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`
  — по сообщению канала с её `userId` страница перестаёт писать копию и удаляет свою.
- `CLAUDE.md`: абзац о сессии и Sign out — копии стираются только при Sign out, `meta`.

## Решено при согласовании (2026-10-27)

- **Только при Sign out**, не при истечении сессии и не по возрасту (решение владельца).
- **Только копии этого пользователя.** Довод: копии другого, чья сессия истекла в том же
  браузере, — его.
- **Страница ошибки стирает по `meta`** (ADR-0014, решение 7, по ревью). Довод: на неё
  попадают, когда backend недоступен, — ровно тогда копии и есть. Email в диалоге
  показывает, чьи копии удаляются, если `meta` назвала не того пользователя.
- **Сначала стереть, потом отправить форму.** Довод: после redirect server action клиент
  ничего не выполнит. Если отправка не удалась (нет сети), пользователь остаётся вошедшим
  без копий — он подтвердил их удаление.

## Вопросы, которые надо решить

- Точный текст диалога меню. Предлагаю: заголовок «Sign out and delete unsaved changes?»,
  текст «Changes in N documents haven't reached the server yet. Signing out deletes them
  from this browser.», кнопки «Sign out anyway» / «Cancel».

## Тесты (сначала падают)

vitest, `fake-indexeddb`.

- `user-menu` test:
  - без копий — форма отправляется сразу, диалога нет;
  - с копиями — диалог; «Cancel» — копии на месте, форма не отправлена, фокус на «Sign
    out»; «Sign out anyway» — копии этого `userId` удалены, другого `userId` — на месте,
    сообщение в канал, форма отправлена;
  - IndexedDB недоступен — форма отправляется сразу.
- `app-sidebar.test.tsx`: после монтирования `meta.lastUser` — этот пользователь.
- `app-error` test: `meta` с копиями — диалог с email, «Sign out anyway» стирает копии
  этого `userId`; пустой `meta` — форма уходит сразу.
- `document-save-provider.test.tsx`: сообщение `signed-out` со своим `userId` — запись
  страницы удалена, следующая правка ничего не пишет; с чужим `userId` — ничего.

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце. Набрать без сети в документе, во
второй вкладке — экран Documents → Sign out: диалог; «Cancel» — копия в IndexedDB; «Sign
out anyway» — копий нет, обе вкладки на `/sign-in` (вторая — после своего `4401`), запись
не появилась снова. Остановить backend на экране Documents с копией → страница ошибки →
Sign out: диалог с email, копий нет. Вход другой учётной записью: копий первой не видно.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- После Sign out (меню или страница ошибки, с JavaScript) в IndexedDB нет записей этого
  пользователя.
- `CLAUDE.md` описывает стирание при Sign out.

## Результат

- PR #84. `SignOutForm` (`frontend/src/libs/components/sign-out-form/`) — форма Sign out меню
  пользователя и страницы ошибки. `onSubmit` отменяет отправку и считает документы
  пользователя с копиями (`countLocalCopiesOfUser`, индекс `userId`). Есть — `AlertDialog`
  с текстом из «Вопросов» (принят как предложен); у страницы ошибки — «Unsaved changes of
  <email> in N documents will be deleted from this browser.». «Sign out anyway» —
  `deleteLocalCopiesOfUser`: `{ type: "signed-out", userId }` своим writer'ам и по
  `BroadcastChannel`, затем одна транзакция удаляет все головы и обновления пользователя
  (диапазон ключей `[userId]`…`[userId, []]`) и `meta.lastUser`, если он называет этого
  пользователя; потом `requestSubmit()` формы (меню закрылось — действие в transition).
- Writer по `signed-out` своего пользователя останавливается навсегда, удаляет свою запись
  и удержанные и один раз говорит странице (`onSignedOut` у `createLocalCopyWriter`).
  Страницы, которые только держат записи (viewer, корзина), теперь тоже слушают канал:
  после Sign out их «Save as a copy» пропадает.
- Ревью PR #84: страница, чей writer услышал `signed-out`, переходит в окончательный статус
  `signed-out` — «You signed out in another tab.» и только Reload, редактор только для
  чтения, как при `session-changed`. Соединение завершается с этим статусом (`fail`), новое
  не открывается, черновик ничего не создаёт, ничего не пишется, закрытие вкладки не
  спрашивает «Leave site?» (пользователь сам согласился стереть правки). Writer не
  возобновляется: Reload создаёт новый provider. Так ведут себя страница документа,
  черновик, страница viewer'а и баннер корзины («This document is in Trash. You signed out
  in another tab.» + Reload). Раньше такая страница навсегда оставалась в «Offline».
- `meta.lastUser` (`{ userId, email }`) пишут вход и регистрация: формы после успешного
  действия, поверх прежнего пользователя (`writeLastUser`, без ожидания). Клиентский DTO
  обоих действий теперь `{ message, userId, email }` (id не секрет; токен по-прежнему
  остаётся на сервере Next). `UserMenu` (на каждой странице с `AppSidebar`, у которого
  теперь проп `userId`) при монтировании только заполняет пустую запись или обновляет запись
  того же `userId` (`refreshLastUser`, чтение и запись в одной транзакции): страница,
  нарисованная для прежнего пользователя (Back, вкладка, открытая до входа другого), не
  затирает того, кто вошёл последним (ревью PR #84). Страница ошибки читает `meta`. Пустой
  `meta` — форма уходит сразу.
- Ревью безопасности PR #84. Sign out стирает копии пользователя **сессии**, а не страницы:
  вкладка может показывать страницу X, когда в другой вкладке уже вошёл Y, и Sign out
  завершает сессию Y. Перед подсчётом форма спрашивает `userSessionAction` (server action в
  `packages/users`: `GET /auth/me` с cookie через `requestApiWithSessionOrUnauthorized`;
  ответ `{ userId, email }` или `unavailable`, никогда токен, никаких перенаправлений, 401 —
  `unavailable`). Ответ есть — счёт и удаление у этого пользователя, диалог называет его
  email, если это не пользователь страницы. `unavailable` или нет ответа за 1.5 s — запасной
  путь: пользователь страницы, на странице ошибки `meta.lastUser` (читается одновременно с
  проверкой). Всегда один пользователь, никогда оба. Действие передаётся страницами через
  `AppSidebar` и `UserMenu` (`sessionUserAction`), как и `signOutAction`: общие компоненты не
  импортируют пакет users.
- Ревью безопасности PR #84. `meta.lastUser` удаляется и отдельной операцией
  (`deleteLastUser`) одновременно с удалением записей: удаление записей упало — email всё
  равно не остаётся. При счёте 0 toast показывается, только если не удалось ни то, ни другое.
  Вход и регистрация ждут `writeLastUser` перед переходом, не дольше 1.5 s
  (`LAST_USER_WRITE_TIMEOUT`).
- Худшая задержка Sign out теперь 4.5 s после нажатия, не считая времени в диалоге: три шага
  по 1.5 s (проверка сессии вместе с чтением `meta`, подсчёт, два удаления параллельно).
  До ревью было 3 s в меню и 4.5 s на странице ошибки.
- Сбои: нет IndexedDB — форма уходит сразу и молча. Подсчёт или чтение `meta` упали или не
  ответили за 1.5 s (`settleWithin`, перенесён в `frontend/src/libs/helpers/`) — форма уходит,
  ничего не стёрто и не разослано (пользователь не был предупреждён), toast «Couldn't check
  this browser for unsent changes» / «Any that are here were not deleted.». Удаление упало или
  не ответило — форма уходит, toast «Unsent changes couldn't be deleted from this browser» /
  «Sign in and sign out again to delete them.». Toast на 10 s из корневого layout, поэтому
  виден на `/sign-in`. Довод: выход важнее копий, но пользователь общего компьютера должен
  знать, что они остались.
- Без копий (счёт 0) диалога нет, но `signed-out` всё равно рассылается и удаление идёт (до
  1.5 s): запись другой вкладки, ждущая своей секунды, иначе появилась бы после Sign out.
- Без JavaScript ничего не стирается (комментарий в `app-error.tsx`, как в ADR).
- Проверки: `pnpm typecheck && pnpm lint && pnpm test` — 0 (vitest 1770, bun 390); gate
  `[gate] green (fast)`. Изменённые тестовые файлы — по 10 прогонов подряд, 10/10 каждый.
- Chromium на 127.0.0.1:3100, свой backend и база (удалены): диалог в меню с числом;
  Cancel — меню открыто, фокус на «Sign out», копия на месте; «Sign out anyway» — `/sign-in`,
  записей Alice нет, запись другого пользователя на месте, `meta` очищен; вторая вкладка
  с правкой без соединения после Sign out больше ничего не пишет. Страница ошибки при
  убитом backend: диалог с email, записи стёрты, `/sign-in`. Вход Bob — копий Alice нет.
- Известная проблема на main, вне этого тикета: ticket action без cookie перенаправляется
  `proxy.ts` на `/sign-in` (HTML 200), и соединение страницы повторяет попытки по кругу в
  «Offline». Страницы с writer'ом после Sign out в другой вкладке теперь останавливаются со
  статусом `signed-out` раньше этого круга. Страница без IndexedDB (writer'а нет) и любая
  страница, чья сессия пропала другим путём, по-прежнему остаются в «Offline».
- Не проверено: Safari, Firefox; ветка ревью раунда 1 в браузере не проверялась (только
  тесты).
