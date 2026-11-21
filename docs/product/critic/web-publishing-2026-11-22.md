# Critic: web-publishing — 2026-11-22

Plan: `.scratch/web-publishing/spec.md`
Verdict: Keep — the six tickets and their order hold; two decisions need a fix inside tickets 01 and 02, and neither changes the epic's shape.

## Objections

### 1. The "Moved to Trash and unpublished" toast of ticket 05 needs data that ticket 02 never produces

Fact: The trash route is one of five lifecycle routes that answer `context.body(null, HttpCode.NO_CONTENT)` (`backend/src/packages/documents/document.controller.ts:190–212`), and the frontend helper reduces success to `{ status: "success" }` (`frontend/src/packages/documents/libs/helpers/request-document-lifecycle.helper.ts:64–65`). Ticket 02's row (`spec.md:276`) lists "удаление в транзакции Корзины (один и набор)" but no change to the answer. Decision 16 (`spec.md:195–196`) puts a "Published" field in the document list out of scope. Ticket 05 (`spec.md:279`) still promises the toast.

Judgement: When ticket 05 starts, neither the editor menu nor the Documents screen's bulk trash can tell which documents were published, so the implementer must either reopen the backend contract of a route shared with archive, unarchive, restore and purge, or make an extra request per document before trashing. Ticket 02 should name the change: for example, trash answers 200 with the ids it unpublished. The bulk wording ("3 documents moved to Trash, 1 unpublished") should be decided in ticket 01, not left to the implementer of ticket 05.

Owner decision: принято 2026-11-22 (решено без владельца по его постоянному указанию): `POST /documents/trash` отвечает 200 `{ unpublishedIds }`, остальные маршруты жизненного цикла остаются 204; тексты тостов одного и набора закрепляет ADR тикета 01 (спека, решение 9; строки тикетов 01 и 02).

### 2. Refusing process and per-token buckets let one script take published pages offline, which ADR-0024 ruled out for the same reason

Fact: ADR-0024 (`docs/adr/0024-account.md:228–231`) says the process buckets for sign-in and reset confirmation "не отказывают", because one script that changes `x-forwarded-for` would otherwise use up the shared bucket and lock everyone out. Decision 8 of the spec (`spec.md:136–139`) has the process bucket (3000 pages a minute) answer 503 and adds a refusing bucket of 600 a minute per token. The spec itself says the client address can be forged (`spec.md:142–143`).

Judgement: Anyone with a link can forge addresses and send 600 requests a minute to keep that page answering 429 for every reader. At 3000 a minute, every published page in the process goes down. The spec presents these buckets as the defence against forged addresses, but they turn forgery into a cheap denial of service, and the spec does not cite the earlier decision. Ticket 01's ADR should either make these two buckets warnings, as ADR-0024 did, and rely on the per-address bucket plus the 43-character token for brute force, or record the outage risk as accepted and say why the ADR-0024 reasoning does not apply here.

Owner decision: принято 2026-11-22 (решено без владельца): корзины на токен и на процесс только предупреждают, как процессные корзины ADR-0024; отказывает лишь корзина адреса, от перебора держит токен (спека, решение 8 и «Риски»).

## Alternative

Treat Trash the way the share link already is (ADR-0011): the publication stays in the database, is hidden while the document is in Trash, and comes back on Restore. Then the trash transaction, its 204 answer and both trash toasts stay as they are, and objection 1 disappears. The spec's plan is still better. Under that alternative, the Undo in the trash toast and the Restore button would quietly put a public address back online without the owner deciding to, which is exactly what decision 9 is meant to prevent. Paying for one small change to the trash answer is worth it.

## What the critic cannot know

- There is no product analytics. How many documents owners would publish, and how much anonymous traffic one viral link would bring, is unknown. So the bucket sizes in decision 8 (60 and 600 a minute, 3000 for the process) cannot be judged against real load.
- This review did not check whether the extension list can render in a server component. Ticket 01's prototype is meant to answer that. One fact points to the client path: `get-document-extensions.ts` imports `DocumentCodeBlock`, which uses `ReactNodeViewRenderer` from the client-only `@tiptap/react`.
- The epic has no ticket files yet (`.scratch/web-publishing/issues/` does not exist). The order was read from the spec's table, not from `Blocked by:` lines.
