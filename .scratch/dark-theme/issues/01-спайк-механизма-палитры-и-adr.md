# 01 — Спайк механизма темы и тёмной палитры, ADR-0028: тёмная тема (docs)

Type: task
Status: open
Blocked by: —
Source: ../spec.md (решения 1–14; разделы «Риски», «Тикеты и порядок»); docs/product/critic/dark-theme-2026-11-21.md

## Суть

Приложение только светлое (`frontend/src/app/globals.css:116–117`), блок `.dark`
(`globals.css:279–311`) — стоковый shadcn neutral, у 65 своих токенов тёмного значения нет.
Прежде чем писать код, прототипом проверить, что встроенный скрипт в `<head>` ставит тему до
первой отрисовки везде, офлайн-оболочка `/offline-shell` тоже, и записать в ADR-0028 механизм,
этапы включения и всю тёмную палитру с цифрами контраста от фона около oklch(0.2), который
выбрал владелец (решение 14 спеки). Код продукта тикет не меняет: прототип живёт во временной
ветке и в PR не входит; в PR — ADR и скрипт расчёта контраста.

## Срез работ

1. Прототип скрипта решения 1: ключ `localStorage` `driftless-theme`, класс `dark` и
   `style.colorScheme` на `<html>`, `suppressHydrationWarning`. Проверить на `/`, в редакторе
   `/documents/<id>` и в `/offline-shell`, отданной сервис-воркером без сети (production-сборка):
   первый кадр при задержанном JS гидратации (`page.route` держит `/_next/static/chunks/*`) уже
   тёмный; в консоли нет ошибок гидратации, React error 418 и «Encountered a script tag»
   (замечание критика «что не может знать»). Сравнить с `next-themes` 0.4.6 на тех же страницах
   и записать, почему он отклонён (или принят, если свой скрипт не прошёл).
2. Тёмная палитра от фона около oklch(0.2): точные значения `--background`, `--card`,
   `--popover`, `--muted`, `--secondary`, `--accent`, `--sidebar*`, `--border`, `--input`,
   `--ring` (порядок ступеней стокового блока), всех 65 своих токенов (`foreground-*`,
   `avatar-*`, `row-selected`, `table-border`, `highlight-*`, `callout-*`, `code-*` — тёмная
   палитра GitHub, `presence-*` с `-selection` и `presence-foreground`, `document-*` с `-tint`,
   `comment-highlight*` со смесью 60%, `diff-*`) и `--image-backing`; новое светлое
   `--muted-foreground` (решение 11, L ≤ 0.545).
3. Список пар «текст / фон» и «значимая графика / фон» для обеих тем с порогами (4.5:1 текст,
   3:1 крупный текст, иконки, каретки, части интерфейса), смеси — поверх своего фона. Пары
   `access-contrast.test.ts` и `document-colors.test.ts` входят в список (решение 10).
4. Пересчёт 50 вариантов `dark:` в 12 файлах `frontend/src/libs/components/ui/` против нового
   основания (`dark:bg-input/30`, `dark:aria-invalid:ring-destructive/40` и т. д.): какие
   пары опускаются ниже порога и что с ними делает тикет 02.
5. Скрипт расчёта `.scratch/dark-theme/contrast.mjs`: OKLCH и hex → sRGB → относительная
   яркость WCAG 2 → отношение; печатает таблицу пар с цифрами. Сверка: светлые цифры из
   комментариев `globals.css` (например, `muted-foreground` на `muted` 4.34:1) совпадают.
6. ADR-0028 (`docs/adr/0028-dark-theme.md`, по-русски, как ADR-0017–0027): механизм и
   отклонённые пути (`next-themes`, cookie, только CSS), выбор на устройстве, этапы включения
   (тёмная только по явному ключу до тикета 05, затем System), переключатель, отключение
   переходов, палитры документа (те же ключи), подложка картинок, что не меняется с темой
   (экспорт, печать, письма, forced colours, логотип Google), `color-scheme`, `themeColor`, фон
   около oklch(0.2), таблица всех тёмных значений с цифрами; уточнения записей «light theme only»
   ADR-0009, 0010, 0015, 0019, 0027 ссылками (сами ADR не правятся).
7. Номер ADR зарезервировать до записи (правило проекта для номеров ADR).

## Где в коде

- `frontend/src/app/globals.css` (`:5`, `:99–277`, `:279–311`, печать `:1335–1375`).
- `frontend/src/app/layout.tsx`, `frontend/src/app/offline-shell/page.tsx`, `frontend/sw/`.
- `frontend/src/libs/components/ui/` (варианты `dark:`), `ui/sonner.tsx`.
- `frontend/src/_pages/documents/libs/components/documents-table-row/access-contrast.test.ts`,
  `frontend/src/_pages/documents/libs/constants/document-colors.test.ts`.

## Тесты

Тестов продукта нет: тикет пишет ADR. Прототип проверяется Playwright-скриншотами первого кадра
и консолью; палитра — скриптом расчёта.

## Критерии приёмки

- [ ] `docs/adr/0028-dark-theme.md` записан и ссылается на спеку и отзыв критика.
- [ ] В ADR таблица тёмных значений всех 96 цветовых токенов и `--image-backing`, у каждой пары
      цифра контраста; `node .scratch/dark-theme/contrast.mjs` печатает те же цифры, ни одна пара
      ниже своего порога.
- [ ] Скрипт воспроизводит светлые цифры комментариев `globals.css` (`muted-foreground` на
      `muted` 4.34:1, буква `document-orange` на тинте 4.52:1) с точностью 0.01.
- [ ] Новое светлое `--muted-foreground` даёт ≥ 4.5:1 на `muted`, `sidebar` и белом (цифры в ADR).
- [ ] В ADR — итог пересчёта 50 вариантов `dark:` (сколько ниже порога, что с ними делать).
- [ ] В ADR — итог прототипа: первый кадр трёх страниц тёмный при задержанной гидратации, число
      сообщений консоли об ошибках — 0, решение по `next-themes` с причиной.
- [ ] `pnpm lint` — exit 0.

## Проверка

- `node .scratch/dark-theme/contrast.mjs` — exit 0, таблица.
- `node scripts/check-handoff.mjs` (если менялся `HANDOFF.md`) — exit 0.
- `pnpm lint` — exit 0 (Prettier над markdown).

## Вне тикета

- Любая правка `globals.css` и компонентов — тикеты 02–05.

## Результат
