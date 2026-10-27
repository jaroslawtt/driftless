# 04 — Sign out стирает локальные копии пользователя, с предупреждением (frontend)

Type: task
Status: open
Blocked by: 01 — нужен пакет `local-copies` (индекс по `userId`)
Source: [ADR-0014](../../../docs/adr/0014-offline-local-copies.md), решение 7;
решение владельца 2026-10-27

## Суть

Перед отправкой формы Sign out клиент проверяет локальные копии вошедшего пользователя.
Есть — `AlertDialog` предупреждает, что неотправленные правки удалятся из этого браузера;
«Sign out anyway» стирает все записи этого `userId`, сообщает остальным вкладкам через
`BroadcastChannel` и отправляет форму. Нет копий — форма уходит как сегодня. Истечение
сессии копий не трогает.

## Где в коде

Пути — от `frontend/src/`.

- `libs/components/user-menu/user-menu.tsx:16-58` — проп `userId`; `onSubmit` формы
  (`:49`) с `preventDefault`, проверка копий, `AlertDialog` (shadcn), затем
  `requestSubmit()` формы. Пункт меню не закрывает меню (`:52-54`) — диалог открывается
  поверх него; фокус после «Cancel» — на пункт «Sign out».
- `libs/components/app-sidebar/app-sidebar.tsx:12`, `:65` — передать `userId`.
- Вызовы `AppSidebar`: `_pages/document-editor/document-editor.tsx:122-126`, `:221-225`
  (`userId` уже есть), `_pages/documents/libs/components/documents-sidebar/documents-sidebar.tsx:52-55`
  (взять из `getCurrentUser()` в `documents.tsx:111`).
- `libs/packages/local-copies/` — `deleteLocalCopiesOfUser(userId)`,
  `hasLocalCopiesOfUser(userId)`, канал `driftless-local-copies` с сообщением
  `{ type: "signed-out", userId }`.
- `_pages/document-editor/libs/components/document-save-provider/document-save-provider.tsx`
  — по сообщению канала с её `userId` страница перестаёт писать копию и удаляет свою.
- `_pages/app-error/app-error.tsx:36` — форма без JavaScript: копии не стираются, записать
  в комментарии (ADR-0014, «Следствия»).
- `CLAUDE.md`: абзац о сессии и Sign out — копии стираются только при Sign out.

## Решено при согласовании (2026-10-27)

- **Только при Sign out**, не при истечении сессии и не по возрасту (решение владельца).
- **Только копии этого пользователя.** Довод: копии другого, чья сессия истекла в том же
  браузере, — его.
- **Сначала стереть, потом отправить форму.** Довод: после redirect server action клиент
  ничего не выполнит. Если отправка не удалась (нет сети), пользователь остаётся вошедшим
  без копий — он подтвердил их удаление.

## Вопросы, которые надо решить

- Точный текст диалога. Предлагаю: заголовок «Sign out and delete unsaved changes?»,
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
- `document-save-provider.test.tsx`: сообщение `signed-out` со своим `userId` — запись
  страницы удалена, следующая правка ничего не пишет; с чужим `userId` — ничего.

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце. Набрать без сети в документе, во
второй вкладке — экран Documents → Sign out: диалог; «Cancel» — копия в IndexedDB; «Sign
out anyway» — копий нет, обе вкладки на `/sign-in` (вторая — после своего `4401`), запись
не появилась снова. Вход другой учётной записью: копий первой не видно и не применено.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- После Sign out в IndexedDB нет записей этого пользователя.
- `CLAUDE.md` описывает стирание при Sign out.
