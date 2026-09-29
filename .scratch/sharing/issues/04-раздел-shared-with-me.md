# 04 — Раздел «Shared with me» на экране Documents

Type: task
Status: done — 2026-09-28, PR #22
Blocked by: 01
Source: [ADR-0008](../../../docs/adr/0008-document-sharing-by-link.md)

## Суть

Документы, которыми поделились с пользователем, видны на экране Documents: пункт
«Shared with me» в сайдбаре ведёт на тот же экран с настоящим списком, в карточках и в
таблице, с пагинацией, как у своих документов.

## Срез работ

1. URL: `/?tab=shared` (в сочетании с `&view=table&page=N`, как сейчас). Неизвестное
   значение `tab` — свои документы.
2. `frontend/src/_pages/documents/documents.tsx:45`: `getDocuments({ page, pageSize })`
   получает `scope` (`owned` | `shared`) по `tab`; `getDocuments` в
   `frontend/src/packages/documents/api/` передаёт `scope` и проверяет ответ
   shared-схемой из тикета 01. Редирект страницы за последней (`:49-50`) сохраняет
   `tab`.
3. Сайдбар: пункт «Shared with me» сейчас без ссылки и неактивен
   (`frontend/src/_pages/documents/libs/constants/sidebar-nav.constant.ts:16`, `href:
   null`, `isActive` задан константой). Получает `href` на `/?tab=shared`; активный пункт
   вычисляется из `tab`, а не из константы. Счётчик у пункта (макет
   `.scratch/documents/design-documents.dc.html:50`) — `total` из `scope=shared`, если
   это не лишний запрос на каждый экран; решить и записать.
4. Карточки: бейдж «Shared» по макету `design-documents.dc.html:145`; под заголовком или
   в строке мета — email владельца и роль («Can view» / «Can edit»).
5. Таблица: в `.scratch/documents/design-documents-table.dc.html:132` колонка «Shared
   with» — это участники своего документа (аватары), а не владелец. Для
   `tab=shared` колонка показывает владельца (email) и роль; для своих документов
   колонка «Shared with» остаётся скрытой, как сейчас, — отдельная задача (см. ниже).
6. Пустое состояние для `tab=shared`: «Nothing shared with you yet» без кнопки «New
   document».
7. Сайдбар «Recent» в редакторе остаётся только своими документами — follow-up, не в
   этом тикете.
8. `CLAUDE.md`: `?tab=shared` — в том же изменении.

## Решения (PR #22)

- **Счётчик в сайдбаре — только у активного пункта**, из `total` списка на экране.
  Число у обоих пунктов потребовало бы второй `GET /documents` (другого `scope`) при
  каждой отрисовке экрана. Цена: на `/?tab=shared` у «All documents» числа нет.
- **Колонка «Shared by», а не «Shared with» из макета.** В макете «Shared with» — участники
  своего документа; для `tab=shared` в колонке владелец (email) и роль пользователя, и
  «Shared by» называет это точнее. Колонка участников своих документов — follow-up ниже.
- **Без аватара в строках карточного вида для `tab=shared`.** В ответе `scope=shared` у
  владельца только email, имени для инициалов нет; на месте аватара — email и роль.
- **Бейдж «Shared» на `tab=shared` убран.** В макете он отличает чужой документ среди
  своих; в разделе «Shared with me» чужие все строки, и бейдж ничего не отличает.
  Вернуть его стоит там, где свои и чужие документы окажутся в одном списке.
- **Две функции вместо `getDocuments` со `scope`**: `getDocuments` (свои) и
  `getSharedDocuments` (`scope=shared`, shared-схема). Перегрузки функции отклоняет
  правило `no-redeclare` корневого ESLint, а одна сигнатура с union-ответом потребовала
  бы `as` или проверок `"owner" in item`.
- **Заголовок вкладки**: «Shared with me · Syncpad» при `tab=shared`, иначе «Syncpad».

## Тесты (vitest)

- `tab=shared` вызывает `getDocuments` со `scope: "shared"`; без `tab` и с неизвестным —
  `owned`;
- карточки и строки показывают email владельца, роль и бейдж «Shared»;
- пагинация по URL сохраняет `tab`; страница за последней редиректит с `tab`;
- пустое состояние `tab=shared` без «New document»;
- пункт сайдбара «Shared with me» — ссылка и активен при `tab=shared`, «All documents» —
  при его отсутствии.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Руками: второй пользователь после `join` видит документ в «Shared with me» в обоих
  видах; после удаления владельцем — не видит.

## Follow-up (не в этом тикете)

- «Recent» в сайдбаре редактора с документами, которыми поделились.
- Колонка «Shared with» (аватары участников) для своих документов — нужен состав
  участников в `GET /documents?scope=owned`.
