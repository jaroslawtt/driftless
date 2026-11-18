# Code story — export-import 01: Spike of libraries and ADR-0025: export and import of documents (docs)

Kind: pr · Epic: export-import · Ticket: 01 · PR: - · Language: en

## 1. What was wrong

The epic's spec left forks open that tickets 02-09 would otherwise decide each in its own way: the route and refusal order of the export, what a failed picture upload leaves in the text, how big a zip can be. Nobody had run the streaming zip through the Next bridge, so the limits of the chosen library were unknown. This PR is documents only: the ADR with the spike numbers, the spec section and the ticket result. No code, dependency or migration changes.

- Requirement: [What the ADR must decide](../issues/01-спайк-и-adr.md#что-должен-решить-adr)

## 2. The set export needs Bun 1.4.0 or newer

Code: `docs/adr/0025-export-import.md:424-428` · key lines: 424, 426, 427

```text
- Проверка — в **новом `DocumentExportService`** (`backend/src/packages/document-export/`), в первом
  операторе методов набора (`exportSet` и `preflightSet`), до любого чтения репозитория. Версию
  сервис получает **параметром конструктора** `bunVersion`, по умолчанию `Bun.version`; тест
  строит сервис с `bunVersion: "1.3.4"` и с `"1.4.0"`, так что путь 503 проверяется на любом Bun.
  Репозиторий в этом тесте — подставной и падает при любом вызове: так видно, что отказ случился
```

- What it does: records that a streamed zip is served only by Bun 1.4.0 or newer, and where the check lives: the first statement of `DocumentExportService`'s set methods, with the version injected as the `bunVersion` constructor parameter (default `Bun.version`), so the 503 `export-unavailable` path is testable on any Bun.
- Why here: the spike measured the installed Bun 1.3.4 and found it keeps no backpressure and never cancels a streamed body when the client leaves; 1.4.0 does. The ticket's slice 1 asks for exactly this measurement.
- Without it: tickets 03-04 would build the export on a runtime that buffers a whole 6 GiB archive in memory for a slow client. Why the guard is a runtime check rather than a pinned version in the repository is not recorded.
- Requirement: [Slice 1, the spike](../issues/01-спайк-и-adr.md#срез-работ)
- Risks and test gaps: measured on one machine with `curl --limit-rate`, not on a real slow network. The Hono wrapper, the default `idleTimeout` of Bun and the whole `pnpm test` under Bun 1.4 were not run; the ADR hands them to ticket 04.

## 3. The placeholder text says what is true if the swap fails

Code: `docs/adr/0025-export-import.md:378-381` · key lines: 378, 379, 380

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

## 4. The order of refusals follows the code

Code: `docs/adr/0025-export-import.md:528-545` · key lines: 528, 538, 543

```text
4. 503 `{ code: "export-unavailable" }` — **только набор** (`selection`, `space`, `account`) на Bun
   ниже 1.4.0 (решение 6). Стоит до 404 намеренно: проверка не зависит от документов и первой
   строкой сервиса не даёт никаких сведений о них; на одиночную выгрузку не действует.
5. 404 `Document not found` / `Space not found` — любой id без доступа, чужой, несуществующий,
   кривой; для набора **весь запрос**, как у `POST /documents/move`.
6. 409 `{ code: "document-in-trash" }` — документ в корзине у его владельца в `selection` и в
   одиночной выгрузке (участнику корзина — 404, пункт 5). Порядок внутри набора: сначала любой
   404, потом 409 (как у `POST /documents/move`).
7. 409 `{ code: "export-in-progress" }` и 503 `{ code: "export-busy" }` — счётчик (пользователь,
   потом процесс); у проверки (`preflight`) только смотрят, не занимая.
8. 429 `{ message }` с `Retry-After` — ограничитель часа или минуты; токен тратится здесь, после
   занятия счётчика (отказ ограничителя освобождает его); у проверки (`preflight`) токен только
   смотрят, не тратя.

Нумерация — это порядок, которым идёт код: контроллер проверяет шаги 1–3 (сеанс, схема), сервис
набора — шаг 4 первым оператором, затем 5–8. **Проверка `preflight=1` проходит те же шаги 1–8 и
отвечает тем же отказом на каждом, в том числе 503 `export-unavailable` (шаг 4) и 429 (шаг 8)**;
не отказав ни на одном, она отвечает 204.
```

- What it does: numbers the export's refusals in the order the code checks them: 503 `export-unavailable` for an old Bun comes before 404, and 429 comes last. The `preflight=1` check passes the same steps and answers the same refusals.
- Why here: the ticket's item 8 names the order as open; the ADR moves the rate-limit refusal after the in-flight counter so that a request that cannot start does not spend an hourly token.
- Without it: each of tickets 03 and 04 would pick its own order, and a retry after a 409 could burn the ten sets an hour.
- Requirement: [Item 8 of what the ADR decides](../issues/01-спайк-и-adr.md#что-должен-решить-adr)
- Risks and test gaps: no code exists yet, so nothing tests the order; ticket 09's process test is the first check. The earlier draft numbered the Bun refusal last while checking it early; the numbers now are the code's order.

## 5. What was deliberately not changed

No `package.json`, lockfile or `src` file changed; the spike code and its measurements stayed in a temporary folder outside the repository. ADRs 0010, 0014, 0020, 0022, 0023 and 0024 are untouched, and `HANDOFF.md` is left for the orchestrator.

## 6. How it was checked

The spike commands with their exit codes are listed in the ADR's "Результаты спайка". The repository checks (`pnpm lint && pnpm typecheck && pnpm test`, `gate fast`) are listed in the PR description.

## Check yourself

1. Why does the set export refuse on Bun 1.3.4 even though the single-document export does not?
   - Answer: the set export streams an archive of unbounded size, and 1.3.4 buffers it for a slow client and never cancels it; the single export is capped at 200 MiB of attachments. A test reaches the 503 on any Bun by building the service with `bunVersion: "1.3.4"`. Lines: docs/adr/0025-export-import.md:417-428
2. What happens to a picture's placeholder if the upload or the swap through the room fails, and why was the wording changed from the spec's?
   - Answer: it stays as "Image not imported: <name>", because the spec's "Importing…" would be false and there is no room left to fix it. Lines: docs/adr/0025-export-import.md:378-381
