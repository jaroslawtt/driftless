# 04 — Вкладки Archive и Trash на экране Documents (frontend)

Type: task
Status: claimed — 2026-10-19
Blocked by: 01, 02, 03
Source: [ADR-0011](../../../docs/adr/0011-document-archive-and-trash.md), решения 4 и 9;
решения владельца 2 и 4

## Суть

Пункт «Archive» боковой панели экрана Documents (сейчас `tab: null`, неактивная ссылка)
открывает `/?tab=archived` — архивные документы владельца. Под ним появляется «Trash» —
`/?tab=trashed`, удалённые документы с «Deleted … ago» и «Deleted forever in N days». Обе
вкладки работают как «All documents»: «Recently edited» и таблица, страницы, счётчик на
текущем пункте, свой empty state и заголовок страницы. Строка корзины открывает вид
удалённого документа из тикета 03. Действия над строками — тикет 05.

## Где в коде

- `frontend/src/_pages/documents/libs/types/types.ts` — `DocumentsTab` снова все значения
  `DocumentListScope` (тикет 01 сузил его).
- `frontend/src/_pages/documents/libs/constants/sidebar-nav.constant.ts` — `Archive` →
  `tab: DocumentListScope.ARCHIVED`, новый `{ label: "Trash", icon: "trash", tab:
  DocumentListScope.TRASHED }`; комментарий о том, что счётчик только на текущем пункте,
  остаётся верным.
- `frontend/src/_pages/documents/libs/constants/documents-tab-titles.constant.ts` —
  «Archive», «Trash» (`satisfies Record<DocumentsTab, string>` заставит).
- `frontend/src/_pages/documents/libs/helpers/get-documents-tab.helper.ts` (и его test) —
  `archived`, `trashed`; неизвестное значение по-прежнему `owned`.
- `frontend/src/packages/documents/api/get-documents.ts` (и `get-documents.test.ts`) —
  запрос списка со `scope=archived` и `scope=trashed`, ответ — схемой shared.
- `frontend/src/_pages/documents/documents.tsx` — `getDocumentList` по вкладке, заголовок
  страницы (`generateMetadata`, :143–:155) для новых вкладок.
- `frontend/src/_pages/documents/libs/helpers/get-document-list-items.helper.ts` — подпись
  строки корзины: «Deleted … ago» (`getRelativeTimeLabel`, UTC) и «Deleted forever in N
  days» от `trashedAt` + `DOCUMENT_TRASH_RETENTION_DAYS`; тип `DocumentListItem` получает
  поле для неё.
- `frontend/src/_pages/documents/libs/components/documents-empty-state/documents-empty-state.tsx`
  — «No archived documents», «Trash is empty» (и пояснение про 30 дней), без «New
  document», как у вкладки shared.
- `recent-document-row/`, `documents-table-row/`, `documents-table/` — колонка или подпись
  для корзины («Deleted» вместо «Edited»).
- `frontend/src/libs/components/icon/icon.tsx` — иконка `trash`, если тикет 03 её ещё не
  добавил.
- `CLAUDE.md`: вкладки, подписи, заголовки.

## Вопросы, которые надо решить

- «Recent» в боковой панели тоже `tab: null`; не трогать — вне эпика.
- Счётчик «Deleted forever in N days» в последний день: «today» или «in less than a day» —
  решить и записать.

## Тесты (сначала падают)

vitest.

- `get-documents-tab.helper.test.ts`: `archived`, `trashed`, повтор и неизвестное значение.
- `get-documents.test.ts`: `scope` в адресе запроса; ответ без `trashedAt` — отказ схемы.
- `documents.test.tsx`: `?tab=archived` — список с заголовком «Archive», пункт боковой панели
  `aria-current` и со счётчиком; `?tab=trashed` — подписи «Deleted … ago» и «Deleted forever
  in N days» при фиксированном `now`; пустые вкладки — свой empty state без «New document»;
  страница за последней — redirect на последнюю той же вкладки; заголовки «Archive ·
  Syncpad» и «Trash · Syncpad».

## Проверка в браузере

Порт 3100, свой backend на свободном порту и своя база, которую в конце удаляем.
Заархивировать и удалить по документу через меню редактора (тикет 03), открыть обе вкладки
в «Recently edited» и в таблице, перейти по страницам при `pageSize` по умолчанию, открыть
строку корзины — вид удалённого документа.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- Экран делает один запрос списка, как сейчас.
- `CLAUDE.md` описывает вкладки Archive и Trash.
