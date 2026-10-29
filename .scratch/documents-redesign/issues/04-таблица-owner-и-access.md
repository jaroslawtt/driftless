# 04 — Таблица «База данных»: иконки свойств, «Owner» именем, колонка «Access» (frontend)

Type: task
Status: open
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
  - `:20-22` `getEditedText` («· You») — вопрос ниже.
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
  дополнено ADR-0015, решение 5); `min-width` таблицы.
- **Сохраняет**: имя `owner` в cookie и чтение старых значений
  (`get-hidden-document-columns.helper.ts:34-38`); «Created» скрыта по умолчанию; Columns
  держит меню открытым, Space / Enter / Escape; запись cookie из браузера
  (`setHiddenDocumentColumnsCookie`), `useSyncExternalStore` и back/forward cache;
  сортировку заголовками «Name», «Created», «Last edited» / «Deleted» с `aria-sort` только у
  текущей; «Owner», «Access», «Versions» не сортируют; «Name» без ширины и не уже 160px,
  прокрутку вбок в узком окне; бейдж «Shared» после названия (вопрос ниже); выбор строк,
  «Select all» только своих, «…» только у своих; подписи Trash в колонке «Deleted».

## Решено при согласовании (2026-10-29)

- **Таблица — вариант «База данных»**: без вертикальных линий, иконки свойств в
  заголовках, владелец аватаром и именем, «You» у своего (решение владельца, 2026-10-29).
- **Access — серый текст с иконкой** (корона «Owner» приглушённо, карандаш «Can edit»,
  глаз «Can view»), **не цветные метки**: владелец счёл их чужими на экране (2026-10-29).

## Вопросы, которые надо решить

- **Бейдж «Shared» после названия в таблице.** В варианте «База данных» его нет. Владелец
  решил его 2026-10-26 (тикет unified-documents-list/03: «виден, даже когда колонка
  «Owner» скрыта»). Склоняюсь к «оставить»: «Access» тоже можно скрыть, и без бейджа
  чужая строка ничем не отличится.
- **«· You» в «Last edited» своей строки** (`documents-table-row.tsx:20-22`). Макет его
  не пишет. Склоняюсь к «убрать»: «Owner» уже говорит «You», а с ADR-0013 свой документ
  правят и участники, так что «· You» может сказать неправду о последнем авторе.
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
