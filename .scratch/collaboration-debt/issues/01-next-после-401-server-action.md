# 01 — `?next=` теряется после `401` в server action

Type: task
Status: done — 2026-10-13, PR #48
Blocked by: —
Source: [тикет collaboration/05](../../collaboration/issues/05-смена-доступа-переподключение-и-отказы.md),
«Открытые вопросы»; [ADR-0008](../../../docs/adr/0008-document-sharing-by-link.md), решение 2

## Суть

Пользователь вышел из учётной записи в другой вкладке (или его сессия истекла), а в
открытой вкладке документа server action получил от backend `401`. Ожидается переход на
`/sign-in?next=/documents/<id>` и возврат на документ после входа. На деле вкладка уходит
на голый `/sign-in`, и после входа пользователь попадает на `/`, а не в документ.

Цепочка, снятая в браузере в тикете collaboration/05:

1. `requestApiWithSession` (`frontend/src/libs/packages/session/session.package.ts`)
   получает `401` и вызывает `redirect("/session-expired?next=/documents/<id>")`.
2. Server action отвечает `303` с `x-action-redirect=/session-expired?next=%2Fdocuments%2F<id>`.
3. Роутер Next 16.2.9 запрашивает `/session-expired?_rsc=…` уже без `next`.
4. Route handler `/session-expired` не видит `next` и отвечает `307` на голый `/sign-in`.

Касается, вероятно, каждого `401` в server action: ticket для live editing, диалог Share,
автосохранение `/documents/new`.

## Срез работ

1. Воспроизвести в браузере и подтвердить причину (какой запрос теряет `next` и почему).
2. Починить так, чтобы `next` доходил до `/sign-in`. Кандидаты:
   - (a) route handler `/session-expired` восстанавливает `next` из заголовка `Next-Url`
     или `Referer`, когда в query его нет, всегда через `getSafeNextPath`;
   - (b) redirect server action становится полной загрузкой страницы.
3. Сохранить правила `CLAUDE.md`: пакет session — единственный код, который трогает
   cookie; каждый `next` проходит `getSafeNextPath`; живая сессия на `/session-expired`
   по-прежнему уходит на `/`.
4. `CLAUDE.md`: абзац о return path `next` — в согласии с выбранным решением.

## Где в коде

- `frontend/src/libs/packages/session/session.package.ts` (`requestApiWithSession`,
  `closeRejectedSession`) и его test `session.package.test.ts`;
- `frontend/src/app/session-expired/route.ts`;
- `frontend/src/libs/helpers/` (`getSafeNextPath`, `getPathWithNext`) — только если
  понадобится;
- `CLAUDE.md`.

## Тесты

Каждый test падает до правки.

- `401` в server action на странице документа ведёт на `/sign-in?next=/documents/<id>`
  (на уровне того механизма, который чинится);
- небезопасный `next` из нового источника (`//evil`, `/\evil`, управляющие символы,
  чужой origin) отбрасывается — `/sign-in` без `next`;
- живая сессия на `/session-expired` уходит на `/`, что бы ни пришло в `next`.

## Проверка в браузере

Frontend на :3100, backend на временном порту, временная база (удаляется после). Открыт
документ; выход в другой вкладке; затем правка или открытие Share — вкладка уходит на
`/sign-in?next=/documents/<id>`, после входа — снова документ.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- После `401` server action на странице документа пользователь после входа
  возвращается на документ.
- Правила о cookie, `getSafeNextPath` и живой сессии на `/session-expired` не нарушены.

## Решения

- **Причина подтверждена в браузере** (frontend :3100, backend :3317, база
  `driftless_d01_scratch`, удалена; Chrome через `playwright-core`; выход —
  `POST /auth/sign-out` той же сессии, как из другой вкладки). Оба пути дают одну цепочку:
  Share (`documentSharingGetAction`) и правка (backend закрывает websocket с `4401`,
  editor просит новый ticket у `collaborationTicketAction`). Action отвечает `303` с
  `x-action-redirect: /session-expired?next=%2Fdocuments%2F<id>;push`. Роутер ставит этот
  адрес в строку и запрашивает `GET /session-expired?_rsc=…` с `RSC: 1` — **без query**.
  У этого запроса `Next-Url: /` (не документ) и `Referer:
  http://localhost:3100/session-expired?next=%2Fdocuments%2F<id>`. Route handler не видит
  `next` и отвечает `307` на голый `/sign-in`; после входа — `/`.
- **Выбран вариант (a), но через `Referer`, а не `Next-Url`.** `Next-Url` в снятом запросе —
  `/`: это внутреннее представление URL для перехватывающих маршрутов, а не адрес страницы,
  и `next` из него не восстановить. `Referer` несёт полный адрес `/session-expired?next=…`,
  который роутер уже поставил в строку. `getSessionExpiredNext`
  (`session.package.ts`) берёт `next` из query, а если его там нет — из `Referer`, только
  когда путь `Referer` равен `/session-expired`. `Referer` с другой страницы `next` не даёт:
  страница, которая не передала `next`, по-прежнему возвращает на `/`. Дальше значение идёт
  в `getPathWithNext`, то есть через `getSafeNextPath`.
- **Origin `Referer` не сравнивается.** Из `Referer` выходит только локальный путь после
  `getSafeNextPath`, а query того же адреса и так может собрать кто угодно: чужой сайт,
  выставивший себе `Referrer-Policy: unsafe-url`, получает ровно то, что даёт прямая ссылка
  на `/session-expired?next=…`. Сравнение с origin запроса только добавило бы ложные
  отказы за прокси, который меняет `Host` или протокол.
- **Вариант (b) не взят.** У redirect из server action в Next нет переключателя «полная
  загрузка»: `x-action-redirect` на адрес своего origin роутер всегда ведёт мягко. Полная
  загрузка значила бы вернуть из каждого action результат «unauthorized» и звать
  `location.assign` в каждом клиентском вызове — правка всех action и их вызовов. Удаление
  cookie прямо в action (cookie в action писать можно) потребовало бы отличать action от
  рендера страницы внутри `requestApiWithSession`. Цена выбранного пути: если браузер не
  шлёт `Referer` (`no-referrer` у пользователя или расширения), остаётся сегодняшнее
  поведение — голый `/sign-in`.
- **Правила `CLAUDE.md` целы.** Cookie по-прежнему трогает только пакет session; каждый
  `next` проходит `getSafeNextPath`; живая сессия на `/session-expired` уходит на `/`
  (test «действующая cookie: на главную и с next в Referer»).
- **Tests.** Два test поведения в `session.package.test.ts` (блок «next из Referer, когда
  роутер Next выбросил query») падали до правки: отвергнутая cookie и отсутствие cookie, оба
  с `next` только в `Referer`. Остальные test блока — guard'ы правила (опасный `next` в
  `Referer`, `Referer` с другой страницы и не-URL, приоритет query, живая сессия): до правки
  они проходят по построению, поэтому проверены mutation testing на копии файла — снятая
  проверка пути `Referer` роняет 2 test, игнорирование query роняет 3.

Проверка в браузере после правки (те же серверы): Share и правка после выхода — вкладка
уходит на `/sign-in?next=%2Fdocuments%2F<id>`, после входа — снова `/documents/<id>`.
