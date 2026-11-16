# 05 — Центр уведомлений: колокол, поповер, опрос и настройки (frontend)

Type: task
Status: open 2026-11-16T00:00Z
Branch: notifications/05
Blocked by: 02
Source: запрос владельца 2026-11-16; ../spec.md; принятый ADR тикета 01

## Суть

Пользователь видит колокол с числом непрочитанных на каждом экране с боковой панелью, открывает поповер, читает и отмечает уведомления, настраивает типы. Число обновляется опросом и без открытого документа.

## Срез работ

1. Серверные действия в `frontend/src/packages/notifications/` (новый): список, счётчик, прочтение, `read-all`, настройки; через `requestApiWithSession`, ответ проверяется общей схемой, 401 уходит на `/session-expired`. Опрос счётчика — **не** серверное действие, а route handler Next (`app/api/notifications/unread-count/route.ts` по образцу `app/session-expired/route.ts`): серверные действия клиент выполняет по одному, и медленный опрос задержал бы действие пользователя (ADR-0021, решение 1). Handler берёт сессию через `requestApiWithSessionOrUnauthorized` (`session.package.ts:133`), отвечает своим 401 `{ status: "unauthorized" }` без перенаправления и 429 как есть.
2. `NotificationsBell` рядом с `UserMenu` в `AppSidebar` (`aria-label` «Notifications, N unread», число скрыто при 0, `99+`), shadcn `Popover` со списком (новые сверху, «Load older», «Mark all as read»), загрузка, пусто, ошибка с «Try again». Клик по элементу отмечает прочитанным и ведёт на `/documents/<id>` или `/?space=<id>`.
3. Опрос счётчика раз в 30 с на видимой вкладке, сразу при `visibilitychange` и `focus` и при открытии поповера, но не чаще одного чтения в 5 с (опросы в пределах 5 с склеиваются в одно чтение); на скрытой вкладке таймера нет; ответы после закрытия, выхода или смены пользователя отбрасываются (эпоха, как в панели комментариев); без сети и при ошибке чтение молча пропускается; ответ 429 пропускает чтение до `Retry-After`; на 401 клиент останавливает таймер и переходит на `/session-expired?next=<текущий путь>` (сам, потому что у fetch нет перенаправления серверного действия).
4. Элементы по типам: «Ada mentioned you», «New reply from Ada», «You were given access (Can edit)», «You joined <space>», «<doc> was restored»; название берётся из ответа, элемент без названия не показывается.
5. Настройки: раздел внутри поповера или диалог «Notification settings» (`Switch` по типу, «In app»), одно изменение за раз, `aria-disabled`, только ответ backend.
6. Страницы с боковой панелью, включая редактор, синхронизируются: `COMMENTS`-сообщение комнаты через `subscribeToComments` вызывает внеочередное чтение счётчика (без нового транспорта; то же правило 5 с).
7. `CLAUDE.md`: «Notification centre».

## Где в коде

- `frontend/src/libs/components/app-sidebar/app-sidebar.tsx`, `frontend/src/libs/components/user-menu/user-menu.tsx`, `frontend/src/libs/components/components.ts`.
- Образцы: `frontend/src/packages/document-comments/`, `frontend/src/_pages/document-editor/libs/components/document-comments-panel/document-comments-provider.tsx` (эпоха, `subscribeToComments`), `frontend/src/libs/components/space-share-dialog/`.
- Новый: `frontend/src/libs/components/notifications-bell/`, `frontend/src/packages/notifications/`, `frontend/src/app/api/notifications/unread-count/route.ts` (опрос), образец `frontend/src/app/session-expired/route.ts`, `frontend/src/libs/packages/session/session.package.ts` (`requestApiWithSessionOrUnauthorized`).
- `CLAUDE.md`.

## Тесты

Vitest (jsdom): счётчик и `99+`, опрос по таймеру и по `visibilitychange`, склейка опросов в пределах 5 с, 429 и 401 (таймер остановлен, переход на `/session-expired`), отброшенный запоздалый ответ, отметка и переход, ошибка и повтор, настройки без оптимистичного обновления, нет колокола у вышедшего пользователя, доступность (`aria-label`, фокус возвращается на колокол).

## Критерии приёмки

- [ ] Колокол показывает число и обновляется без открытого документа не позже чем через 30 с на видимой вкладке.
- [ ] Клик по уведомлению открывает цель и уменьшает число после ответа сервера.
- [ ] Выход пользователя останавливает опрос; запоздалый ответ ничего не рисует.
- [ ] Опрос идёт route handler'ом с `requestApiWithSessionOrUnauthorized`; 401 останавливает таймер и ведёт на `/session-expired`; опросы в пределах 5 с склеены.
- [ ] Настройка типа применяется только после ответа backend.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные.
