# 01 — Правая часть экрана sign-up

Type: task
Status: open
Blocked by: —
Source: макет Syncpad, артборд `SignUp.dc.html`, блок «Value side» (правая колонка);
для сверки раскладки — `SignIn.dc.html`, блок «Quote side». Конвенции — `.claude/architecture.md` §5

## Суть

На `/sign-up` появляется правая полоса из макета: заголовок «Notes that stay in sync while
your team types.», три пункта с галочками и строка аватаров под ними. Форма слева не
меняется ни на пиксель.

Мешает этому слой раскладки. `app/(auth)/layout.tsx` — это `export default AuthLayout`, то
есть один и тот же одноколоночный `AuthLayout` оборачивает и sign-in, и sign-up, и места
под «свою правую часть у каждой страницы» в нём нет.

Решение заперто здесь, переписывать в ходе работы не надо: **`AuthLayout` получает
необязательный слот `aside`, а групповой layout `app/(auth)/layout.tsx` удаляется** —
каждая страница в `_pages` оборачивает себя в `AuthLayout` сама и передаёт свой `aside`.
Parallel routes Next (`app/(auth)/@aside/...`) отвергнуты: они кладут файлы под `app/`,
а `.claude/architecture.md` §5 требует, чтобы в `app/` не было UI — только роутинг.
Довод записать в ADR-0003 (номер свободен по preflight).

У sign-in правой части в этом тикете не появляется: она остаётся одноколоночной, и это
нормально — `aside` необязателен. Цитата из `SignIn.dc.html` — отдельная работа.

## Срез работ

1. **ADR-0003** — `docs/adr/0003-*.md`: почему слот в AuthLayout, а не parallel routes.
   Сначала заглушка с номером и заголовком, содержание после (номер занимается до кода).
2. **`AuthLayout`** (`frontend/src/_pages/(auth)/libs/components/auth-layout/auth-layout.tsx`):
   - в `Properties` добавляется `aside?: ReactNode`;
   - корневой `div` становится двухколоночным: слева колонка с логотипом и формой ровно
     той же внутренней раскладки, что сейчас, справа — `<aside>` со слотом;
   - `aside` не передан → правой колонки нет в разметке вовсе, и левая занимает всю
     ширину: сегодняшний вид sign-in обязан остаться попиксельно прежним;
   - правая колонка скрыта ниже `lg` (`hidden lg:flex`): мобильного артборда для авторизации
     в макете нет, и полоса на узком экране съела бы форму.
3. **Пропорции.** В макете 1280 px: форма 768 px фиксированной ширины, правая часть —
   остаток (512 px). В коде это не фиксированные пиксели, а `lg:w-[768px] lg:shrink-0` на
   левой колонке и `flex-1` на правой, чтобы на широких экранах полоса росла, а форма — нет.
4. **`SignUpAside`** — новый компонент рядом с остальными:
   `frontend/src/_pages/(auth)/libs/components/sign-up-aside/sign-up-aside.tsx`,
   экспорт добавить в барель `libs/components/components.ts` (баррель по имени папки, §2).
   Разметка по макету:
   - контейнер: фон `bg-muted`, левая граница `border-l`, паддинг 48px, колонка,
     по центру по вертикали, `gap` 24px;
   - `<h2>`: 26px, 600, `leading-tight`, серифный шрифт, текст
     «Notes that stay in sync while your team types.»;
   - три пункта, у каждого иконка-галочка 17px (inline `<svg>`, `stroke="currentColor"`,
     `aria-hidden`), заголовок 13.5px/500 и описание 13px/1.5 приглушённым цветом:
     «Live cursors» / «See who is writing, and where, as it happens.»;
     «Works offline» / «Keep writing on a bad connection; edits merge on reconnect.»;
     «Full history» / «Every version is kept, so nothing is ever overwritten.»;
   - строка аватаров: три кружка 26px с инициалами MK, AL, IV, наложены друг на друга
     (`-ml-[7px]`), обводка цветом фона полосы, и подпись
     «Used by small teams who write together every day.».
   Список пунктов — обычный `<ul>`/`<li>`, а не дивы: это список и для скринридера тоже.
   Аватары декоративные, инициалы за настоящих людей не выдавать — `aria-hidden` на блоке
   аватаров, подпись остаётся текстом.
5. **Серифный шрифт.** Заголовок полосы в макете набран 'Source Serif 4', а приложение грузит
   только Instrument Sans (`frontend/src/app/layout.tsx`). Добавить `Source_Serif_4` через
   `next/font/google` переменной `--font-serif` рядом с `--font-sans` и завести под неё
   утилиту шрифта в теме, как сделано для sans. Новых `<link>` на Google Fonts руками не добавлять.
6. **Страницы.** `SignUpPage` и `SignInPage` (`_pages/(auth)/sign-up/sign-up.tsx`,
   `sign-in/sign-in.tsx`) оборачивают себя в `AuthLayout`; `app/(auth)/layout.tsx` удаляется;
   файлы `app/(auth)/sign-up/page.tsx` и `sign-in/page.tsx` остаются тонкими ре-экспортами.

## Критерии приёмки

- [ ] На `/sign-up` шире `lg` видна правая полоса: заголовок, три пункта, строка аватаров —
      тексты совпадают с макетом дословно.
- [ ] Ниже `lg` правой полосы нет, форма занимает всю ширину и не сжата.
- [ ] `/sign-in` выглядит ровно как до тикета: одна колонка, та же ширина формы, тот же отступ.
- [ ] Заголовок полосы набран серифным шрифтом, а не sans; шрифт подключён через `next/font`.
- [ ] Список пунктов — `<ul>`/`<li>`; блок аватаров `aria-hidden`; в правой полосе нет ни
      одного `div` с `role` или обработчиком вместо настоящего элемента.
- [ ] В `app/` не добавлено ни одного файла с UI — только удалён групповой layout.
- [ ] `pnpm typecheck`, `pnpm lint`, `pnpm test` — код выхода 0 у каждой.
- [ ] Поведение форм не изменилось: ни одной правки в `sign-up-form`, `sign-in-form`,
      `password-strength`, actions и `shared`.

## Проверка

Отдельными командами, код выхода каждой — в PR: `pnpm typecheck`, `pnpm lint`, `pnpm test`.
Глазами: `pnpm --filter @driftless/frontend dev`, затем `/sign-up` и `/sign-in` на широком
окне и на узком (≤1024 px). Скриншоты обоих состояний приложить к PR.

Теста в этом тикете нет, и это осознанно: в репозитории нет среды для DOM-тестов — vitest
собирает только `**/*.test.ts`, jsdom и Testing Library не стоят. Правило «сначала тест»
здесь исполнить нечем. Заведено тикетом `02-dom-тесты-компонентов.md`; до него правая
полоса держится только проверкой глазами, и так и надо о ней говорить.

## Источник

Макет Syncpad, артборд `SignUp.dc.html`, блок «Value side». Конвенции `app/` против
`_pages/` и баррелей — `.claude/architecture.md` §5 и §2.
