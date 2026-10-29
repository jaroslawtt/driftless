# 03 — Отказ сервера от локальных правок: «Save as a copy» (frontend)

Type: task
Status: done 2026-10-29T02:02Z
PR: #81
Blocked by: 02 — правит те же `document-save-provider.tsx` и `save-status.tsx`; по данным
хватило бы 01 (Discard changes и `hasLocalCopy` — оттуда)
Source: [ADR-0014](../../../docs/adr/0014-offline-local-copies.md), решение 6;
решения владельца 2026-10-27

## Суть

Когда соединение остановилось конечным статусом и у страницы есть локальная копия, статус
рядом с «Discard changes» (тикет 01) предлагает «Save as a copy»: новый документ
пользователя «Copy of <title>» из копии, собранной в отдельном Y.Doc из записей, очищенной
и проверенной как в `POST /documents`, — и сразу открывает его. Не принять копию —
«This copy can't be saved.» и только Discard changes. Какие статусы что предлагают —
таблица решения 6 ADR-0014. Страница, пересозданная с ролью viewer после понижения,
копию не применяет, но предлагает тот же выбор.

## Где в коде

Пути — от `frontend/src/_pages/document-editor/`, если не сказано иначе.

- `libs/components/save-status/save-status.tsx`:
  - `:22-43` `COLLABORATION_LABEL` — тексты остаются; рядом — что предлагает статус при
    копии (`as const satisfies Record<CollaborationFinalStatus, …>`, исчерпывающе, по
    таблице ADR-0014);
  - `:151-189` `ConnectionStatus` — кнопка «Save as a copy»; «This copy can't be saved.»
    после отказа.
- Новый helper `libs/helpers/build-document-copy.helper.ts` (чистый): записи → отдельный
  `Doc` (`base` и `updates`) → JSON (`yXmlFragmentToDocumentContent`) → «Copy of » к
  заголовку, который читает `getDocumentTitle` (нет заголовка — первым блоком заголовок
  «Copy of Untitled») → `sanitizeDocumentContent` → `repairDocumentContent` → новый `Doc`
  (`documentContentToYXmlFragment`) → `checkYjsDocument` → состояние base64 и
  `documentCreateValidationSchema`; `null`, если не прошло.
- `libs/components/document-save-provider/document-save-provider.tsx` — в контекст
  `saveAsCopy()`: helper, `documentCreateAction` с новым `draftId` (`createDraftKey`);
  успех — записи удалены, как в `discardLocalChanges`, и `router.push(getDocumentPath(id))`;
  `null`, `413`, `422` — статус «This copy can't be saved.»; `error` — «Couldn't save» и
  повтор.
- Страница viewer'а (`access === "viewer"`) с записями `document:<id>` этого пользователя
  — читает их только для выбора; не применяет к Y.Doc страницы, не пишет.
- `libs/helpers/is-collaboration-final.helper.ts` — без изменений; список статусов для
  таблицы — отсюда.
- `CLAUDE.md`: абзац «Live editing» — выбор при каждом конечном статусе, Save as a copy.

## Решено при согласовании (2026-10-27)

- **Копия — в отдельном Y.Doc из `base` и `updates` записей** (ADR-0014, решения 2 и 6, по
  ревью). Довод: Y.Doc страницы после `unavailable` или `reloaded-elsewhere` ничего не
  получил от комнаты, а у viewer'а копии в нём нет вовсе. С Y.Doc комнаты не сливается:
  при пересобранной комнате это удвоило бы текст.
- **Копия из JSON, не из Y.Doc как есть**. Довод: предел `POST /documents` (1.5 MiB
  base64) меньше предела комнаты (4 MiB), история удалений копии не нужна.
- **«Copy of <title>» и сразу открыть** (решение владельца 2026-10-27).
- **`4422` и `4413`: очистка `sanitizeDocumentContent` и проверки `POST /documents` на
  frontend; не прошло — сказать и предложить Discard changes** (решение владельца
  2026-10-27). `4422` ожидаем и после падения backend (ADR-0014, решение 6).
- **`unavailable`** (ticket 404) — как `4404`/`4403`.
- **Страница 404 документа** при копии `document:<id>` вошедшего пользователя
  предлагает «Save as a copy» и «Discard changes» (клиентский компонент читает store)
  (ADR-0014, «Решено при согласовании», «Брошенные копии»).
- **Баннер корзины** (`TrashedDocumentBanner`) при копии предлагает ещё «Save as a copy»;
  без выбора копия ждёт Restore и уходит сама.
- **Копия с другой `schemaVersion`** не применяется: сразу «Save as a copy» и «Discard
  changes».
- **`content-error`**: Reload отправляет копию снова.

## Вопросы, которые надо решить

- Текст ошибки, если `documentCreateAction` копии ответил `error` (сеть): предлагаю
  «Couldn't save the copy» с повтором той же кнопкой; ключ `draftId` тот же, так что
  повтор не создаст двух копий.

## Тесты (сначала падают)

vitest, `fake-indexeddb`.

- `build-document-copy.helper.test.ts`:
  - заголовок «Plan» — «Copy of Plan»; без заголовка — первый блок «Copy of Untitled»;
  - метка `code` с другой меткой (её отвергает схема) — после очистки копия проходит;
  - содержимое, которое не проходит и после очистки, — `null`;
  - Y.Doc с длинной историей удалений больше 1.1 MiB состояния — копия проходит
    `documentCreateValidationSchema`.
- `document-save-provider.test.tsx`:
  - **после перезагрузки и `unavailable`** (ticket 404, комната ничего не прислала) копия
    содержит набранный абзац и текст, который был до него;
  - после `reloaded-elsewhere` — то же, текст не удвоен;
  - провайдер с ролью viewer и записью этого документа — ничего не применено к Y.Doc
    страницы, ничего не отправлено, `hasLocalCopy` true, копия содержит абзац (тест
    «viewer: ни записи, ни чтения» из 01 меняется на этот);
  - успех — записи удалены, `router.push` в копию.
- `save-status` / `document-editor.test.tsx` (фейковое соединение): каждый статус таблицы
  при копии — свои кнопки; `422` на копию — «This copy can't be saved.» и только Discard
  changes, записи на месте.

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце; две учётные записи. Editor набирает
без сети и закрывает вкладку; владелец переносит документ в корзину. Editor открывает
документ снова: статус отказа, «Save as a copy» — открыт «Copy of <title>» с его абзацем,
в списке Documents он есть. То же с понижением до viewer: страница viewer'а без тулбара,
выбор есть. Перезапуск backend с потерей несохранённого: `4422` или `reloaded-elsewhere`,
Save as a copy.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- На каждом конечном статусе выбор такой, как в таблице ADR-0014, решение 6.
- Копия после перезагрузки без комнаты не пуста.
- Viewer никогда не отправляет правок из копии в комнату.
- Страница 404 документа, баннер корзины и копия с другой `schemaVersion` предлагают
  выбор, как в «Решено при согласовании».
- `CLAUDE.md` описывает выбор после отказа.

## Результат

- PR #81 (влит владельцем до конца ревью) и исправления по ревью — PR #82. Подробности —
  в описаниях PR.
- `buildDocumentCopy`: записи → отдельный Y.Doc → JSON → `repairDocumentContent` → схема →
  `sanitizeDocumentContent` → «Copy of » к заголовку `getDocumentTitle` (нет или пуст —
  «Copy of Untitled») → новый Y.Doc → `checkYjsDocument` и `documentCreateValidationSchema`.
- У writer'а: `keep` (держать без применения), `collect` (`found` / `none` / `unavailable`),
  `discard(records)` (только собранное, при неизменном `revision`). `useSaveAsCopy`: свой
  `draftId` копии; сбор ждёт не дольше 1.5 s; успех — `router.push` сразу и только на ещё
  открытой странице; 413/422 и локальный отказ — «This copy can't be saved.» и только
  Discard; сеть, `not-sent` и молчащий IndexedDB — «Couldn't save the copy» и повтор тем же
  `draftId`.
- Выбор по конечным статусам — `COPY_ACTIONS` по таблице решения 6. Reload, кроме того,
  остаётся на `schema-mismatch` и на `trashed` у владельца («Уточнение 2026-10-27»). Страница
  viewer'а и баннер корзины держат записи и предлагают Save as a copy; в баннере Restore и
  Delete forever недоступны, пока копия сохраняется. Копия другой версии схемы — без
  соединения, сразу выбор. 404 документа (`not-found.tsx`) — `AbandonedLocalCopy`.
- ADR-0014: «Уточнение 2026-10-29» — три исхода сбора, сроки, уход со страницы. Брошенные
  копии черновика вынесены в тикет 06.
- Проверки: `pnpm lint && pnpm typecheck && pnpm test` — 0; gate `[gate] green (fast)`;
  тесты провайдера, хука, хранилища и 404 — по 10 прогонов подряд без падений. Chromium
  (PR #81): 404 после корзины, viewer после понижения, перезапуск backend
  (`reloaded-elsewhere`) — копия открыта с набранным абзацем, текст не удвоен.
- Не проверено в браузере: исправления PR #82; Safari, Firefox.
