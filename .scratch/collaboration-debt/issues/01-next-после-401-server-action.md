# 01 — `?next=` теряется после `401` в server action

Type: task
Status: claimed — 2026-10-13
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

_Заполняется по ходу работы._
