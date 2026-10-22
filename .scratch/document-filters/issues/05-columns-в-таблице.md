# 05 — Columns: показать и скрыть колонки таблицы (frontend)

Type: task
Status: done — 2026-10-21, PR #66
Blocked by: 03 — только потому, что правит те же файлы `documents-header` и
`documents-table` (сдвиг после mount тут ни при чём, его снимает cookie); backend не нужен
Source: [ADR-0012](../../../docs/adr/0012-document-list-filters-sort-search.md), решение 7;
решение владельца 4

## Суть

Кнопка «Columns» в шапке табличного вида открывает меню с флажками колонок «Shared by»
(только на «Shared with me»), «Versions», «Created» и «Last edited» / «Deleted». «Created» —
новая колонка, скрыта по умолчанию; её заголовок сортирует, как «Name» (тикет 03).
«Name», выбор строк и меню строки скрыть нельзя. Выбор хранится в cookie
`documents-hidden-columns` (ADR-0012, решение 7): сервер читает её и сразу рисует таблицу
без скрытых колонок, сдвига после mount нет. В адрес выбор не попадает.

## Где в коде

- `documents-header/documents-header.tsx:61-69` — снять `aria-disabled`, `DropdownMenu` с
  `DropdownMenuCheckboxItem`.
- `_pages/documents/libs/constants/` — имена колонок (`as const`, тип выводится),
  значение по умолчанию (`["created"]`), имя cookie.
- `_pages/documents/libs/helpers/` — `getHiddenDocumentColumns(value)`: строка cookie →
  список; нет cookie, неизвестное имя, повтор, любой мусор — весь список по умолчанию;
  пустая строка — ничего не скрыто. И `setHiddenDocumentColumnsCookie(columns)`:
  `document.cookie` с `Path=/`, `SameSite=Lax`, `Max-Age` один год, `Secure` вне
  development.
- `frontend/src/_pages/documents/documents.tsx:82-158` — `cookies()` из `next/headers`,
  список передаётся шапке и таблице.
- `frontend/src/_pages/documents/libs/helpers/get-document-list-items.helper.ts` —
  `DocumentListItem` получает метку «Created …» (`getRelativeTimeLabel`, UTC) из
  `createdAt` ответа.
- `documents-table/documents-table.tsx:136-177` и `documents-table-row/` — колонка
  рисуется, только если не скрыта; новая колонка «Created»; ширины `table-fixed`
  пересчитываются (колонка «Name» забирает место).
- Состояние нужно и шапке, и таблице, начальное значение — от сервера: общий
  client-компонент выше обоих или context — решить по коду `documents.tsx:152-153`.
- `CLAUDE.md`: Columns, колонка «Created», cookie `documents-hidden-columns`.

## Решено при согласовании (2026-10-20)

ADR-0012, решение 7.

- Cookie, не `localStorage`: сервер рисует нужные колонки сразу.
- Пишет клиентский код (`document.cookie`), не server action: значение без секрета, сервер
  только читает. Поэтому cookie не `httpOnly`.
- Неверное значение — весь список по умолчанию (скрыта «Created»).
- Один выбор на все вкладки; флажок «Shared by» только на «Shared with me».
- Колонка «Created» есть и скрыта по умолчанию.
- Другая вкладка браузера увидит новый выбор при следующей загрузке страницы;
  синхронизации на лету нет.

## Вопросы, которые надо решить

Нет.

## Решения

Приняты при реализации (2026-10-21).

- **Состояние — cookie, раздаёт context.** `DocumentsColumnsProvider` (client) оборачивает в
  `documents.tsx` шапку и список; меню Columns (`DocumentsColumnsMenu`) и таблица читают его.
  В браузере выбор читается из `document.cookie` через `useSyncExternalStore`; значение,
  прочитанное сервером, — снимок для сервера и гидратации. Так страница из кэша back/forward
  Next не показывает устаревший выбор (найдено на ревью PR #66).
- **Узкое окно — прокрутка, не обрезка** (ревью PR #66). Ширины колонок прежние; у таблицы
  `min-width`, при котором «Name» не уже 160px, и контейнер shadcn `Table` прокручивается вбок.
  Со всеми колонками «Shared with me» — в окне уже примерно 1120px.
- **Выбор строк и меню строки скрыть нельзя**, как и «Name»: в меню их нет. Колонки «Actions»
  на «Shared with me» и так нет.
- **Сортировка по скрытой колонке** остаётся: адрес и запрос не меняются, кнопка сортировки в
  шапке называет порядок, `aria-sort` не стоит ни на одном заголовке.
- **Значение cookie пишется URL-кодированным** (`versions%2Ccreated`): запятая не входит в
  `cookie-octet` RFC 6265. `cookies()` Next декодирует, и сервер читает `versions,created`,
  как в ADR-0012.
- **Порядок имён** — порядок колонок таблицы, а не порядок в cookie: `versions,created` и
  `created,versions` — одно значение; запись всегда в порядке таблицы.
- **Меню не закрывается по выбору** (`onSelect` с `preventDefault`): несколько колонок
  меняются за одно открытие, с клавиатуры — Space и Enter; Escape закрывает, фокус на кнопке.
- **«Created» — 120px**, между «Versions» и «Last edited» / «Deleted». Текст — метка
  `getRelativeTimeLabel` в UTC без « · You».

## Тесты (сначала падают)

vitest.

- `get-hidden-document-columns.helper.test.ts`: нет cookie — `["created"]`; пустая строка —
  ничего; `created,versions`; неизвестное имя, повтор, пробелы, мусор — `["created"]`.
- `set-hidden-document-columns-cookie` test: атрибуты cookie, `Secure` только вне
  development.
- `documents.test.tsx`: cookie из запроса доходит до таблицы, скрытой колонки нет в HTML
  сервера; без cookie «Created» не рисуется.
- `documents-table.test.tsx`: скрытая колонка не рисуется ни в шапке, ни в строках;
  колонка «Created» с меткой и сортировкой по клику; сортировка по скрытой колонке
  остаётся в меню.
- `documents-header.test.tsx`: меню Columns, флажки по вкладке, «Name» нет в меню;
  переключение пишет cookie.

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце; своя тестовая учётная запись. Скрыть
«Versions», перезагрузить — скрыта; переключить вкладку — скрыта; приватное окно — все
колонки, кроме «Created», и без ошибок в консоли; при загрузке с cookie таблица не
мигает лишними колонками (запись экрана или снимок первой отрисовки); испорченная вручную
cookie — колонки по умолчанию; ширина 1024px — таблица без горизонтальной прокрутки.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Первая отрисовка сервера уже без скрытых колонок.
- `CLAUDE.md` описывает Columns.
