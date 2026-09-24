# 01 — Экран Documents на `/`: вёрстка по макету, без бизнес-логики

Type: task
Status: done — 2026-09-24, PR #11
Blocked by: none
Source: макет «Syncpad — collaborative documents», артборд «Documents»
(https://claude.ai/artifact/JE8NGEqro8ZxY2w82ckzsx); копия исходника артборда —
`.scratch/documents/design-documents.dc.html`

## Суть

Главная страница вошедшего пользователя (`/`) становится экраном Documents из макета.
Только UI: данные документов — статичные константы, кнопки и поиск ничего не делают.
Раздел **Spaces** в сайдбаре (Product, Research, Personal) не делаем.

## Границы

- Никаких таблиц в базе, endpoint'ов и запросов за документами.
- Реальные данные только одни — текущий пользователь из `GET /auth/me` (уже есть): имя и
  инициалы в подвале сайдбара. Выход (`userSignOutAction`) остаётся доступным — из меню
  пользователя в подвале сайдбара; нынешняя страница «Welcome» уходит.
- Защита `/`, `proxy.ts`, `error.tsx`, cookie сессии — не трогать.
- Карточки Pinned и строки Recently edited — не ссылки: страниц документов ещё нет.
  Пункты навигации Shared with me, Recent, Archive и ссылка Activity — ссылки без `href`
  с `aria-disabled="true"`, вне порядка табуляции: их экранов тоже ещё нет.

## Срез работ

1. Сайдбар: лого Syncpad, «New document», поле «Search documents», навигация
   (All documents 12 — активный, Shared with me 5, Recent, Archive 31), подвал с
   пользователем. Без Spaces.
2. Основная часть: заголовок «All documents», подзаголовок, «Last edited»; секция Pinned —
   три карточки (заголовок, отрывок, аватары участников, время, метки «2 editing» /
   «Shared»); секция Recently edited — строки (название, активность, аватары, дата).
3. Тексты, цвета, отступы, радиусы и шрифт (Instrument Sans) — по макету; компоненты —
   shadcn/ui, недостающие примитивы добавить CLI (`.claude/architecture.md` §5).
4. Статичные данные — константы в `libs/constants` страницы, типы выведены из них.
5. Семантика: навигация — `<nav>` со ссылками, кнопки — `<button>`, поиск с `<label>`,
   иконкам-кнопкам — `aria-label`.

## Тесты

- vitest + Testing Library: экран рендерит заголовок, три карточки Pinned и строки Recently
  edited из констант; в сайдбаре нет Spaces; имя пользователя из `/auth/me`; кнопка выхода
  доступна.

## Готово, когда

- `pnpm test`, `pnpm lint`, `pnpm typecheck`, frontend build — код 0.
- Владелец сверил экран с макетом в браузере.
