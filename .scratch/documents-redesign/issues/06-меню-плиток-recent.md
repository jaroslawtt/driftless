# 06 — Меню «…» у плиток полосы «Recent» (frontend)

Type: task
Status: done 2026-11-18T15:42Z
PR: #214
Blocked by: 03
Source: [ADR-0015](../../../docs/adr/0015-documents-screen-redesign.md), решение 3; решение
владельца 2026-11-18 (меняет «У плиток полосы нет «…»» того же решения)

## Суть

Плитки полосы «Recent» на экране Documents (`RecentStrip`,
`frontend/src/_pages/documents/libs/components/recent-strip/`) сейчас без кнопки «…»: решение 3
ADR-0015 оставило меню только у той же плитки в группе ниже, чтобы на один документ не было двух
остановок Tab. Владелец 2026-11-18 решил иначе: у своих документов в полосе тоже есть «…» с теми
же действиями, что у плитки в группе (`DocumentRowMenu`: Archive, Move to Trash, Move to…, по
`DOCUMENTS_TAB_ACTIONS` вкладки «All documents»). У чужого (shared) документа меню нет, как в
группе.

## Где в коде

- `frontend/src/_pages/documents/libs/components/recent-strip/` — плитка полосы.
- `frontend/src/_pages/documents/libs/components/document-tile/` — образец: «…» `absolute top-2
  right-2` с рамкой, видна при наведении, фокусе клавиатуры, открытом меню и всегда на
  устройствах без `hover`; кнопка — сосед ссылки над её `::after`, не внутри `<a>`; ряд
  оставляет место, чтобы кнопка не закрывала название.
- `DocumentRowMenu`, `DocumentActionsProvider` (блокировка экрана на время запроса, Undo,
  возврат фокуса на `h1` после действия) — без изменений, только переиспользовать.
- `docs/adr/0015-documents-screen-redesign.md` — дописать в конец датированное «Уточнение
  2026-11-18» к решению 3 (сам текст решения не переписывать).
- `CLAUDE.md`, абзац «The "Recent" strip»: «A tile has no "…"» заменить.

## Тесты (сначала падают)

- `recent-strip.test.tsx`: своя плитка полосы имеет кнопку «More options for <title>», чужая — нет;
  пункт меню вызывает то же действие провайдера, что плитка группы.
- Название плитки по-прежнему единственная ссылка и её имя — только название.

## Критерии приёмки

- [x] У своей плитки полосы «Recent» есть «…» с действиями вкладки «All documents»; у чужой нет.
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/_pages/documents/libs/components/recent-strip/recent-strip.test.tsx frontend/src/_pages/documents/documents.test.tsx` exit 0 · mac - · b79111bcef43d0f5796845cd9973f03c70f4552e
- [x] Действие из меню полосы ведёт себя как из группы: тост, Undo, блокировка экрана, фокус на
      `h1` после.
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/_pages/documents/libs/components/recent-strip/recent-strip.test.tsx frontend/src/_pages/documents/documents.test.tsx` exit 0 · mac - · b79111bcef43d0f5796845cd9973f03c70f4552e
- [x] Кнопка не закрывает название и не растягивает плитку 168px; на устройствах без наведения
      видна всегда.
  - evidence: test-run pass · `pnpm exec vitest run frontend/src/_pages/documents/libs/components/recent-strip/recent-strip.test.tsx frontend/src/_pages/documents/documents.test.tsx` exit 0 · mac - · b79111bcef43d0f5796845cd9973f03c70f4552e
- [x] `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные; `CLAUDE.md` и уточнение ADR-0015
      описывают меню полосы.
  - evidence: gate pass · `gate fast` exit 0 · mac - · b79111bcef43d0f5796845cd9973f03c70f4552e

## Результат

**Сделано.** `RecentStrip` получил свойство `tab` (от `RecentDocuments`) и рисует у плитки
своего документа тот же `DocumentRowMenu`, что плитка группы; `DocumentRowMenu` и
`DocumentActionsProvider` не менялись. У чужой плитки меню нет.

**Решено по ходу (мелкие развилки, решение исполнителя).**

- Место кнопки в плитке 168px: правый верхний угол плитки, на цветной полосе 52px
  (`absolute top-2 right-2`, 8px + 24px), с рамкой и полупрозрачным белым фоном, как у плитки
  группы. Название лежит ниже полосы, поэтому строке названия не нужен отступ под кнопку
  (у плитки группы он 18px): название остаётся во всю ширину, плитка не шире и не выше.
- Кнопка — последний ребёнок `li`, после ссылки в порядке документа. Первый вариант (кнопка
  внутри полосы, то есть до ссылки) проверка в браузере отвергла: Tab с названия «Strip
  document 8» уходил на «…» следующей плитки, а «…» своей плитки стояла до её названия.
  Теперь порядок Tab: название, его «…», следующее название.
- Видимость — те же классы, что у плитки группы: `opacity-0`, при наведении на плитку, при
  `focus-visible`, при открытом меню (`data-[state=open]` в самом `DocumentRowMenu`) и всегда
  при `hover: none`.

**Тесты.** `recent-strip.test.tsx` (провайдер подменён шпионами): у своей плитки кнопка
«More options for Plan» вне ссылки, пункты «Move to…», «Archive», «Move to Trash»; у чужой
кнопки нет; название — единственная ссылка плитки и её имя; классы видимости; кнопка после
ссылки и прямой ребёнок плитки; «Move to Trash» и «Archive» из полосы зовут `runAction` с теми
же `action` и документом, что из плитки группы; «Move to…» зовёт `openMove`; пока действие
экрана идёт (`isPending`), кнопка полосы `aria-disabled` и меню не открывается. До правки 5 из
этих тестов падали. `documents.test.tsx`: тест «в полосе нет кнопок «…»» заменён на «у своих
плиток полосы шесть «…», в группе по-прежнему 12»; новый тест — Move to Trash из меню полосы:
тот же запрос `documentsTrashAction([id], "/")`, `router.refresh`, тост «Moved to Trash» на
8 с с Undo, фокус на `h1`, Undo зовёт `documentsRestoreAction` и тост «Document restored».
Помощник `getRowMenuButton` и счёт кнопок в «меню строки {}» теперь берут кнопки вне полосы:
у первых шести документов кнопок две.

**Проверка в браузере** (headless Chromium, Playwright; свои серверы 127.0.0.1:3200 `next dev`
и 3201 на `driftless_test`; одноразовый пользователь с 8 документами, удалён в конце вместе с
документами):

- `1-strip-no-hover.png` — полоса из шести плиток, «…» не видно (`opacity` 0).
- `2-strip-hover.png` — при наведении на первую плитку «…» в правом верхнем углу полосы цвета,
  над буквой и названием; плитка 168×135.5 px, как до правки; кнопка 24×24 в точке (415,142),
  ссылка названия с y=208 — не пересекаются.
- `3-menu-open.png` — клик мышью по «…» открывает меню «Move to…», «Archive», «Move to Trash»;
  адрес остался `/` (клик не дошёл до ссылки плитки).
- `4-trashed-toast.png` — после «Move to Trash» документ ушёл из полосы и из группы, счёт
  «7 documents», тост «Moved to Trash» с Undo; фокус на `h1#documents-heading` — так же, как
  после того же действия из плитки группы (сравнено в том же прогоне).
- `5-after-undo.png` — после Undo документ снова первым в полосе, «8 documents», тост
  «Document restored».
- `6-no-hover-device.png` — при `hover: none` «…» видны у всех своих плиток полосы и группы
  без наведения (`opacity` 1).
- `7-keyboard-focus.png` — Tab с названия первой плитки ведёт на её собственную «…»
  («More options for Strip document 8»), кнопка видна с кольцом фокуса.

Не проверено: Firefox, Safari, VoiceOver (как и для остального эпика).
