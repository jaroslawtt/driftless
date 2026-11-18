# Code story — export-import 01: Spike of libraries and ADR-0025: export and import of documents (docs)

Kind: pr · Epic: export-import · Ticket: 01 · PR: - · Language: en

## 1. What was wrong
The epic's spec left forks open that tickets 02-09 would otherwise decide each in its own way: the route and refusal order of the export, what a failed picture upload leaves in the text, how big a zip can be. Nobody had run the streaming zip through the Next bridge, so the limits of the chosen library were unknown. This PR is documents only: the ADR with the spike numbers, the spec section and the ticket result. No code, dependency or migration changes.
- Requirement: [What the ADR must decide](../issues/01-спайк-и-adr.md#что-должен-решить-adr)

## 2. The set export needs Bun 1.4.0 or newer
Code: `docs/adr/0025-export-import.md:373-377` · key lines: 373, 374, 375
```text
**Требование к Bun: не ниже 1.4.0** (спайк, «Находка»): до него стрим-ответ копится в памяти при
медленном клиенте и не получает `cancel`. Новая константа `EXPORT_MIN_BUN_VERSION` = `1.4.0`;
сервис выгрузки при построении сравнивает `Bun.version` и, если версия ниже, **набор**
(`selection`/`space`/`account`) отвечает 503 `export-unavailable` (в журнал один раз —
«Bun < 1.4.0 has no streaming backpressure»); одиночная выгрузка не зависит от версии (потолок
```
- What it does: records that a streamed zip is served only by Bun 1.4.0 or newer; below that the set export answers 503 `export-unavailable`.
- Why here: the spike measured the installed Bun 1.3.4 and found it keeps no backpressure and never cancels a streamed body when the client leaves; 1.4.0 does. The ticket's slice 1 asks for exactly this measurement.
- Without it: tickets 03-04 would build the export on a runtime that buffers a whole 6 GiB archive in memory for a slow client. Why the guard is a runtime check rather than a pinned version in the repository is not recorded.
- Requirement: [Slice 1, the spike](../issues/01-спайк-и-adr.md#срез-работ)
- Risks and test gaps: measured on one machine with `curl --limit-rate`, not on a real slow network. The Hono wrapper, the default `idleTimeout` of Bun and the whole `pnpm test` under Bun 1.4 were not run; the ADR hands them to ticket 04.

## 3. The placeholder text says what is true if the swap fails
Code: `docs/adr/0025-export-import.md:334-337` · key lines: 334, 335, 336
```text
**Что остаётся на месте заглушки (пункт 5 тикета).** Заглушка с самого создания читает ровно то,
что верно, если замена не состоится: **«Image not imported: <имя>»** («File not imported: <имя>»).
Спека называла «Importing image: <имя>…»: оно стало бы ложью при обрыве, а исправлять его после
обрыва нечем (комнаты нет). Ход загрузки показывает диалог импорта, не документ. Документ только
```
- What it does: decides that a placeholder for a picture reads "Image not imported: <name>" from the moment the document is created, instead of the spec's "Importing image: <name>…".
- Why here: the ticket's item 5 asks what stays in the document when the swap through the room fails; the spec's wording would be false after a dropped connection and nothing is left to correct it.
- Without it: a failed import would leave a document that says a picture is still being imported.
- Requirement: [Item 5 of what the ADR decides](../issues/01-спайк-и-adr.md#что-должен-решить-adr)
- Risks and test gaps: the spec and tickets 05, 06 and 08 still carry the old wording; the new section of the spec lists the replacement, but their own text is not edited here.

## 4. The order of refusals
Code: `docs/adr/0025-export-import.md:454-473` · key lines: 454, 470, 472
```text
**Порядок отказов** (заменяет «401, 422, 404, 429, 409, 503» тикета: 429 уходит в конец, чтобы
запрос, который не запустится, не тратил токен часа — повтор после 409 не должен сжигать десять
попыток; близко к ADR-0022 «доступ, затем ограничитель»):

1. 401 — нет сеанса (`sessionPlugin`; у route handler Next — собственный 401 без перенаправления).
2. 403 — только route handler Next: `Sec-Fetch-Site` не `same-origin` и не `none` (или заголовка
   нет), запрос к бэкенду не уходит.
3. 422 `{ message: "Invalid export query" }` — запрос не проходит `z.strictObject`
   (формат, область, id, повторный ключ, чужой ключ).
4. 404 `Document not found` / `Space not found` — любой id без доступа, чужой, несуществующий,
   кривой; для набора **весь запрос**, как у `POST /documents/move`.
5. 409 `{ code: "document-in-trash" }` — документ в корзине у его владельца в `selection` и в
   одиночной выгрузке (участнику корзина — 404, пункт 4). Порядок внутри набора: сначала любой
   404, потом 409 (как у `POST /documents/move`).
6. 409 `{ code: "export-in-progress" }` и 503 `{ code: "export-busy" }` — счётчик (пользователь,
   потом процесс); у проверки (`preflight`) только смотрят, не занимая.
7. 429 `{ message }` с `Retry-After` — ограничитель часа или минуты; токен тратится здесь, после
   занятия счётчика (отказ ограничителя освобождает его).
8. 503 `{ code: "export-unavailable" }` — набор на Bun ниже 1.4.0 (решение 6; проверяется сразу
   после 422, так как ничего не зависит от документов).
```
- What it does: fixes the order of the export's refusals, with 429 near the end and a separate 503 for an old Bun.
- Why here: the ticket's item 8 names the order as open; the ADR moves the rate-limit refusal after the in-flight counter so that a request that cannot start does not spend an hourly token.
- Without it: each of tickets 03 and 04 would pick its own order, and a retry after a 409 could burn the ten sets an hour.
- Requirement: [Item 8 of what the ADR decides](../issues/01-спайк-и-adr.md#что-должен-решить-adr)
- Risks and test gaps: no code exists yet, so nothing tests the order; ticket 09's process test is the first check. Step 8 is listed last but checked right after 422, which the list explains in one clause only.

## 5. What was deliberately not changed
No `package.json`, lockfile or `src` file changed; the spike code and its measurements stayed in a temporary folder outside the repository. ADRs 0010, 0014, 0020, 0022, 0023 and 0024 are untouched, and `HANDOFF.md` is left for the orchestrator.

## 6. How it was checked
The spike commands with their exit codes are listed in the ADR's "Результаты спайка". The repository checks (`pnpm lint && pnpm typecheck && pnpm test`, `gate fast`) are listed in the PR description.

## Check yourself
1. Why does the set export refuse on Bun 1.3.4 even though the single-document export does not?
   - Answer: the set export streams an archive of unbounded size, and 1.3.4 buffers it for a slow client and never cancels it; the single export is capped at 200 MiB of attachments. Lines: docs/adr/0025-export-import.md:373-378
2. What happens to a picture's placeholder if the upload or the swap through the room fails, and why was the wording changed from the spec's?
   - Answer: it stays as "Image not imported: <name>", because the spec's "Importing…" would be false and there is no room left to fix it. Lines: docs/adr/0025-export-import.md:334-337
