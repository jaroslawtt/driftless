# 05 — Доступ пространства в интерфейсе: ссылка, участники, вход по ссылке (frontend)

Type: task
Status: open 2026-11-15T00:00Z
Branch: spaces/05
Blocked by: 04
Source: запрос владельца 2026-11-15; ../spec.md; принятый ADR тикета 01

## Суть

Владелец пространства открывает ссылку пространства, выбирает роль,
сбрасывает ссылку и управляет участниками. Получатель входит по ссылке и
сразу видит пространство и его документы. Диалог Share документа
показывает, что у участника роль из пространства.

## Срез работ

1. Диалог «Share space» (shadcn `Dialog`) из меню пространства в разделе
   «Spaces» и из заголовка экрана места, только для владельца: по образцу
   `ShareDialog` редактора — «Anyone with the link» (`Switch`, выключение
   через `AlertDialog`), роль ссылки (`Select`), абсолютная ссылка с «Copy
   link», «Reset link» через `AlertDialog`, участники с ролью и «Remove».
   Одно изменение за раз, `aria-disabled` на время запроса, только ответ
   backend (без оптимистичного обновления), строка «Saving…» в
   `aria-live`, ошибка в `role="alert"`, фокус как в `ShareDialog`.
   Удаление участника объясняет, что он теряет доступ ко всем документам
   пространства, кроме выданных ему отдельно.
2. Страница входа по ссылке пространства (маршрут по ADR, например
   `/space-invite/[token]`, в `APP_ROUTE_ACCESS` как требующий входа):
   вход сразу при `Sec-Fetch-Site: same-origin | none`, иначе страница-
   приглашение с кнопкой и серверным действием (как `/share/[token]`);
   успех — переход на `/?space=<id>`; 404 — «This link no longer works».
3. Диалог Share документа: у участника с ролью из пространства — отметка
   «Via <space>» и пояснение, что «Remove» снимает только прямую роль
   (по ответу `GET /documents/:id/sharing`, если ADR добавил туда источник
   роли; иначе — только пояснение у участников документа в пространстве).
4. Вид участника: пространство в разделе «Spaces» с именем владельца, без
   управления; документ участника пространства в «All documents» несёт
   место; участник только документа места не видит.
5. Потеря доступа: открытый экран места после удаления из пространства
   показывает 404 пространства на следующей загрузке; открытый редактор —
   существующий окончательный статус `access-revoked` (4403) с «Save as a
   copy» для локальной копии (ADR-0014).
6. `CLAUDE.md`.

## Где в коде

- `frontend/src/_pages/document-editor/libs/components/share-dialog/share-dialog.tsx`
  — образец и место отметки «Via <space>».
- `frontend/src/_pages/share/share.tsx`, `frontend/src/app/share/[token]/page.tsx`,
  `frontend/src/packages/documents/api/join-share-link.ts` — образец входа.
- `frontend/src/libs/enums/app-route.enum.ts` (`AppRoute`, `APP_ROUTE_ACCESS`).
- `frontend/src/packages/documents/libs/helpers/request-document-sharing.helper.ts`
  — образец серверных действий.
- `frontend/src/packages/spaces/` (из тикета 04), новые
  `frontend/src/_pages/documents/libs/components/space-share-dialog/`,
  `frontend/src/_pages/space-invite/`, `frontend/src/app/space-invite/[token]/page.tsx`.
- `frontend/src/_pages/documents/libs/components/spaces-nav/` (из тикета 04).
- `CLAUDE.md`.

## Тесты

vitest и Testing Library: диалог «Share space» (загрузка на каждое
открытие, включение и выключение ссылки, роль, сброс, удаление участника,
одно изменение за раз, отказ, фокус); страница входа (`Sec-Fetch-Site`
`same-origin`/`none` входит сразу, `cross-site` и отсутствие заголовка —
приглашение, 404 — «This link no longer works»); отметка «Via <space>» в
Share документа; участник без меню управления.

## Критерии приёмки

- [ ] Владелец включает ссылку пространства, меняет роль, сбрасывает ссылку
      и удаляет участника; интерфейс показывает только ответ backend.
- [ ] Вход по ссылке с другого сайта не происходит без нажатия кнопки.
- [ ] Вошедший видит пространство в боковой панели и открывает его документы
      с ролью ссылки.
- [ ] Share документа объясняет роль из пространства.
- [ ] `pnpm lint`, `pnpm typecheck`, `pnpm test` — коды выхода 0 записаны.
- [ ] `CLAUDE.md` описывает новое поведение.
