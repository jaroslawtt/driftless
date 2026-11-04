# 04 — Таблица «База данных»: иконки свойств, «Owner» именем, колонка «Access» (frontend)

Type: task
Status: done 2026-11-04T14:37Z
PR: #90
Blocked by: none — таблица не делит файлов с тикетами 01–03, кроме `CLAUDE.md`
Source: [ADR-0015](../../../docs/adr/0015-documents-screen-redesign.md), решение 5;
решение владельца 2026-10-29 (макет `../design-documents-redesign.html`, `renderT1`,
`:1289-1314`; `roleBadge` в режиме `"icon"`, `:871-889`; стили `.db`, `.role-txt` —
`:582-745`)

## Суть

Таблица (`/?view=table`) получает вид базы данных из макета: без общей рамки и заливки
заголовка, только горизонтальные линии между строками; перед каждым заголовком колонки —
иконка свойства. Колонка «Owner» — аватар и имя владельца, «You» у своего документа (без
email и роли). Роль уходит в новую колонку «Access»: «Owner» с короной приглушённым
текстом, «Can edit» с карандашом, «Can view» с глазом — серым текстом, не цветными
метками. «Access» скрывается в Columns под именем `access`; старые cookie читаются как
раньше. «Open», флажок при наведении и строка «+ New document» — тикет 05.

## Где в коде

Все пути — от `frontend/src/_pages/documents/`, если не сказано иначе.

- `frontend/src/libs/components/icon/icon.tsx` — новые пути (`aria-hidden`, как все):
  `type` (Name), `user` (Owner), `key` (Access), `hash` (Versions), `calendar` (Created),
  `crown`, `pencil`, `eye` (значения Access); `clock` (Last edited / Deleted) есть (`:47`).
  Рисунки — из макета (`IC`, `:851-869`) или lucide (`lucide-react` уже в зависимостях,
  но проект рисует свои пути в `Icon`; не смешивать).
- `libs/constants/documents-columns.constant.ts`:
  - `:9` `DOCUMENTS_COLUMNS` → `["owner", "access", "versions", "created", "edited"]`;
  - `:21-24` и `:31-39` — `ACCESS = { column: "access", label: "Access" }` у
    `DocumentListScope.ALL` сразу после `OWNER`; у Archive и Trash нет;
  - у каждой колонки — `icon` (имя `Icon`), чтобы заголовок и Columns брали одно.
- `libs/components/documents-table/documents-table.tsx`:
  - `:50-58` `COLUMN_WIDTHS`: `owner` 270 → ≈ 190 (имя без email), `access` ≈ 120;
    `tableMinWidth` (`:208-215`) считает обе;
  - `:62-63` `HEAD_CLASS` и `:315` (`bg-muted/50` строки заголовка) — без заливки; рамка
    `:308` (`overflow-hidden rounded-lg border`) уходит; прокрутка вбок остаётся у
    `Table` shadcn (`overflow-x-auto`);
  - `SortableHead` (`:90-132`) и простые заголовки — иконка перед текстом внутри кнопки;
    имя кнопки остаётся «Name», «Created», «Last edited» / «Deleted» (тесты ищут по
    нему); `aria-sort` и шеврон — как сегодня;
  - `:335-343` заголовок «Owner», рядом «Access» (не сортирует);
  - комментарий `:145-185`.
- `libs/components/documents-table-row/documents-table-row.tsx`:
  - `:101-118` «Owner»: аватар (`CollaboratorAvatars`, свой — `DARK` пользователя, чужой
    — `MEDIUM` владельца) и `ownerFullName` / «You»; `SharedByLabel` отсюда уходит.
    Email — в `title` ячейки и в скрытом тексте («Ada Lovelace, ada@example.com»), чтобы
    два однофамильца различались;
  - новая ячейка «Access»: `Icon` (`text-foreground-400`, иконкам можно) и подпись
    `DOCUMENT_ROLE_LABELS` (`libs/constants/document-role-labels.constant.ts`) — «Owner» у
    своего (новая подпись: `DocumentAccess.OWNER`, тип из `DocumentAccess`),
    `text-muted-foreground`; «Can edit» / «Can view» — `text-foreground-600`;
  - `:68` высота строки 52px → по макету (38px, вопрос ниже);
  - `:20-22` `getEditedText` («· You») — уходит (решено ниже): «Last edited» — только
    время, у своей строки и у чужой.
- `libs/types/types.ts:55-59` — роль своей строки нужна ячейке «Access»: `sharing === null`
  уже значит «Owner», нового поля не нужно.
- `libs/components/documents-columns-menu/documents-columns-menu.tsx` — флажок «Access» на
  «All documents» (из `DOCUMENTS_TAB_COLUMNS`, без своего кода); иконки в пунктах — не
  нужно.
- `libs/helpers/get-hidden-document-columns.helper.ts:13-19` — логика без изменений;
  комментарий: `access` — известное имя, старые cookie без него читаются как были.
- `libs/components/shared-by-label/` — после тикета 01 (плитка) и этого тикета проверить,
  нужен ли видимый вид «<email> · Can edit» кому-нибудь; если нет — оставить только
  аватар со скрытым текстом.
- `CLAUDE.md` — абзац Columns (`DOCUMENTS_COLUMNS`: `owner`, `access`, `versions`,
  `created`, `edited`; «Owner» 190px, «Access»), вид таблицы, «· You».

## Что тикет трогает и что обязан сохранить

- **Трогает**: вид таблицы (рамка, заголовок, высота строк); «Owner» (имя вместо
  `SharedByLabel`); новую колонку «Access» и имя `access` в cookie (ADR-0012, решение 7,
  дополнено ADR-0015, решение 5); `min-width` таблицы; «· You» в «Last edited» (уходит).
- **Сохраняет**: имя `owner` в cookie и чтение старых значений
  (`get-hidden-document-columns.helper.ts:34-38`); «Created» скрыта по умолчанию; Columns
  держит меню открытым, Space / Enter / Escape; запись cookie из браузера
  (`setHiddenDocumentColumnsCookie`), `useSyncExternalStore` и back/forward cache;
  сортировку заголовками «Name», «Created», «Last edited» / «Deleted» с `aria-sort` только у
  текущей; «Owner», «Access», «Versions» не сортируют; «Name» без ширины и не уже 160px,
  прокрутку вбок в узком окне; бейдж «Shared» после названия; выбор строк,
  «Select all» только своих, «…» только у своих; подписи Trash в колонке «Deleted».

## Решено при согласовании (2026-10-29)

- **Таблица — вариант «База данных»**: без вертикальных линий, иконки свойств в
  заголовках, владелец аватаром и именем, «You» у своего (решение владельца, 2026-10-29).
- **Access — серый текст с иконкой** (корона «Owner» приглушённо, карандаш «Can edit»,
  глаз «Can view»), **не цветные метки**: владелец счёл их чужими на экране (2026-10-29).
- **Колонка `access` добавляется, имя `owner` в cookie остаётся** (ADR-0015, решение 5;
  принято 2026-10-29 вместе с ответами владельца). Довод: неизвестное имя сбрасывает весь
  выбор, новое — старые cookie не ломает.
- **Бейдж «Shared» после названия в таблице остаётся**, хотя в варианте «База данных» его
  нет (ADR-0015, решение 6). Довод: владелец решил его 2026-10-26 (тикет
  unified-documents-list/03), а «Owner» и «Access» можно скрыть — без бейджа чужая строка
  ничем не отличится.
- **«· You» в «Last edited» своей строки уходит** (`documents-table-row.tsx:20-22`;
  ADR-0015, решение 6). Довод: «Owner» уже говорит «You», а с ADR-0013 свой документ правят
  и участники, так что «· You» мог бы назвать не того автора.

## Вопросы, которые надо решить

- **Высота строки.** Макет — 38px, сегодня 52px. Склоняюсь к 40px; на Trash колонка
  «Deleted» держит две подписи — там 52px.
- **Email владельца.** Склоняюсь к `title` ячейки и скрытому тексту (выше); видимым — нет,
  как в макете.

## Тесты (сначала падают)

vitest.

- `documents-table.test.tsx`:
  - на «All documents» заголовки по порядку: выбор, «Name», «Owner», «Access»,
    «Versions», «Last edited», действия; в каждом заголовке колонки — `svg[aria-hidden]`;
    кнопки сортировки называются как раньше;
  - своя строка: «Owner» — «You», «Access» — «Owner»; чужая (editor): «Owner» — имя
    владельца, не email; «Access» — «Can edit»; viewer — «Can view»;
  - «Last edited» своей строки — только время, без «· You» (тест `documents.test.tsx:799`
    сегодня ждёт «· You» — меняется); чужая строка — бейдж «Shared» после названия есть;
  - «Owner» и «Access» без кнопки сортировки;
  - cookie `access` скрывает «Access» в шапке и строках; cookie `owner` скрывает только
    «Owner»;
  - на Archive и Trash нет ни «Owner», ни «Access».
- `get-hidden-document-columns.helper.test.ts`: `access`, `owner,access` читаются;
  `versions,created` (старая cookie) — те же скрытые, «Access» видна.
- `documents-columns-menu.test.tsx`: флажок «Access» на «All documents», нет на Archive и
  Trash; переключение пишет `access` в cookie (`owner%2Caccess` и т. п.).
- `documents.test.tsx`: тест `:799` (колонка Owner) меняется на имя и «Access»; тест
  `:4018` (cookie `owner`) — «Access» остаётся.

## Проверка в браузере

Порт 3100 (адрес `127.0.0.1`), свой backend и своя база, удалить в конце; две учётные
записи, документы с ролями editor и viewer у второй. Под второй: «Owner» — имя владельца,
наведение — email в подсказке; «Access» — корона / карандаш / глаз серым; скрыть
«Access», перезагрузить — скрыта, «Owner» на месте; cookie из прошлой версии
(`versions`) — работает. Окно 1024px — таблица прокручивается вбок, «Name» не уже 160px.
VoiceOver: заголовок колонки читается без иконки («Access, column»), ячейка «Can edit».

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Во frontend нет цветных классов у роли (`grep` по `documents-table-row`: нет
  `presence-`, `highlight-`, hex).
- Старая cookie без `access` читается как раньше (тест).
- `CLAUDE.md` описывает «Owner», «Access» и `DOCUMENTS_COLUMNS` с `access`.

## Результат

- Таблица (`/?view=table`) стала видом «База данных»: рамка вокруг таблицы
  (`overflow-hidden rounded-lg border`) и заливка строки заголовка (`bg-muted/50`) убраны,
  остались линии между строками (`border-muted`) и прокрутка вбок у `Table` shadcn.
  Перед названием каждой колонки — иконка свойства (`Icon`, `aria-hidden`; в кнопке
  сортировки тоже, поэтому имя кнопки прежнее: «Name», «Created», «Last edited» / «Deleted»).
  Иконки: `DOCUMENTS_COLUMN_ICONS` (`documents-columns.constant.ts`) — `user`, `key`, `hash`,
  `calendar`, `clock`; у «Name» своя, `type`. В `Icon` добавлены `type`, `user`, `key`, `hash`,
  `calendar`, `crown`, `pencil`, `eye` (пути макета; `calendar` — по lucide, в макете его
  нет); экспортирован тип `IconName`.
- «Owner» — аватар и полное имя владельца, «You» у своего. Email — только в `title` ячейки и в
  скрытом тексте «Ada Lovelace, ada@example.com» (видимая часть `aria-hidden`), как решено
  при постановке. «Access» (только «All documents», сразу после «Owner», 120px, не сортирует):
  иконка (`foreground-400`) и подпись; «Owner» с короной — `text-muted-foreground`, «Can edit»
  с карандашом и «Can view» с глазом — `text-foreground-600`; цветных классов нет
  (`DOCUMENT_ACCESS_LABELS`, `DOCUMENT_ACCESS_ICONS`, новый файл
  `document-access.constant.ts`; роль своей строки — `DocumentAccess.OWNER` при
  `sharing === null`, нового поля в типе нет). «Owner» 270 → 190px; `min-width` считает обе.
- `DOCUMENTS_COLUMNS` = `owner`, `access`, `versions`, `created`, `edited`. Имя `owner` не
  менялось; `getHiddenDocumentColumns` не менялся (только комментарий): cookie без `access`
  (`versions,created`, `owner`) читаются как раньше и «Access» остаётся видимой;
  `shared-by` по-прежнему неизвестно. Меню Columns берёт «Access» из
  `DOCUMENTS_TAB_COLUMNS`, своего кода нет; на Archive и Trash колонок «Owner» и «Access» нет.
- Высота строки: 40px (макет 38px), на Trash — 52px (две подписи в «Deleted»). «· You» в
  «Last edited» убран у своей строки; у чужой его не было. Бейдж «Shared» после названия
  остался; выбор строк, «Select all» только своих, «…» только у своих, подписи Trash не тронуты.
- `SharedByLabel` после тикета нужен только плитке и полосе «Recent»: видимый вид
  «<email> · роль» (`variant="full"`, `isOnSelectedRow`) удалён вместе с его тестами; осталась
  форма из аватара с `title` и скрытым текстом. Вызовы плитки и полосы потеряли
  `variant="avatar"`.
- Тесты (vitest), сначала красные (36 упавших в первом прогоне, коммит `test(documents): red
  tests…`, страничные тоже написаны до реализации): `documents-table.test.tsx` (порядок
  заголовков, `svg[aria-hidden]` в каждом, одинаковые имена кнопок, разные иконки, «You» и
  «Owner» у своей, имя владельца без email у editor и viewer, `title` и скрытый текст с email,
  «Can edit» / «Can view», иконка и класс цвета, нет `presence-` / `highlight-` / hex, «Last
  edited» без «· You», бейдж «Shared» при скрытых колонках, cookie `access`, `owner`,
  старая `versions,created`, нет «Owner» и «Access» на Archive и Trash, `min-width`, нет рамки
  и заливки, 40px и 52px на Trash), `get-hidden-document-columns.helper.test.ts`,
  `documents-columns-menu.test.tsx` (флажок «Access», cookie `access%2Ccreated`), `documents.test.tsx`
  (колонки, «· You» в таблицах, cookie), `shared-by-label.test.tsx`. Тест «шеврон на
  сортируемой колонке» теперь ждёт две иконки (свойство и шеврон).
- Диверсии, все краснят тесты (14 из 14): «Access» вынута из вкладки All; `access` вынут из
  `DOCUMENTS_COLUMNS`; `owner` вынут оттуда же; «Me» вместо «You»; email вместо имени;
  Trash 40px; все строки 52px; нет `title` у «Owner»; другая подпись у владельца; «Owner»
  не приглушена; `shared-by` известно; «· You» вернулся; `access` без ширины в `min-width`;
  у кнопки сортировки нет иконки; ещё заливка заголовка (`bg-muted/50`) краснит тест «без рамки и заливки».
- Проверено в браузере (Playwright, Chromium, 127.0.0.1:3100, свой backend :3101, своя база
  `driftless_d04`, удалена): Боб — свой документ, документы Ады (editor, viewer) и
  «Other Ada view doc» второй Ады с тем же именем. 1280px: колонки по порядку, `Name` 317px, строки 40px,
  «Owner» «Ada Lovelace», «Access» «Owner» / «Can view» / «Can edit», страница не
  прокручивается; на 1024, 768 и 375px таблица держит `min-width` 811px (931px со всеми
  колонками), прокручивается внутри контейнера (712, 456, 63px), `Name` ровно 160px.
  `title` ячейки у двух Ад разный (`ada@example.com` и `ada.other@example.com`). Columns:
  снять «Access» → cookie `access%2Ccreated`, после перезагрузки скрыта, «Owner» на месте;
  cookie `versions` — скрыта «Versions», «Access» видна; `owner` — скрыта только «Owner»;
  `shared-by` — по умолчанию. Под Адой (владелец) в «Access» везде «Owner». На Trash строка
  52px, колонок «Owner» и «Access» нет. Рамки и заливки нет (`border-top-width` 0px,
  фон строки заголовка прозрачный).
- Не проверено: VoiceOver (чтение «Access, column» и «Can edit» проверено только
  деревом доступности в vitest), Firefox и Safari. Окно 375px: колонка 63px из-за боковой
  панели 248px — известный долг, не чинил. Кольцо фокуса и «…» 24×24 — тоже долг.
- Раунд ревью PR #90: `title` с email перенесён с `<td>` на видимую `aria-hidden`-часть «Owner» (screen reader читал email дважды); контраст «Owner» в «Access» — `muted-foreground` 4.73:1 на белом и 4.53:1 на `row-selected` (комментарий и `access-contrast.test.ts`, оба ≥ 4.5); тесты стали строже: нет `border*` / `rounded*` / `bg-muted*` у таблицы и `th`, тон аватара владельца (`bg-avatar-medium`) и своего (`bg-primary`), палитровые классы Tailwind и `text-foreground-400` иконки Access, два владельца с одним именем и разными email, тест высоты назван как проверка класса; диверсии по каждому пункту краснят тесты.
