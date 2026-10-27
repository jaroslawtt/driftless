# 03 — Отказ сервера от локальных правок: «Save as a copy» и «Discard changes» (frontend)

Type: task
Status: open
Blocked by: 02 — правит те же `document-save-provider.tsx` и `create`; по данным хватило
бы 01
Source: [ADR-0014](../../../docs/adr/0014-offline-local-copies.md), решение 6;
решение владельца 2026-10-27

## Суть

Когда соединение остановилось конечным статусом и у страницы есть локальная копия, статус
предлагает «Save as a copy» — новый документ пользователя из JSON локального Y.Doc через
`POST /documents` — и «Discard changes» вместо Reload. Какие статусы что предлагают —
таблица решения 6 ADR-0014. Страница, пересозданная с ролью viewer после понижения,
копию не применяет, но предлагает тот же выбор.

## Где в коде

Пути — от `frontend/src/_pages/document-editor/`, если не сказано иначе.

- `libs/components/save-status/save-status.tsx`:
  - `:22-43` `COLLABORATION_LABEL` — тексты остаются; рядом — что предлагает статус при
    копии (`as const satisfies Record<CollaborationFinalStatus, …>`, исчерпывающе);
  - `:151-189` `ConnectionStatus` — кнопки «Save as a copy» и «Discard changes» при
    копии; без копии — Reload, как сегодня.
- `libs/components/document-save-provider/document-save-provider.tsx` — в контекст:
  `hasLocalCopy`, `saveAsCopy()`, `discardLocalChanges()`. `saveAsCopy`: JSON из
  `yDocument.getXmlFragment(COLLABORATION_FRAGMENT_NAME)` (`yXmlFragmentToDocumentContent`),
  новый `Doc` (`documentContentToYXmlFragment`), `documentCreateAction` с новым `draftId`;
  успех — записи документа удалены. `discardLocalChanges`: записи удалены, затем
  `reloadWithoutPrompt`.
- Страница viewer'а (`access === "viewer"`) с записями `document:<id>` этого пользователя
  — читает их только чтобы показать выбор; не применяет, не пишет.
- `libs/helpers/is-collaboration-final.helper.ts` — без изменений; список статусов для
  таблицы — отсюда.
- `CLAUDE.md`: абзац «Live editing» — судьба копии при каждом конечном статусе.

## Решено при согласовании (2026-10-27)

- **Копия из JSON, не из Y.Doc как есть** (ADR-0014, решение 6). Довод: предел
  `POST /documents` (1.5 MiB base64) меньше предела комнаты (4 MiB), история удалений
  копии не нужна.
- **Reload на статусах с копией — «Discard changes»**. Довод: обычный Reload применил бы
  копию снова и получил тот же отказ.
- **`unavailable`** (ticket 404) — как `4404`/`4403`: так на деле приходят «удалён» и «нет
  доступа» при новом подключении.

## Вопросы, которые надо решить

Из «Открытых вопросов» ADR-0014 — ответы владельца до начала работы:

- название копии («Copy of <title>» или то же) и что после успеха: переход в копию или
  toast со ссылкой;
- `4422` и `4413`: проверять JSON `documentContentValidationSchema` до отправки и после
  `sanitizeDocumentContent`; если не проходит — «This copy can't be saved» только с
  Discard changes? `422` от backend — тот же текст;
- `schema-mismatch`: Save as a copy и Reload (новый код применит копию обычным путём)?

## Тесты (сначала падают)

vitest.

- `save-status` / `document-editor.test.tsx` (фейковое соединение):
  - `reloaded-elsewhere`, `trashed`, `deleted`, `unavailable`, `access-revoked`,
    `access-changed` при копии — «Save as a copy» и «Discard changes», без Reload; без
    копии — Reload, как сегодня;
  - «Save as a copy» вызывает `documentCreateAction` с состоянием, чей JSON равен JSON
    локального Y.Doc, и новым `draftId`; успех — записи удалены;
  - Y.Doc больше 1.1 MiB состояния (длинная история удалений) — копия проходит предел
    `documentCreateValidationSchema`;
  - ответ `422` — «This copy can't be saved» (или текст по ответу владельца), записи на
    месте;
  - «Discard changes» удаляет записи и вызывает `reloadWithoutPrompt`.
- `document-save-provider.test.tsx`: провайдер с ролью viewer и записью этого документа —
  ничего не применено к Y.Doc, ничего не отправлено, `hasLocalCopy` true.

## Проверка в браузере

Порт 3100, свой backend и своя база, удалить в конце; две учётные записи. Editor набирает
без сети и закрывает вкладку; владелец переносит документ в корзину. Editor открывает
документ снова: статус отказа, «Save as a copy» — новый документ editor'а с его абзацем
в списке Documents. То же с понижением до viewer: страница viewer'а без тулбара, выбор
есть, после Discard changes — чистая страница viewer'а. Перезапуск backend с потерей
комнаты (документ без `collaboration_state`): `reloaded-elsewhere`, Save as a copy.

## Критерии приёмки

- `pnpm typecheck`, `pnpm lint`, `pnpm test` зелёные, код выхода приложен.
- На каждом конечном статусе судьба копии такая, как в таблице ADR-0014, решение 6.
- Viewer никогда не отправляет правок из копии.
- `CLAUDE.md` описывает выбор после отказа.
