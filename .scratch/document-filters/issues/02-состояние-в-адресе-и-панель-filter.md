# 02 — Состояние в адресе, панель Filter в обоих видах и «No results» (frontend)

Type: task
Status: done — 2026-10-21, PR #63
Blocked by: 01
Source: [ADR-0012](../../../docs/adr/0012-document-list-filters-sort-search.md), решения 4, 5
и 8; решения владельца 1, 5 и 6

## Суть

Экран Documents читает фильтры из адреса (`?edited=7d&title=…&owner=…`), передаёт их в
`GET /documents` и пишет обратно при изменении. Кнопка Filter работает в табличном виде и
появляется в карточном: Popover с периодом правки, полем «Title contains» и, на «Shared with
me», полем «Owner». Когда фильтр ничего не нашёл, вместо списка — «No documents match your
filters» с «Clear filters». Этот тикет закладывает общий разбор и сборку адреса, на которые
встанут сортировка (03) и поиск (04): разбор уже знает `sort` и `q` и передаёт их в API,
хотя кнопок для них ещё нет.

## Где в коде

- `frontend/src/_pages/documents/libs/helpers/` — новый `getDocumentsQuery(searchParams,
  tab)`: объект состояния `{ edited, title, owner, sort, q }` через схему shared по ключу;
  неверный, повторённый или неуместный для вкладки ключ — отсутствие (ADR-0012, решение 5).
  Тип состояния выводится из `DocumentListQueryDto` (`Pick`), не дублируется.
- `get-documents-path.helper.ts:5-34` — `Options` получает состояние; порядок ключей
  `tab, view, q, edited, title, owner, sort, page`; значения по умолчанию
  (`getDefaultDocumentListSort(tab)` из shared, пустой текст) не пишутся.
- `frontend/src/_pages/documents/documents.tsx:82-158` — разбор состояния, передача в
  `getDocumentList`, redirect за последнюю страницу с сохранением состояния (`:97-99`),
  `path` для `DocumentActionsProvider` (`:145-150`) с состоянием; «No results» против empty
  state (`:104-106`) по `total` и `unfilteredTotal`.
- `frontend/src/packages/documents/api/get-documents.ts:14-95` — `getListApiPath` пишет
  новые параметры; `getDocuments` / `getSharedDocuments` принимают их.
- `documents-header/documents-header.tsx:23-76` — Filter в обоих видах (снять
  `aria-disabled` в таблице, добавить в карточный вид); число активных фильтров на кнопке.
- Новый компонент `documents-filter/` (`_pages/documents/libs/components/`): shadcn
  `Popover`, радиогруппа периода, два `Input`, «Clear filters». Изменение — `router.replace`
  на адрес из `getDocumentsPath` с `page` 1.
- Новый компонент `documents-no-results/` — текст и «Clear filters» (ссылка на адрес без
  фильтров и `q`, `sort` и `view` остаются).
- `documents-view-switch.tsx:46`, `documents-table-pagination.tsx:79` — ссылки сохраняют
  состояние; `documents-sidebar.tsx:67` — ссылка вкладки без фильтров, `sort` и `q`.
- `documents-sidebar.tsx:51`, `:74` — счётчик `unfilteredTotal`; `documents-header.tsx:45-47`
  — «3 of 12 documents» при активном фильтре или `q`, иначе «12 documents».
- `recent-documents/recent-documents.tsx` — ссылка «Show all N in table» под карточками при
  `total > 8`. Заголовок секции по сортировке — тикет 03.
- `CLAUDE.md`: раздел экрана Documents — параметры адреса, Filter, «No results».

## Решено при согласовании (2026-10-20)

ADR-0012, решения 4, 5 и 8.

- Счётчик боковой панели — `unfilteredTotal`; шапка — «3 of 12 documents» при активном
  фильтре или поиске.
- Смена вкладки сбрасывает фильтры, `sort` и `q`; переключатель вида и страницы их
  сохраняют.
- Карточный вид с фильтром — те же первые восемь; при `total > 8` под ними ссылка «Show
  all N in table» на `?view=table` с тем же состоянием, первая страница.
- «Title contains» и «Owner» применяются через 300 ms после последнего ввода
  (`router.replace`), без Apply; период — сразу.
- На Trash фильтр «Edited» — по времени правки, подпись та же.

## Вопросы, которые надо решить

- Фокус после `router.replace` должен остаться в поле Popover (проверить, что Popover не
  размонтируется при навигации; если размонтируется — держать открытым и вернуть фокус).
  Решает реализация, записать в «Решения».

## Тесты (сначала падают)

vitest.

- `get-documents-query.helper.test.ts`: каждое верное значение; неверное, повторённое,
  пустое, из пробелов, длиннее 200 — отсутствие; `owner` вне `shared` и `sort=deleted-*` вне
  `trashed` — отсутствие; остальные ключи при этом сохраняются.
- `get-documents-path.helper.test.ts`: порядок ключей, значения по умолчанию не пишутся,
  `sort` по умолчанию зависит от вкладки, текст в адресе кодируется (`&`, `#`, пробел, `%`).
- `get-documents.test.ts`: параметры в адресе запроса; ответ без `unfilteredTotal` — отказ.
- `documents.test.tsx`: фильтр из адреса доходит до запроса; страница за последней с
  фильтром — redirect с тем же фильтром; `total = 0` при `unfilteredTotal > 0` — «No
  results» с «Clear filters», без «New document»; `unfilteredTotal = 0` — empty state
  вкладки; Filter в обоих видах, поле «Owner» только на «Shared with me»; изменение периода
  — `router.replace` на адрес без `page`; ввод в «Title contains» — один `router.replace`
  через 300 ms (fake timers); ссылки вкладок без фильтров; счётчик боковой панели —
  `unfilteredTotal`, шапка «3 of 12 documents»; «Show all 12 in table» при `total = 12` в
  карточном виде и её нет при `total = 8`.

## Проверка в браузере

Порт 3100, свой backend на свободном порту и своя база, которую в конце удаляем; своя
тестовая учётная запись, удалить в конце. Создать 10 документов (один с «%» в названии),
расшарить два со второй учётной записи. Каждый фильтр в обоих видах; Back и Forward;
перезагрузка сохраняет фильтр; «No results» и «Clear filters»; клавиатура: Popover
открывается, Tab по полям, Escape закрывает и возвращает фокус на кнопку.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Экран по-прежнему делает один запрос списка.
- Адрес без фильтров не изменился ни для одной вкладки и вида.
- `CLAUDE.md` описывает параметры адреса, панель Filter и «No results».

## Решения

- **Фокус после `router.replace`.** Popover не размонтируется: Next 16 хранит состояние
  страницы по ключу сегмента без search params (`createRouterCacheKey(segment, true)` в
  `layout-router.js`), поэтому client components экрана переживают смену адреса, и Radix
  держит панель открытой. `router.replace(path, { scroll: false })`: без `scroll: false`
  Next после навигации прокручивает к сегменту и зовёт `focus()` на его первом элементе
  (`handlePotentialScroll`). Поля панели — её собственное состояние, пока она открыта:
  адрес следует за полями, а не наоборот (адрес хранит текст после `trim`, и запись назад
  съела бы набираемый пробел). Панель монтируется заново при каждом открытии и тогда
  читает адрес. Смена адреса не панелью (Back, Forward, ссылка) отменяет ждущий текст:
  компонент помнит последний адрес, который запросил сам, и сравнивает с ним текущий
  (ревью PR #63). Ограничение: поля открытой панели после Back/Forward остаются прежними
  до следующего открытия.
- **Debounce живёт в `DocumentsFilter`, а не в панели.** Закрытие панели (Escape, клик
  мимо) применяет ждущий текст сразу, а не теряет его; уход с экрана таймер только
  отменяет — `router.replace` после ухода вернул бы пользователя на список.
- **`sort`, равный порядку вкладки по умолчанию, читается как отсутствие**
  (`getDocumentsQuery`): `?sort=edited-desc` на «All documents» не уходит в запрос и не
  делает список «отсортированным». Состояние без `sort` всегда значит порядок по
  умолчанию — это пригодится меню сортировки (тикет 03).
- **Межключевые правила — из схемы shared.** `getDocumentsQuery` проверяет каждый ключ
  `documentListQueryValidationSchema` вместе с вкладкой как `scope`, поэтому «`owner`
  только на shared» и «`deleted-*` только в Trash» не продублированы во frontend.
- **«Show all N in table»** показывается при `total > 8` и без фильтра: условие — число
  строк, которые карточки не показали, а не наличие фильтра.
- **«Clear filters» в панели** тоже сбрасывает `q` (ADR-0012, решение 6: поиск
  сбрасывается «Clear filters»), `sort` и `view` остаются — как у ссылки в «No results».
- **Ссылки вкладок не сохраняют `view`** — как и до тикета. ADR-0012, решение 5, пишет
  «`view` сохраняется, как сейчас», но сейчас ссылка вкладки `view` не несёт
  (`documents-sidebar.tsx`); поведение не менялось, адреса вкладок те же.
- **Объявление результата** — видимый счётчик шапки («3 of 12 documents», «0 of 5
  documents») стал live-областью (`aria-live="polite"`, `aria-atomic`), а не
  `role="status"`: `role="status"` на экране уже у счётчика выбора строк таблицы, и
  второй такой регион сделал бы «статус» экрана неоднозначным. Счётчик объявляется и
  при изменении после действий архива и корзины.
- **Поля — `maxLength` 200** (`LIST_TEXT_MAX_LENGTH`): браузер считает UTF-16, схема —
  code points, так что поле строже схемы и запрос с ним не получит 422.
- **Радиогруппа** — shadcn `radio-group`, поставлен через CLI (`shadcn add radio-group`).
