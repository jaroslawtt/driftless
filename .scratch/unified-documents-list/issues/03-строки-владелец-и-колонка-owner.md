# 03 — Строка чужого документа: аватар владельца, роль, колонка «Owner» (frontend)

Type: task
Status: done 2026-10-26T20:10Z
PR: #71
Blocked by: 02 — нужен `sharing` с именем владельца в каждой строке и вкладка без «Shared
with me»
Source: [ADR-0013](../../../docs/adr/0013-unified-documents-list.md), решение 4;
решение владельца 2026-10-26

## Суть

Строка общего документа на «All documents» выглядит так, как решил владелец: аватар
владельца (инициалы из `owner.fullName`) и «<email> · Can view» / «Can edit» в виде
`SharedByLabel`. В карточном виде («Recently edited») аватар стоит перед `SharedByLabel`
на месте аватара пользователя. В таблице колонка «Shared by» становится колонкой «Owner»:
своя строка — аватар пользователя и «You», чужая — аватар владельца и `SharedByLabel`.
Имя колонки в cookie `documents-hidden-columns` — `owner` вместо `shared-by`. У названия
чужого документа, в карточке и в строке таблицы, — бейдж «Shared», как в макете. Меню «…»
и выбор строк — тикет 04.

## Где в коде

Все пути — от `frontend/src/_pages/documents/`, если не сказано иначе.

- `libs/components/shared-by-label/shared-by-label.tsx` — компонент остаётся; рядом (или в
  нём, по свойству) аватар владельца через `CollaboratorAvatars`
  (`frontend/src/libs/components/collaborator-avatars/`) и `getNameParts`
  (`frontend/src/libs/helpers/`). Скрытый текст для screen reader `:22` называет и
  владельца по имени — решить текст (вопрос ниже).
- `libs/components/recent-document-row/recent-document-row.tsx:50-62` — чужая строка:
  аватар владельца и `SharedByLabel` (ширина `w-[220px]` пересчитать, чтобы аватар не
  сдвигал время правки); комментарий `:15-25` (про «нет имени владельца для аватара» и
  про бейдж «Shared»).
- Бейдж «Shared» (решение владельца ниже): новый компонент `SharedBadge` в
  `libs/components/shared-badge/` — тот же вид, что `ArchivedBadge`
  (`frontend/src/_pages/document-editor/libs/components/archived-badge/archived-badge.tsx:16-18`:
  `span` с `inline-flex h-5 shrink-0 items-center rounded-md border px-[7px] text-[11px]
text-foreground-600`). Это и есть бейдж макета: `.scratch/documents/design-documents.dc.html:145`
  и `design-documents-table.dc.html:217` — высота 20px, отступ 7px, радиус 6px, рамка
  `#E4E4E7`, 11px, `#52525B`. shadcn `Badge` (`frontend/src/libs/components/ui/badge.tsx`) не
  брать: вид другой, а `ArchivedBadge` уже повторяет макет. Если общий вид двух бейджей
  выносится в один компонент, `ArchivedBadge` переходит на него в этом же тикете.
  - Карточка: `libs/components/recent-document-row/recent-document-row.tsx:73` — сразу
    после ссылки-названия, вне `<a>`. Название и бейдж делят колонку `w-[210px]`: название
    обрезается (`truncate`), бейдж нет (`shrink-0`), отрывок справа не сдвигается.
  - Таблица: `libs/components/documents-table-row/documents-table-row.tsx:72` — после
    ссылки-названия, в той же ячейке «Name», вне `<a>`, с отступом `gap-2.5` ячейки;
    название обрезается, бейдж нет.
- `libs/constants/documents-columns.constant.ts:9-14` — `shared-by` → `owner`; `:30-48`
  `DOCUMENTS_TAB_COLUMNS`: «Owner» у `owned` (первой после «Name»), у `archived` и
  `trashed` нет.
- `libs/components/documents-table/documents-table.tsx:46-54` — ширина `owner`
  (сегодня `"shared-by": 240`); `:311-318` заголовок «Owner»; комментарии `:40-45`,
  `:148-170`.
- `libs/components/documents-table-row/documents-table-row.tsx:83-89` — ячейка «Owner»:
  своя строка — аватар пользователя и «You», чужая — аватар владельца и `SharedByLabel`.
  Аватар пользователя таблице сегодня не передаётся (карточкам — да, `documents.tsx:187`
  `owner={{ initials, tone: AvatarTone.DARK }}`): прокинуть так же.
- `libs/components/documents-columns-menu/documents-columns-menu.tsx:23` — комментарий;
  флажок «Owner» на «All documents».
- `libs/helpers/get-hidden-document-columns.helper.ts:13-40` — логика без изменений; старое
  `shared-by` теперь неизвестное имя.
- `CLAUDE.md`: Columns (`DOCUMENTS_COLUMNS`, «Shared by» → «Owner»), вид строк.

## Решено при согласовании (2026-10-26)

- **Своя строка в «Owner» — аватар пользователя и «You».** Довод: «You» уже стоит в «Last
  edited» своей строки (`documents-table-row.tsx:18-20`), одно слово для одного смысла.
- **Аватар владельца — тон `AvatarTone.MEDIUM`, пользователя — `DARK`**, как сегодня у
  карточки. Довод: свой и чужой аватар различаются и без чтения текста; макет выбирает тон
  на аватар, а не на человека (`frontend/src/libs/enums/avatar-tone.enum.ts:1-3`).
- **«Owner» не сортирует**, как не сортировала «Shared by». Довод: сортировки по владельцу
  нет на backend (ADR-0012, решение 3), и владелец её не просил.
- **Старая cookie с `shared-by`** читается как неизвестное имя, то есть целиком как
  значение по умолчанию (скрыта только «Created»;
  `get-hidden-document-columns.helper.ts:32-36`): один раз сбрасывается и остальной выбор
  пользователя. Довод: production нет, cookie — удобство без данных; псевдоним
  `shared-by` → `owner` пришлось бы потом удалять.
- **«Owner» видна по умолчанию.** Довод: смешанный список без неё не говорит, чей документ.
- **Бейдж «Shared» у названия чужого документа — в карточке и в строке таблицы** (решение
  владельца, 2026-10-26; моё предложение было «без бейджа»). Довод: так в макете
  (`design-documents.dc.html:145`, `design-documents-table.dc.html:217`), и бейдж виден,
  даже когда колонка «Owner» скрыта. Вид — как `ArchivedBadge`, текст «Shared». Бейдж стоит
  вне ссылки: её accessible name остаётся названием документа, и «More options for
  <title>» (тикет 04) с ним согласно. Screen reader читает бейдж как обычный текст «Shared»
  после названия; `aria-hidden` у бейджа нет, роли нет. Своя строка бейджа не имеет.

## Вопросы, которые надо решить

- **Текст для screen reader** у чужой строки: «Shared by Ada Lovelace, ada@example.com, Can
  edit» или как сегодня «ada@example.com, Can edit». Склоняюсь к первому: аватар
  `aria-hidden`, имя иначе не прозвучит.
- **Ширина «Owner»**: 240px, как «Shared by», или больше на аватар (≈ 264px). Решает
  реализация по макету; узкое окно — прокрутка вбок, как в ADR-0012, «Уточнение
  2026-10-21 (Columns)».

## Решения

- **Текст для screen reader у чужой строки — «Shared by Ada Lovelace, ada@example.com, Can
  edit»**, в карточке и в ячейке «Owner» одинаково. Довод: аватар `aria-hidden`, иначе имя
  владельца не прозвучит; в карточке нет заголовка колонки, и «Shared by» говорит, чей это
  email. Цена: в критерии «нет «Shared by» во frontend» остаются эта фраза и папка
  `shared-by-label/` (компонент остаётся по «Где в коде»); колонки и имени cookie
  `shared-by` во frontend нет.
- **Аватар — внутри `SharedByLabel`** (обе его точки рисуют аватар), с `isOnSelectedRow`,
  чтобы кольцо аватара в выбранной строке таблицы было цвета строки, как у своего «You».
- **Ширина «Owner» — 270px**: 240px прежней «Shared by» под email и роль, плюс аватар 22px и
  отступ 8px. Подпись в карточке — 250px (220 + 30) по той же причине; время правки стоит на
  месте, `justify-end` держит подпись у времени, как аватар своей строки.
- **`SharedBadge` — свой компонент** в `libs/components/shared-badge/` с классами
  `ArchivedBadge`; общий компонент не выносился: два `span` с одной строкой классов на двух
  страницах, а `ArchivedBadge` читает контекст редактора.
- **Карточка: название и бейдж в одной обёртке `w-[210px]` у каждой строки**, своей тоже;
  ссылка `min-w-0 truncate`, бейдж `shrink-0`. `::after` ссылки по-прежнему растягивается на
  всю строку (обёртка не `relative`).
- **Узкое окно (1024px)**: таблица прокручивается вбок (ширина контейнера 710px, таблицы
  771px). «Name» держит 160px вместе с бейджем, поэтому название общего документа видно
  коротко (≈58px текста). `NAME_MIN_WIDTH` не менялся: это правило ADR-0012 («Уточнение
  2026-10-21 (Columns)»).

## Тесты (сначала падают)

vitest.

- `documents-table.test.tsx`: вернуть для колонки «Owner» тесты, которые тикет 02 удалил
  вместе с «Shared by» (PR #70): «Shared by не сортируется» — у «Owner» нет кнопки
  сортировки; «Shared by скрывается; без cookie видна» — «Owner» видна без cookie, скрыта
  cookie `owner`, ячейки строк идут без неё.

- `get-hidden-document-columns.helper.test.ts`: `owner` читается; `shared-by` и
  `shared-by,versions` — значение по умолчанию.
- `documents-table.test.tsx`: на «All documents» заголовок «Owner»; своя строка — «You»,
  чужая — инициалы владельца, email и роль; скрытая «Owner» не рисуется ни в шапке, ни в
  строках; на Archive и Trash колонки нет.
- `documents-columns-menu.test.tsx`: флажок «Owner» на «All documents», нет на Archive и
  Trash; переключение пишет `owner` в cookie.
- `documents.test.tsx`: карточка чужого документа — инициалы владельца и «<email> · Can
  view»; своя — инициалы пользователя.
- Бейдж «Shared» (`documents.test.tsx` для карточек, `documents-table.test.tsx` для
  таблицы): у чужой строки текст «Shared» есть рядом с названием, у своей нет; бейдж не
  внутри ссылки — `getByRole("link", { name: <title> })` находит ссылку с именем ровно
  названия; бейдж есть и при скрытой колонке «Owner».

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце; две свои тестовые учётные записи,
одна расшарила другой документ с ролью editor. Под второй: карточка и строка таблицы
общего документа — аватар с инициалами владельца, email, «Can edit»; своя строка —
«You»; скрыть «Owner», перезагрузить — скрыта; cookie с `shared-by` вручную — колонки по
умолчанию; ширина 1024px — таблица прокручивается вбок, а не обрезается; screen reader
(VoiceOver) читает строку целиком.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Во frontend нет `shared-by` и «Shared by» (`grep`), кроме тестов на старую cookie.
- У чужой строки в карточке и в таблице — бейдж «Shared» вида `ArchivedBadge`, вне ссылки;
  длинное название обрезается, бейдж виден целиком (проверка в браузере на 1024px).
- `CLAUDE.md` описывает «Owner» и cookie с именем `owner`.
