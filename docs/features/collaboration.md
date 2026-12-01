# Real-time editing and creating a document

> Collaboration rooms and protocol, live editing in the browser, creating a document. Moved out of the root `CLAUDE.md` unchanged; add new text about this area here.

Real-time editing (ADR-0010 and its «Уточнение 2026-10-06»;
`backend/src/packages/collaboration/`, ticket collaboration/01).
`documents.collaboration_state` (`bytea`, nullable, migration 0006; a
`customType` in `document.model.ts`, since drizzle-orm 0.45 has no bytea)
holds `Y.encodeStateAsUpdate` of the document's Y.Doc (written by `POST
/documents` and by the room; NULL only for documents saved before Yjs, until
their room's first write); document answers
and lists never select it (`documentColumns` in the repository). Three
layers: transport and access (the controllers, `CollaborationService`, the
Bun `websocket` handler), the room registry (`CollaborationRoomRegistry`,
one room per document in this process) and the protocol
(`ICollaborationProtocol` / `ICollaborationRoom`; only `YjsProtocol`
exists, an OT branch would add its own). Limits and timings live in
`libs/constants/collaboration-rule.constant.ts`. `POST
/documents/:id/collaboration-ticket { schemaVersion }` (behind
`sessionPlugin`, body ≤ 1 KiB: 413, bad body 422, no access 404 as
everywhere) → `{ ticket, expiresAt, access, userId }`
(`collaborationTicketResponseValidationSchema`; `userId` is the caller's,
the user the session behind the cookie belongs to, ADR-0014, «Уточнение
2026-10-27»; deploy the backend and the frontend together: the schema is
a `z.strictObject`, so a frontend from before refuses the extra field and
the new one refuses an answer without it): 32 random bytes from the
token package, kept in memory by SHA-256 with the user (and their full
name, for presence), document, session token hash, schema version and
the role it answered with, valid 30 s, single use, at most 20 live per
user (a 21st drops that user's oldest; `CollaborationTicketStore`).
`GET /collaboration/yjs/:documentId?ticket=` checks, before any upgrade,
that the process is not stopping (503), the `Origin` against
`FRONTEND_ORIGIN` (403), the protocol and id (404), the ticket — spent here
whatever follows —, its document and its session, re-read by hash (401),
and the access, re-read (404); then the route calls Bun's `server.upgrade`
itself (`context.env` is the server; hono/bun's `upgradeWebSocket` takes
no data type or headers) with typed `ws.data` holding the role from the
database. A schema version unlike the server's `getDocumentSchemaVersion()`
is upgraded and closed at once with 4426, so the client sees why, and so
is a role unlike the one the ticket answered with, with 4000 (the owner
changed it between the ticket and the upgrade; ticket collaboration/05);
a plain GET without upgrade headers is 426. `src/index.ts` exports `websocket`
(`collaborationWebsocket`: `maxPayloadLength` 2 MiB, Bun's backpressure
limit closes a slow reader, text frames closed with 1003, and per
connection 1000 messages / 4 MiB at once, 300 messages / 1 MiB a second,
else 4429) next to `fetch` and `port`; on SIGTERM and SIGINT the Trash
purger stops and
`collaborationRooms.shutDown()` stops new joins, writes every room and
closes its connections with 1012 before the process exits (10 s at most).
Access changes mid-session (ADR-0010, decision 10; ticket collaboration/05):
the registry implements `IDocumentAccessListener` (document-sharing) and
`ISessionRevocationListener` (sessions), handed over by setters in the
collaboration barrel (`documentSharingService.setAccessListener`,
`sessionService.setRevocationListener`), so neither package imports
collaboration. A member's new role (`updateMember`, or a join through a
link that raised it) closes that user's connections to the document whose
role differs with 4000, after `setRole` on the room; a removed member's
with 4403; a revoked session (`SessionService.revoke`, i.e. sign-out)
closes that session's connections everywhere with 4401, other sessions
stay; the owner's never close for a member change. Every minute while
connections are open (`sessionCheckInterval`, an unref'd timer) one query
(`SessionRepository.findValidTokenHashes`) closes those whose session
expired or is gone with 4401 (`collaborationRooms.checkSessions()`).
A change that lands between the upgrade's read of the role and Bun's
`open` finds no connection yet: the registry remembers each member's last
change for a minute (`<documentId>:<userId>`), the upgrade puts the time
it began reading into `ws.data.accessReadAt`, and `join` closes a
connection whose user's access changed after that time (4403 removed,
4000 another role). Both times are `performance.now()` (monotonic: a step
of the system clock back cannot hide a change); remembered changes are
dropped from the oldest end of the insertion-ordered map, the sweep
stopping at the first one still fresh. Deleting or regenerating the share link closes
nothing. A document moved to Trash (ADR-0011, decision 6) closes every
connection to its room, the owner's too, with 4410
(`DOCUMENT_TRASHED`; the registry implements `IDocumentLifecycleListener`,
`onDocumentsTrashed`), then the room writes its changes and is destroyed;
archive closes nothing. A connection whose upgrade read the access before
the trash and that joins after it opens a new room, whose read finds no
row, and is closed with 4404. A room keeps the close of the document's
previous room it must wait for from the moment it is created, not from
the `closing` map when it opens: a trash or `closeAll` while a room
opened would otherwise wait for itself.
The registry closes a user's 21st connection with 4429 and a connection
that sends more than 4 MiB while its room opens with 4413. The Yjs room
speaks y-websocket's messages (0 sync, 1 awareness, 3 awareness query) plus
4, an ack with the server's state vector after each accepted change, and
5, `COMMENTS`, server to client only (ADR-0019, decision 3; ticket
comments/03): `varUint 5`, `varString threadId`, `varUint version`, `varUint
flags` (bit 0: the thread is deleted), no text and no names, at most
`maxCommentNoticeBytes` = 64 (a longer one is not sent and is logged once per
room, lengths only). `announceComment(notice)` sends it to every open member,
viewers and the author of the change too, never a closed connection; the
registry (`IDocumentCommentListener`, handed over by
`documentCommentService.setChangeListener(collaborationRooms)`) passes a
change to the document's room only while it is open: no room, one still
opening or closed, held by a restore or detached by one gets nothing (the
clients read the list again at every sync). A type 5 from a client falls to
the room's `default` and is ignored; `COLLABORATION_PROTOCOL_VERSION` stays 2,
and a client without a handler for 5 only logs it (y-websocket) and goes on.
The room sends its sync step 1 on join and answers only the first sync step 1 of a
connection. Sync messages past 300 at once or 100 a second close the
connection with 4429. A viewer's sync step 2 or update that holds
anything the room lacks (`Y.snapshotContainsUpdate` against the room's
snapshot) is not applied and closes it with 4000 — the tab of an editor
lowered mid-session learns its role instead of waiting for acks; one with
nothing new (a viewer's step 2 carries the whole delete set back) is
ignored. A writer's updates sent before its first sync step 2 wait for it
(≤ 4 MiB, else 4413). Every other change goes to a trial copy of the
Y.Doc first (`checkYjsDocument`). Refused with 4422 (rules no merge of
valid edits breaks): updates waiting for missing structs or deletions,
root types other than `"default"`, keys on the fragment itself,
attributes on a Y.XmlText, JSON that fails
`documentContentValidationSchema` once repaired, a link `getLinkHref`
refuses; refused with 4413: a state past 4 MiB (deletions included; a
deletion that splits a run grows the state up to about six times the
update, and deleting a type deletes all its descendants, each a delete
range of its own, so the update's bytes are no estimate). The room keeps
an upper bound on its state: exact after each measurement, raised for
every accepted change and its repair by `getStateGrowthBound`
(`yjs-protocol/libs/helpers/`: 128 + 64 per update byte + 48 per range
of the trial transactions' `deleteSet`, derived in its comment from
Yjs's encoder); while the bound is within 4 MiB nothing is encoded, once
it might not be, the trial copy is encoded and measured exactly, and that
resets the bound (ticket collaboration-debt/04, corrected after the
review of PR #49). The content is sanitized when read (`getContent`, inside
the registry's write `try`), not per change. Repaired instead (rules a merge breaks: child counts, the
paragraph a list item or callout opens with, a cell's colwidth against
its colspan): shared `getDocumentContentRepairs` /
`repairDocumentContent` / `applyDocumentContentRepairs` only add — an
emptied list gets an empty item, a task list an unchecked task, a table a
row of one cell, a quote, callout, item, cell or the document an empty
paragraph — or drop the colwidth, as a server Y update sent to every
connection, the author included; they never delete what a client wrote.
A refused change is neither applied nor sent; the copy is rebuilt (about
10 ms per change on an 840 KB document). An accepted keystroke costs the
room about 0.6 ms on a 100 KB document, 5.5 ms on 1 MB and 8.5 ms on 3 MB
of state (`pnpm --filter @driftless/backend bench:collaboration-room`,
`backend/src/scripts/benchmark-collaboration-room.ts`, not part of `bun
test`; the table is in ticket collaboration-debt/04): one room keeps up
with 3 writers × 30 updates a second on 3 MB, not with 3 × 100 or 10 × 30
on 1 MB. Presence goes to every other
connection, not back to its author (≤ 64 KiB a message, else 4413; past
60 at once or 30 a second only the latest waits for the next token, the
rest are dropped; queries answered once per 5 s); an empty presence
message every 10 s keeps y-websocket's 30 s watchdog quiet. The room
vouches for presence (ADR-0010, decision 14; ticket collaboration/04):
a connection's first presence message with a state it may pin pins that
entry's client id — not a removal, not the room's own id, not an id
pinned for another user in the room's life (kept per id even after that
user leaves, so nobody takes it during their reconnect); another
connection of the same user takes it over —, every other entry is
dropped, a state that is not an object is dropped, an unreadable message
closes with 4422, `user` becomes `{ id, name: fullName, color:
getPresenceColor(id), avatarVersion }` (the version the ticket read, ticket
account/08) with the name cut to 100 UTF-16 units (an older
account's longer name),
and the clock is the room's own (one past the last it knew), so a new
connection of the same tab is seen at once. A leaving connection's state
is removed for everyone at once (`removeAwarenessStates`). Writes
(`saveCollaborationState`: state, `content` after
`sanitizeDocumentContent`, `title`, `excerpt`, `version + 1`,
`updated_at` = the room's last change, in one UPDATE) come 2 s after the
last change, at least every 10 s, at once when the last connection
leaves, and when the room closes 30 s later; awareness writes nothing; a
write that finds no row closes everyone with 4404; a failed one is logged
(`toSafeLogEntry`) and retried. A document with no state gets its Y.Doc
built from `content` (with an empty paragraph appended unless it ends with
one, Yjs client id from the converter version `SEED_CONVERTER_VERSION`,
the document and its version, so a rebuild gives the same structs; raise
the converter version with any change to that conversion) and nothing is
written until the first accepted change: that write is conditional on no
state and the version the room read, and any other write in between wins
(the room closes everyone with 4409 unwritten). One opening per document, so
simultaneous first connections build one Y.Doc; a first connection that
lost access is closed alone with 4404 and the next one opens the room; a
stored document that fails the check closes with 4400. A second protocol
for an open document would be closed with 4409. `GET /documents/:id`
answers with an open room's content, title and last change time while the
room holds a change not yet written (`ILiveDocumentSource`, connected by
the collaboration barrel through `documentService.setLiveDocumentSource`;
documents never import collaboration). Tests run a real `Bun.serve` on port 0
with y-websocket 3.1.0 clients (`collaboration.test.ts`), one room with
clients carried by hand (`collaboration-yjs-room.test.ts`) and the
registry with fake rooms (`collaboration-room-registry.test.ts`);
`afterEach` calls `collaborationRooms.closeAll()`. One room test merges a
long offline copy: B leaves, deletes a list item and types in several
updates while A empties the list from its side and types online, then B
reconnects by state-vector sync (sync steps 1 and 2 both ways, no replay of
single updates); the room repairs the emptied list to one empty item, keeps
both texts, closes nobody, and room, A and B converge.

Acceptance comparison (`collaboration-acceptance-comparison.test.ts`, part
of `bun test`, for the thesis's "before / after" table). The same
concurrent edits — S1 a two-item list emptied by A and B while C appends
an item, S2 the same in a table cell, S3 a callout emptied while C appends
a list to it — run under four ways of accepting changes: 1 a relay room
and clients that delete what ProseMirror cannot build (the stock y-tiptap
action our patch removes, reproduced with `checkYjsDocument`), 2 a room
that refuses any change whose result breaks the schema, 3 a relay room and
every client writing `applyDocumentContentRepairs` itself, 4 the real
`YjsRoom`. Updates reach the room in the order A, B, C; clients then apply
one received update each in turn. Each cell asserts the measured lost
characters, refusals, validity, convergence (a refused author's copy
counts), extra empty fill nodes against the minimal valid result and
deleted text that came back. Only strategy 4 loses nothing, refuses
nothing, converges and writes no fill twice: 1 loses C's text, 2 refuses B
and brings back what B deleted, 3 leaves two extra empty fills. The room's
add-only repair still leaves one empty item (cell paragraph) in S1 and S2,
since B's emptying reaches it before C's item.

Live editing (ADR-0010; ticket collaboration/02, its «Решения»).
`/documents/[id]` has no autosave: the document is edited in its room on
the backend. `DocumentSaveProvider` creates the page's `Y.Doc` and, in an
effect, the connection (`createCollaborationConnection`,
`libs/helpers/`, plain TS around y-websocket's `WebsocketProvider` with
`connect: false` and `disableBc: true`). Before every attempt it takes a
single-use ticket from the server action `collaborationTicketAction`
(`frontend/src/packages/documents/`: the id checked as a UUID, `POST
/documents/:id/collaboration-ticket` with the schema version from
`getDocumentSchemaVersion`, the answer checked with the shared schema, a
401 to `/session-expired?next=/documents/<id>`; the browser gets `{
ticket, url, access, userId }` or `not-found`; a ticket whose `userId` is
not the page's user — someone signed in as another user in this browser
since the page was drawn — stops the connection with the final status
`session-changed`, "You're signed in as another user now." + Reload) and opens
`<url>/yjs/<documentId>?ticket=…`. `url` comes from `COLLABORATION_URL`,
a server-side variable next to `API_BASE_URL` (`getCollaborationUrl`,
`libs/packages/api/`: a `ws:` or `wss:` origin, `wss:` only under
`NODE_ENV=production`, else the action answers its generic error and the
server logs the bad value once), so it is not baked into the bundle.
`createCollaborationConnection` and `hasRemoteChange` are imported from
their own files, not the helpers barrel, which the server-rendered page
reads. The library never
reconnects by itself (`shouldReconnect` false, every close turns
`shouldConnect` off); the connection waits 100 ms doubling to 2.5 s
between attempts and starts over after a sync. Close codes
(`CollaborationCloseCode`; the ticket names `protocolVersion` 2 every time, and
`expectedGeneration` from the page's second ticket on — the first names the
page's generation, kept next to the Y.Doc like `knownClientIds`): 4000, 1012, 4401, a close by the provider's own 30 s
watchdog and any code outside 4400–4499 reconnect (4401's next ticket request redirects to
`/session-expired`); 4400, 4403, 4404, 4409, 4410 (`trashed`), 4413, 4422, 4426, 4429, any
other 44xx (4411 `generation-changed`, 4427 `update-required` among them), a
ticket answered `not-found`, `generation-changed` (409: the document was
restored since this page's Y.Doc was made, or a ticket naming another
generation than the page's) or `update-required` (426), a ticket with another role
whose `router.refresh()` did not redraw the page within 5 s, a second
4000 in a row (no ack between them) whose ticket brought the page's own
role (the room closes a
viewer's change with 4000, and a tab whose Y.Doc holds one would send it
on every attempt) (both `access-changed`) and the editor's `contentError`
(`enableContentCheck`; only what y-tiptap's `createChecked` lets through
reaches it, such as `code` with another mark) are final: a message and Reload
(`reloadWithoutPrompt`), the editor read-only, no new attempt; with a local
copy of this tab's changes the message offers the choice of ADR-0014,
decision 6 instead — "Save as a copy", Reload, "Discard changes" by status
(see "Local copies" and "Save as a copy"). `generation-changed` alone does not wait
for the click when the tab has nothing of its own to lose — no local copy,
no change the room has not acknowledged (`hasUnconfirmedChanges`), no
comment text being typed (`hasUnsentCommentText`, kept in no copy), and not
the tab whose own restore is being confirmed (`isRestoreConfirming` in the
provider, set by the restore dialog's lock; the restore's answer reloads
that tab): the status says "This document was restored to an earlier
version. Updating…", the editor stays read-only, and the page reloads by
itself (`reloadWithoutPrompt`) after `RESTORED_DOCUMENT_RELOAD_DELAY`
(1.5 s), with "Reload now" for not waiting. The timer is dropped when the
status goes away or a copy appears first; "Reload now" drops it too, so the
page reloads once. Right before reloading it asks the provider's
`hasUnsentWork()` (refs, not a render: comment text, an unacknowledged
change, a local copy); work that came in the last moment holds the page,
and the message with Reload stands. With a copy the choice above stands and nothing reloads
by itself; every other final status keeps its message and Reload. The ack
(`CollaborationYjsMessageType.ACK`, a handler in
`provider.messageHandlers`) goes to the change's author only, once per
accepted message. The `COMMENTS` notice (type 5, ticket comments/03) has its
handler beside it: `createCollaborationConnection`'s optional
`onCommentNotice(notice)` gets it decoded and checked with
`collaborationCommentNoticeValidationSchema` (shared; the lib0 encoding is the
backend's and the decoding the connection's, shared holds only the schema), an
unreadable one is skipped with one `console.warn` per connection and nothing
closes; `onCommentsResync()` is called at every sync, the first and each after a
reconnect. `DocumentSaveProvider` hands them to
`subscribeToComments(listener)` in its context (listeners in a ref `Set`, no
React state per notice; `{ type: "notice", notice }` or `{ type: "resync" }`,
the returned function unsubscribes, a throwing listener does not stop the
others); `sendAfterLeaving`'s connection passes neither. "Saving…" while this tab has changes no ack has covered,
else "Saved": the page keeps counts next to its Y.Doc
(`createPendingChanges`: updates made, updates confirmed), the connection
notes how many were made when each update or sync step 2 left and an ack
confirms the oldest note. Counted by updates, not state vectors: a deletion
leaves the state vector as it was. A viewer never waits: its changes are
never acknowledged. **A
reconnection never sends this tab's Y.Doc to a rebuilt room**: the
connection remembers every client id it saw in the server's state vectors
(sync step 1, acks), and if the server's sync step 1 lacks one, it does
not answer (no sync step 2) and stops with "This document was reloaded
elsewhere" + Reload; a room built again from the stored JSON has other
structs, and merging the old Y.Doc into it would double the text. A
server crash that lost a room's unwritten changes looks the same and
needs Reload too. The seen client ids (`knownClientIds`) live next to the
page's Y.Doc, like the pending counts, and every connection on that Y.Doc
shares them, so a new connection refuses a rebuilt room exactly as the old
one would. Leaving the page (a navigation inside the app) — a stored
document or a new draft — while the room has not acknowledged this tab's
changes hands the Y.Doc to `sendAfterLeaving` (in `DocumentSaveProvider`):
one connection sends them and closes on the ack, on a final status or a
role change, or after 30 s. Never for a viewer, never after the page's
connection reached a final status (after "reloaded elsewhere" it would
double the text). Its ticket comes from
`collaborationTicketAfterLeavingAction`, which never redirects: no session
cookie and a 401 come back as `unauthorized` (through
`requestApiWithSessionOrUnauthorized`) and the connection closes, since a
redirect from a server action would move the page the user went to, with
the left document in `?next=`. Presence (ADR-0010, decision 14; ticket collaboration/04, its
«Решения») is the page's: `DocumentSaveProvider` creates one `Awareness`
next to the Y.Doc (in the browser only; destroyed a task after unmount)
and hands it to every connection of the page and to the editor;
`sendAfterLeaving`'s connection gets `awareness: null`, an awareness of
its own with no local state; it sends no presence and reads none (the
room's join message may still hold the left page's state under the tab's
client id, which would otherwise become its local state and go back
out). It leaves the tab at most
ten times a second, and only this tab's own state (the provider's
listener is replaced by a throttled one that would otherwise also send
back what the room sent). Before each attempt the connection forgets the
presence clocks of clients that have no state (`awareness.meta`): the room
sets those clocks and a room opened again (after 1012) starts them over,
which y-protocols would otherwise drop as stale. The editor draws everyone else's caret and
selection with `DocumentCollaborationCaret`
(`libs/extensions/document-collaboration-caret.extension.ts`, on
`@tiptap/extension-collaboration-caret`, a viewer's editor too):
`user.color` in presence is a palette key, and y-tiptap draws only
`#rrggbb` (and warns on every redraw otherwise), so the extension reads
presence through `getCaretAwareness`, which hands it a copy of each
state the room vouched for with a fixed `color` and the key in
`presenceColor`. A caret is `span.collaboration-caret[data-color]`
(`aria-hidden`: inside the text box anything it said would split the
words it sits in; the avatar list says who is here), a 2px bar in
negative margins that takes no width, with the name above it; after
each redraw a plugin places every label against what would clip it (a
table's wrapper, a code block's `pre`, else the page's scroll area;
`getCaretLabelPlacement`): `data-placement="below"` on a container's
first line, `"line"` with no room either way (a one-line code block, a
one-row table; ticket collaboration-debt/03), and `data-align="end"`
(leftwards) near the right edge, so a label is never cut off and never
grows a scroll area (measured against the scroll content, not its
on-screen box, so a scroll changes nothing; all carets are measured
before any is written, and only a changed value is). At `"line"` the
label would hide the text to the caret's right, so the caret shows a
6px tab in its colour at the top of the line instead
(`span.collaboration-caret__tab`) and the label, `visibility: hidden`
(its size still measured), opens over the line once the pointer has
rested on the tab for 300 ms (`data-label-open`) and stays while the
pointer is on it. No part of a caret takes the pointer, so a click or a
drag there reaches the text; the plugin view tells the hover from the
tab's and the open label's boxes on `pointermove` over the editor
(`createCaretLabelHover`). Escape anywhere (a capturing `keydown` on the
document) or a press in the editor closes the name, or cancels one
still waiting (`data-label-dismissed`), until the pointer leaves that
caret; a name opens only for the caret still hovered, still in the
editor and still at `"line"`. A
selection is
`span.collaboration-selection[data-color]`; colours from the
`--presence-*` tokens in `.document-content`. The top bar's
`CollaboratorPresence` (`libs/components/collaborator-presence/`) lists
the people in the room from the same awareness (`getPresenceUsers`: the
user first, each person once, however many tabs), as a list "People in
this document" whose items read the full name ("(you)" for the user);
from five people on, three avatars and "+N" ("and N more: …"). Coming
and going is not announced. The page passes the signed-in user
(`{ id, name }` from `GET /auth/me`) to the provider. `CollaborativeDocumentWorkspace` shows
`PendingDocumentWorkspace` — the same frame and static HTML, no editor —
until the first sync, then mounts `DocumentWorkspace` with `collaboration:
{ document, onContentError }` (no `content`): an editor bound to the
still empty Y.Doc would write its own empty paragraph into it for every
client. `getDocumentExtensions(…, { collaboration })` swaps StarterKit's
`undoRedo` and `trailingNode` for `Collaboration` (Yjs undo: Mod-z,
Mod-y, Shift-Mod-z, only this tab's changes) and
`CollaborationTrailingNode`, and adds `CollaborationReadOnly`, which
drops a local document change while the editor is read-only (a command
in a viewer's editor would otherwise reach the Y.Doc). **`@tiptap/y-tiptap`
3.0.9 is patched** (`patches/@tiptap__y-tiptap@3.0.9.patch`,
`patchedDependencies` in `pnpm-workspace.yaml`; re-check it on any y-tiptap
upgrade): where it deleted from the Y.Doc an element ProseMirror cannot
build (a list emptied by two concurrent deletions — which also deleted an
item a third client added at the same moment, and made a viewer's Y.Doc
differ from the room's), it now shows the element filled by ProseMirror's
`createAndFill` and does not write the fill to the Y.Doc while nobody edits
it; the room's adding repair then reaches everyone (ticket
collaboration/05). Typing into the filled item before that repair arrives
writes the item (the list ends with the room's empty item and the typed
one; nothing is lost). An element even `createAndFill` cannot build (an
unknown node type, which the 4426 schema check keeps out) is left out of
the view and of y-tiptap's mapping, so the next local edit at its level
still deletes it from the Y.Doc. Every
`appendTransaction` of ours — `BlankDocumentTitle`, the ordered list,
code block and table normalizers, prosemirror-tables' `fixTables` (wrapped
in `DocumentTable`) and `CollaborationTrailingNode` — skips a batch
holding a transaction from the Y.Doc (`hasRemoteChange`, on
`isChangeOrigin`; ADR-0010, decision 13). y-tiptap does not write a fix
appended to a received change into the Y.Doc, so such a fix would leave the
editor's document different from the Y.Doc. The top bar's status:
"Connecting…" until the first sync (after 5 s without one, "Offline"),
"Saving…", "Saved", "Offline — changes will sync when you reconnect"
(an alert, with "Saved" announced when it ends) and the final messages;
a viewer sees "View only" and only a final message. Closing the tab asks
while the server has not acknowledged a change of this tab and its local
copy (below) could not be written. "Edited just
now" replaces the page's label once the Y.Doc changed after the sync; the
status bar shows no version (it counts the room's writes). A ticket that
brings another role calls `router.refresh()`: the page keys the provider
by `<id>:<access>`, so the editor starts over with the new role. Tests:
`collaboration.test.ts` (two editors over two Y.Docs and an in-memory
queue), `create-collaboration-connection.helper.test.ts` (a fake
websocket and an in-memory room on y-protocols), the page tests with a
fake connection.

Creating a document (ADR-0010, decision 6; ticket collaboration/03, its
«Решения»). There is no autosave, no `PATCH` and no 409 any more. On
`/documents/new` `DocumentSaveProvider` builds the page's Y.Doc from
`NEW_DOCUMENT` (`documentContentToYXmlFragment`), or from the draft's
local copy after a reload (see "Draft copies"), and
`NewDocumentWorkspace` binds the editor to it once it is built
(`collaboration: { document, onContentError }`, so undo is Yjs's there
too). The first change of the Y.Doc, a template included, calls the
server action `documentCreateAction({ state, draftId }, userId)` at once, no
pause: `encodeCollaborationState(Y.encodeStateAsUpdate(doc))` and the
draft's key — `?draft=` when it is a UUID, else a UUID the page makes
(`NewDocumentEditorPage`), and the draft's place when its address has
`?space=` (see `spaces.md`, "Creating a document in a space or folder");
the provider keeps the first one for its life,
so a repeat after a lost answer (Retry, the next change, the unmount's
send) gets the same document back (200) instead of a second one. The
action returns `created` (201 → `true`, 200 → `false`). A 200 while no
earlier create of the page ended uncertainly (an error or a lost answer)
means another Y.Doc holds the key — the same `?draft=` opened again by
Back, Cmd-click or a copied tab — so the page takes a new key
(`crypto.randomUUID()`) and creates its own document at once. A 200 after
an uncertain create may be the page's own document: it connects, and once
created the provider has its Y.Doc's client id (the client of the blank
title and paragraph every create carries) in `knownClientIds`, so a room
built from another Y.Doc stops the page with "This document was reloaded
elsewhere" + Reload instead of merging a second copy of the text; the action checks
the payload and the answer with the shared Zod schemas and adds the
session through `requestApiWithSession` (401 → `/session-expired`); the
browser gets only `{ id, version, createdAt, updatedAt }`. One request at
a time; changes made while it is out stay in the Y.Doc. Until a
connection exists the provider counts this tab's changes in
`pendingChanges` itself, and the answer confirms those the request
carried. Then `history.replaceState` moves the URL to `/documents/<id>`
(the App Router syncs the URL without a navigation, so the page, the
editor and the caret stay; `router.replace` would render the `[id]` page
and start the editor over; an answer that comes back after the page was
left moves nothing), and the same Y.Doc connects to the room: its sync
step 2 carries what the request did not, and closing the tab asks while
that is neither acknowledged nor in a written local copy (see "Local
copies" above; `hasUnconfirmedChanges` counts before the first sync too). A failed create is not retried by itself: the next change or
Retry sends the whole Y.Doc again, and unmounting after a failure sends
it once more (best effort). The top bar's `SaveStatus` is a
`role="status"` region; before the document exists it shows nothing,
"Saving…", "Couldn't save" + Retry (a failed create, or `not-sent`: the
action could not read the session's user), "This document is too large
to save" (413, or a state over the limit refused before sending), "This
document can't be saved" (422) or "You're signed in as another user
now." + Reload (`session-changed`). Closing the tab asks while one of
those five stands and the draft's local copy is not written; with a
written copy it does not ask, since the next page brings the draft back
(see "Draft copies"). Once the document exists it is the connection's status,
with "Saving…" in place of "Connecting…" until the first sync on the
page that created it. A connection refused for good makes the editor
read-only, as on a stored document. The status's Reload goes through
without the browser's "Leave site?": it calls the provider's
`reloadWithoutPrompt`, which sets a flag that lets one `beforeunload`
through (then clears it, so a reload stopped midway still asks on the
next close), then reloads. `DraftBadge` shows "Draft" until the document
exists; the draft's status bar then shows "Created just now", no
version. Server actions accept bodies up to 2 MB
(`experimental.serverActions.bodySizeLimit` in `next.config.ts`), matching
the backend's limit. `document-schema-sync.test.ts` builds a real editor and
checks that its node and mark types equal `DocumentNodeType` /
`DocumentMarkType` (shared, the lists the content schema is built from) and
that `getJSON()` of every block and mark passes
`documentContentValidationSchema`: a new extension must change both.
