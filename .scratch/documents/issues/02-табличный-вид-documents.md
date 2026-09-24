# 02 — Табличный вид экрана Documents и переключатель «карточки / таблица»

Type: task
Status: done — 2026-09-24, PR #12
Blocked by: 01
Source: макет «Syncpad — collaborative documents», артборды «Documents — cards» и
«Documents — table» (https://claude.ai/artifact/JE8NGEqro8ZxY2w82ckzsx); копии исходников —
`.scratch/documents/design-documents.dc.html` и `.scratch/documents/design-documents-table.dc.html`

## Суть

Переключатель вида в шапке экрана Documents начинает работать: «Card view» — нынешний вид
(Pinned + Recently edited), «Table view» — таблица всех документов из второго артборда.
По-прежнему только UI: данные — статичные константы, действия ничего не делают.

## Границы

- Вид задаётся в URL (`/?view=table`, без параметра — карточки): ссылки, а не состояние в
  памяти, чтобы вид переживал перезагрузку и открывался по ссылке. Неизвестное значение —
  карточки. Активный вариант переключателя — `aria-current`, как в макете.
- Колонка «Space» и кнопка «Move to space» — просто статичный текст и неактивная кнопка;
  раздел Spaces в сайдбаре по-прежнему не делаем.
- Выбор строк чекбоксами — единственное интерактивное состояние: «Select all», выбор
  строки, счётчик «N selected» и панель действий появляется, когда выбрано ≥1. Действия
  (Move to space, Share, Archive), Filter, Columns, Previous/Next — без поведения.
- Никаких запросов за документами, таблиц в базе и endpoint'ов.

## Срез работ

1. Переключатель вида в шапке — ссылки `?view=cards` / `?view=table` по макету.
2. Таблица: чекбокс, Name (с метками «2 editing», «Shared» и счётчиком комментариев, как в
   макете), Space, Shared with (аватары, «+4»), Versions, Last edited («время · автор»);
   8 строк из констант; подпись «Showing 8 of 12 documents», Previous / Next.
3. Панель Filter / Columns и панель выбора («2 selected», Move to space, Share, Archive).
4. Тексты, цвета, отступы — по макету, с теми же правилами, что в тикете 01: токены
   вместо сырых hex, мелкий текст с контрастом ≥4.5:1, неактивные элементы —
   `aria-disabled`, компоненты shadcn/ui (table, checkbox — через CLI).
5. Семантика таблицы: `<table>` с `<th scope="col">`, у чекбоксов доступные имена
   («Select all documents», «Select Weekly plan»).

## Тесты

- без параметра и с неизвестным `view` — карточный вид; `?view=table` — таблица с 8
  строками; переключатель отмечает активный вид `aria-current`;
- выбор строки показывает «1 selected», «Select all» выбирает все 8 и снимает выбор,
  без выбора панели действий нет.

## Готово, когда

- `pnpm test`, `pnpm lint`, `pnpm typecheck`, frontend build — код 0.
- Владелец сверил оба вида с макетом в браузере.
