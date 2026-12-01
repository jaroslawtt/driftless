# Spaces and folders

> Spaces storage and API, access and role recompute, the interface, and the verification of spaces. Moved out of the root `CLAUDE.md` unchanged; add new text about this area here.

Verification of spaces (ticket spaces/06; ADR-0020).
`collaboration-spaces-process.test.ts` starts a separate backend process on
`driftless_test` and drives it with HTTP and y-websocket clients: the owner
turns the space link on and a member joins by it, a document moved into the
space opens for the member with the space's role and is edited live by both,
a move out closes the member's connection with 4403 and makes the document,
`…/versions` and `…/comments` 404, lowering the space role closes an editor
with 4000, two roles give the higher one (a direct editor keeps access after
the member leaves the space or the document leaves it), removing the member
closes with 4403, Trash hides the document from the member and Restore keeps
its place, purge removes it and only then can the empty space be deleted (409
`space-not-empty` before), and `GET /documents?space=&q=` finds words only in
the space's documents, with no snippet of the owner's other ones. `pnpm
e2e:spaces` (Playwright, `e2e/spaces/`, not part of `pnpm test`, the gate or
CI; ports 3100/3101 as `e2e:history`, users `e2e-spaces-<tag>-`, deleted at the
end by `backend/src/scripts/e2e-spaces-database.ts`; screenshots in
`e2e/spaces/results/`) has an owner create a space and a folder in the
sidebar, move two documents in with "Move to…" (table, then the folder), turn
the link on in "Share space", a member open the link, see the space and edit a
document live with the owner, the owner take it out of the space from the
editor's menu (the member's editor shows "You no longer have access to this
document." and the list loses it), and the owner remove the member (the
member's open space screen goes back to the list without it, no 404 page).
`bench:spaces` was run again on the finished epic and matches ticket 03's
numbers (join 49.8 ms, move in 64.4 ms, room write 0.8 ms during a recompute,
first write of an opened room 34 ms).

Spaces and folders storage and API (ADR-0020; ticket spaces/02;
`backend/src/packages/spaces/`, `shared/src/packages/spaces/`; migration
`0015`). Spaces group a user's documents; ticket spaces/03 adds the space's
members and link ("Space access and the recompute of roles" below). Tables `spaces`
(`owner_id` cascades on user delete, `name`, dates) and `space_folders`
(`space_id` cascades, `name`, dates, unique `(id, space_id)`); `documents`
gains nullable `space_id` and `folder_id`, index `documents_space_id_index`.
A document has one place: outside every space (both `NULL`, as before), a
space's root (`space_id`), or a folder of that space (both). The database
holds it: `space_id` is a foreign key with `NO ACTION` (checked at the end of
the statement, so deleting a user removes documents and spaces together,
while deleting a space that still holds a document fails), the composite
foreign key `documents_folder_space_fk (folder_id, space_id) →
space_folders(id, space_id)` makes the folder lie in the document's space, and
the check `documents_folder_requires_space` closes the gap of a folder with no
space (`MATCH SIMPLE` skips a row with a `NULL` column). That a document's
owner is its space's owner is not a foreign key: the move reads the target
among the caller's own spaces. One level of folders, no access of their own.
Routes behind `sessionPlugin`, bodies at most 4 KiB (413 before the read),
bodies by `z.strictObject` (422 `{ message: "Invalid space payload" }`): `GET
/spaces` (the caller's spaces, oldest first, each with its folders), `POST
/spaces` (201), `PATCH /spaces/:id`, `DELETE /spaces/:id` (204; only a space
with no document in any state, Trash and archive included, else 409
`space-not-empty`; its folders go by cascade), `POST /spaces/:id/folders`
(201), `PATCH` and `DELETE /spaces/:id/folders/:folderId` (deleting a folder
first sets its documents' `folder_id` to `NULL` in the same transaction, so
they land in the space's root). A name is trimmed, 1–100 code points, no
control characters or malformed UTF-16 (`spaceNameValidationSchema`); names
need not be unique. A space or folder the caller does not own, a folder named
under another space and a malformed id are one 404 (`Space not found` /
`Folder not found`). Limits: 100 spaces per owner (counted under
`pg_advisory_xact_lock(hashtextextended('spaces:<ownerId>', 0))`), 100 folders
and 2000 documents per space (counted under the space row `FOR UPDATE`); a
refusal is 409 `{ code, message }` with `SpaceErrorCode` (`space-limit`,
`folder-limit`, `member-limit`, `document-limit`,
`space-not-empty`, `document-in-trash`) and nothing written. The document limit
is one constant, `SpaceRule.DOCUMENTS_MAX`, confirmed at 2000 by ticket 03's
`bench:spaces`. `POST /documents/move { ids, spaceId, folderId }` (owner only,
body at most 4 KiB, ids by the bulk rules, `spaceId` a UUID or `null` to take
documents out of every space, `folderId` a UUID or `null`/absent for the
space's root and only with a `spaceId`; else 422 `Invalid move request`) is
all or nothing in one transaction and answers 204. Order of refusals: 422/413;
then any 404 — the target space or folder is looked up only among the caller's
own spaces, so someone else's space, a missing one and a folder of another
space are 404 and never 409, then a document the caller may not read; then
403 for a document the caller is only a member of; then 409
`document-in-trash`; then 409 `document-limit` (counting the documents that
are not already in the target). Every space the move touches, the
target and the spaces the documents leave, is locked `FOR UPDATE` in id order
before the documents (the ADR's lock order; a document that changed space
between the unlocked read that chose the spaces and its lock restarts the
move, three attempts); a repeat writes no row; neither
`updated_at` nor `version` changes, and restore of a history version does not
bring the place back. `GET /documents` takes `space` and `folder` (UUIDs,
`folder` only with `space`, else 422) beside the other filters, as the list's
baseline, not a filter: they match the documents of that place, and both
`total` and `unfilteredTotal` stay inside that place (`unfilteredTotal` is the
place's documents without `edited`, `title` and `q`; an empty space is 0 and
0). A space the caller neither owns nor is a member of, a missing one, a
folder not of that space or a folder of another space is 404 `Space not found` / `Folder not found` before
anything is read, with or without `q`. Every
list item and `GET /documents/:id` carry `space: { id, name, folder: { id,
name } | null } | null`, the place of a space's owner or member and `null` for
everyone else (a user who is only a member of the document);
the response schemas read a missing key as `null`. `DocumentService.move`
lives with the other document changes and reaches the spaces through
`SpaceRepository`; `SpaceError` and `toSpaceHttpError` (404, 403 or 409 with a
`code`) come from the spaces barrel.

Space access and the recompute of roles (ADR-0020, decisions 1 and 4; ticket
spaces/03; `backend/src/packages/spaces/`, `shared/src/packages/spaces/`;
migration `0016`). A space's members get its documents through
`document_members`, so every reader of access (documents, history, comments,
rooms, tickets) stays as it was. A row now has two sources, `direct_role`
(the document's link or the owner's change, ADR-0008) and `space_role` (the
membership of the document's space), and `role` stays the effective one:
`editor` if either is, else `viewer`. The database holds it: checks on both
sources, "at least one source" (`document_members_has_source`) and
`document_members_role_valid_sources` (`role` is the higher of the two; named
to sort after `document_members_role_valid`, which PostgreSQL checks first, so
a role outside the two roles is still refused by that one). The migration
copies `role` into `direct_role`; a writer that sets only `role` now fails.
Document routes change only `direct_role`: `PATCH /documents/:id/members/:userId`
sets it (and makes a direct role for a member of the space only), a join by
the document's link takes the higher direct role, and `DELETE` clears it —
a member of the space keeps the row with the space's role and the connections
get `onRoleChanged`, not a removal. Tables `space_members` `(space_id,
user_id)`, `role`, `created_at`, index `user_id`) and `space_share_links`
(`space_id` primary key, unique `token` from the token package, stored as
is, `role`). The owner's routes (404 with no access, 403 for a member, `{ role
}` bodies at most 1 KiB, `z.strictObject`): `GET /spaces/:id/sharing` (`{ link,
members: [{ userId, email, role, joinedAt }] }`, the only place a member's
email is read), `PUT /spaces/:id/share-link`, `POST …/share-link/regenerate`
(404 with no link), `DELETE …/share-link` (204), `PATCH` and `DELETE
/spaces/:id/members/:userId` (204 also for a user who is no member).
`POST /space-links/:token/join` → `{ spaceId, access }` (a token not of the
43-character base64url shape is 404 with no query; the owner writes nothing
and is told `owner`; a link never lowers a role; a join with the role already
held writes nothing); the page `/space-invite/[token]` and its `Sec-Fetch-Site`
rule are described in "Space access in the interface" below. 50 members (`SpaceRule.MEMBERS_MAX`), counted under the
space row `FOR UPDATE`; a refusal is 409 `member-limit`. `GET /spaces` now
also lists the spaces the user is a member of, each space with `access`
(`owner` or the member's role) and `owner: { fullName }`, never the members
or an email.

One recompute (`SpaceAccessRepository.recompute`, `SpaceAccessService`)
writes the space role of the covered documents with set statements, not a
loop: a join, a role change or a removal covers the documents of the space
for one user (locked first, `FOR KEY SHARE` in id order, in a statement of its
own so the next ones read what the writers of `last_history_sequence` have
committed); a move between spaces covers the documents that changed space
(held `FOR UPDATE` by the move). Rows of the covered documents are read
`FOR UPDATE` in key order for the old roles, then `INSERT … SELECT … ON
CONFLICT DO UPDATE` sets `space_role` (a new row takes `history_floor =
last_history_sequence + 1`, an existing row keeps its floor), then a row with
no direct role and no membership is deleted and one with a direct role keeps
it; the pairs whose effective role changed are returned. After the commit
`SpaceAccessService.announce` calls the room registry (the listener is set by
the collaboration barrel, as document-sharing's): no role left is
`onMemberRemoved` (4403), another role or a new row is `onRoleChanged` (4000
where a connection had another role), the same role calls nobody, the owner
is never called, a throwing listener is logged with `toSafeLogEntry`. `FOR
KEY SHARE`, not `FOR UPDATE`, because the room's ordinary write must not wait
(the reason of `document-comment.repository.ts`'s no lock): only the first
write of an opened room (`ensureBaseline`, `FOR UPDATE`) waits for a running
recompute. Trash and archive change no row: a member does not see a document
in Trash (`trashed_at is null`), and it comes back with Restore. For the
listed ids the recompute filters `document_members` by id directly:
through `documents` the planner read all of the table once the statistics
knew its size. Space in the lists: `space` is filled for the owner and for a
member of the space; the filter `?space=` takes the owner or a member.

Cost, measured by `pnpm --filter @driftless/backend bench:spaces` (ticket
spaces/03, test database, 2000 documents, 50 members; the script tags its
users and deletes only them; the ticket's result holds the output): the 50th
member's join writes 2000 rows in 49 ms (median, p95 58), the removal takes 18
ms; a move of 50 documents with 49 members writes 2450 rows, in 64 ms and out
17 ms; the room's ordinary write is 0.6 ms alone and 0.7 ms (p95 1.7) while a
join or removal runs; the first write of an opened room waits for the
recompute, 32 ms median against 1.3 ms; 1950 `onRoleChanged` calls on the
registry take 4 ms; `GET /documents?space=` 10 ms for the owner, 39 ms for a
member (page of 24). So `SpaceRule.DOCUMENTS_MAX` stays 2000 and the
recompute is not split into batches.

Spaces on the Documents screen and in the editor (ADR-0020; ticket
spaces/04; `frontend/src/packages/spaces/`, `libs/components/spaces-nav/`,
`libs/components/move-documents-dialog/`, `get-documents-place.helper.ts`).
The owner's part; a space the user was invited to and sharing are "Space access in the interface"
below.
Server actions (`documentsMoveAction`, `spaceCreateAction`,
`spaceRenameAction`, `spaceDeleteAction`, `spaceFolderCreateAction`,
`…RenameAction`, `…DeleteAction`) go through `requestSpaces`: ids checked as
UUIDs, bodies and answers with the shared schemas, a 401 to
`/session-expired?next=`, the 409 `SpaceErrorCode`s and 404/403/422 to
reasons, a call that never reached the backend is `unreachable`. The page
reads `GET /spaces` once per render (`getSpaces`). The sidebar's "Spaces"
section (`SpacesNav`, under Trash, on the Documents screen and in the
editor) lists the user's spaces as links to `/?space=<id>`, a button with
`aria-expanded` opens a space's folders (`/?space=<id>&folder=<id>`), the
current place has `aria-current="page"`, "New space" and each place's "…"
menu create, rename and delete (the owner; a non-empty space is refused by
the backend and the refusal is explained, deleting a folder warns that its
documents go to the space root). A place screen is "All documents" with
`space` / `folder` in the URL after `view` (`getDocumentsPath`:
`tab`, `view`, `space`, `folder`, `q`, …; read by `getDocumentsQuery`, kept by
filters, sort, search, view and pages, dropped by the tab links); the
heading is the space's or folder's name (a folder shows its space as a
link). `space` / `folder` are the list's baseline, not a filter: the count
reads "N documents" and `hasDocumentsFilters` ignores them, and an empty
place has its own empty state ("This space is empty" / "This folder is empty",
with "New document", which creates the document in that place; see
"Creating a document in a space or folder"). A place the user does not own any more is redirected
to the screen without it (`getDocumentsPlace`). "Move to…" (selection
bar, row and tile "…" menus, the editor's options menu on a stored
document) opens `MoveDocumentsDialog` (places with a search: "No space",
spaces, folders); one `POST /documents/move` for the selection, then
`router.refresh()` in a transition and a toast with Undo (8 s), which sends
each document back to its previous place (grouped by place, so a mixed
selection takes several requests); while a request is out the screen is
locked as for archive actions and the dialog does not close. A 404, 403 or
409 is a toast per reason and refreshes the list. "Space" is a table column
(`DOCUMENTS_COLUMNS`, shown by default, after "Access"; a cookie written before
it reads as before with the column shown), the place with a link to its
screen, empty for a document in no space. The editor's breadcrumbs read
"Documents › Space › Folder ›" with links to those screens.

Creating a document in a space or folder (ADR-0020, decision 3). `POST
/documents` takes an optional `spaceId` and `folderId` beside `state` and
`draftId` (`documentCreateValidationSchema`: UUIDs, lowercased, `folderId`
`null` or left out for the space's root and only with a `spaceId`, else 422).
With a `spaceId`, `DocumentService.create` inserts the document and runs the
move's own `moveOnce` on it in one transaction (the INSERT and its history
baseline are a savepoint of it): the same lookup of the target among the
caller's own spaces, the same locks, the same `document-limit` count and the
same `recomputeDocuments`, so the document ends exactly as one created and
then moved, the space members' `document_members` rows and
`history_floor` included, and `announce` runs after the commit. The refusals
are the move's: a space or folder the caller does not own (a space they are
only a member of, even as an editor, someone else's, a missing one, a folder
of another space) is the same 404 body as `POST /documents/move` gives, and a
full space is 409 `document-limit`; nothing is written then, the draft id
stays free. A repeat of a draft that already has a document (200) places
nothing: the first request placed it, and the owner may have moved it since.
The 201 answer carries the place in `space` (read as `GET /documents/:id`
reads it). On the Documents screen of the user's own space or folder every
"New document" — the sidebar's (`AppSidebar`'s `newDocumentPlace`), the
table's row and the empty state's — leads to `getNewDocumentPath(draftId,
place)`, `/documents/new?draft=<id>&space=<id>[&folder=<id>]`
(`getNewDocumentPlace`: the place on screen when its `access` is `owner`,
else `null`); the empty state then reads "Documents you create here or move
here with “Move to…”". A space the user was invited to, and every screen
with no place, give the bare draft path as before: the backend would refuse
a member's create. `NewDocumentEditorPage` reads `space` / `folder` with the
create schema's fields (`getDraftPlace`: a `space` that is no UUID is no
place, a `folder` that is no UUID the root), `DocumentSaveProvider` keeps the
first value for its life (`place`, `draftPlace` in the context) and sends it
with every create, and `NewDocumentWorkspace`'s rewrite of a bare address
keeps it. The draft's local copy (`draft:<id>`) keeps the place too
(`draft.place` in the record's head, absent on a draft of no place and on an
older record): the offline draft page (`OfflineDraft`) reads it from its
address like the online page, and the Offline screen's "Not created yet"
tile (`OfflineDraftTile`, `PendingDraft.place`) links the draft back with
`&space=&folder=`, so a draft typed with no network in a space and reopened
from there is still created in that space. `documentCreateAction` sends a
draft whose place is refused (404 or 409) once more without the place, so a
space or folder deleted while the draft was open, or a full space, creates
the document in no space instead of leaving the text stuck in an unsaved
draft. The answer then carries `placeRefused` (`place-unavailable` for 404,
`space-full` for 409), and the editor shows a toast
(`PLACE_REFUSED_MESSAGES`, sonner, not blocking): "This space is full, so the
document was created in Documents." or "The space or folder is no longer
available, so the document was created in Documents.". Import
(`ImportDocumentsDialog`) still creates and then moves.

Space access in the interface (ADR-0020, decision 4; ticket spaces/05;
`frontend/src/libs/components/space-share-dialog/`, `frontend/src/_pages/space-invite/`,
`frontend/src/packages/spaces/`). "Share space" (`SpaceShareDialog`, a shadcn
`Dialog`, for the owner only) opens from the space's "…" menu in the sidebar
("Share") and from the "Share" button in the header of the space's screen
(`SpaceShareButton`); it is mounted to open, so every opening reads
`GET /spaces/:id/sharing` (`spaceSharingGetAction`), and it is built as the
editor's Share dialog: "Anyone with the link" (`Switch`; turning off asks in
an `AlertDialog`), the link's role (`Select`), the absolute link
(`window.location.origin` + `getSpaceInvitePath`, `/space-invite/<token>`) with
"Copy link", "Reset link" behind an `AlertDialog`, and the members with a role
`Select` and "Remove". Remove asks first: the member loses access to every
document of the space except those shared with them separately. One change at
a time: while a request is out every control that changes the sharing, and
"Copy link", is `aria-disabled` and ignored, the notice line says "Saving…",
the dialog does not close (Escape and the close button are ignored), and it
shows only what the backend answered; a refusal (`member-limit`, 403, 404) is
in a `role="alert"` and changes nothing. Focus: the dialog on open, the switch
once loaded, the list's heading after Remove. The server actions
(`spaceShareLinkUpdateAction`, `…RegenerateAction`, `…DeleteAction`,
`spaceMemberUpdateAction`, `…DeleteAction`) go through `requestSpaces`, which
checks every id as a UUID, and `member-limit` is a reason of its own.
`/space-invite/[token]` (`AppRoute.SPACE_INVITE`, signed-in in
`APP_ROUTE_ACCESS`: a signed-out visitor goes to `/sign-in?next=`) is a server
component built as `/share/[token]`: it joins at once, `joinSpaceLink`
(`POST /space-links/:token/join`), only when `Sec-Fetch-Site` is
`same-origin` or `none` and redirects to `/?space=<id>`; `cross-site`,
`same-site` and no header get "You've been invited to a space" with "Open
space", a form posting `spaceLinkJoinAction` (token bound on the server and
checked again against the 43-character shape; Next's Origin check guards it);
a 404 is "This link no longer works" with status 200; a 401 goes to
`/session-expired?next=/space-invite/<token>`. A member's view: `GET /spaces`
also answers the spaces the user was invited to, and `SpacesNav` lists them
with `title` "<name> · shared by <owner>", with folders, but without the "…"
menus and "New folder"; their screen (`/?space=<id>`) opens as for the owner,
without "Share" and with "Shared by <owner>, can view / can edit" beside the
count; "Move to…" lists only the user's own spaces (`getMovePlaces`), and
the backend already refuses the rest. A document the member reads carries its
place in the lists and in `GET /documents/:id`; a user who is only a member of
the document gets none. The editor's Share dialog marks a member whose role
comes in part from the space: "Via <space>", with a line that says "Remove"
takes away only the role given there (`directRole`), and a member with no
direct role has no "Remove" at all ("Access comes from the space; remove them
there"). "Move to…" warns before the request when a source space has members
(`spaceSharingGetAction` of each source space, read when the dialog opens): "N
people have access to “<space>” and will lose access to the moved documents,
except those shared with them separately", not shown for a move inside the
same space or into the same one, and a cautious line when the members could
not be read. Losing access: an open editor gets the existing final status
`access-revoked` (4403, "Save as a copy" for a local copy, ADR-0014); an open
space screen loads again to the screen without the space (the stale-place
redirect of `getDocumentsPlace`, as for a deleted space).
