# Critic: notifications — 2026-11-16

Plan: `.scratch/notifications/spec.md`
Verdict: Split — ticket 03 carries four producers in four packages plus the whole mentions feature, and ticket 06 (email) is a second, separable delivery feature that sends to unverified addresses.

## Objections

### 1. Ticket 03 carries two independent changes across five packages

Fact: `.scratch/notifications/issues/03-notification-producers-and-mentions.md:15-20` lists in one ticket: listeners in `document-sharing`, `spaces`, `document-versions` and `document-comments` (item 1), recipient rules (2), a new table `document_comment_mentions` with migration and `mentions` in three comment request schemas (3), `GET /documents/:id/mentionable` (4) and mention-versus-reply precedence (5); ticket 05 (`05-mentions-in-comments-ui.md:6`) and ticket 06 (`06-email-delivery.md:6`) both say `Blocked by: 03`.

Judgement: The access, space and restore producers need nothing from the mentions table, and mentions need nothing from them; one ticket makes the whole epic wait for the larger half and breaks the one-ticket-one-reviewable-change size every earlier epic kept (comments had six tickets for storage, API, notice, panel, anchors and tests). Cut it into 03a producers (document access, space access, restore, reply) and 03b mentions (table, schemas, `mentionable`, `mention` type); then 04 can show real data after 03a, 05 depends only on 03b, and 06 only on 03a.

Owner decision:

### 2. The existing access listener cannot say "joined" or "raised", and it also fires for every document of a space

Fact: `backend/src/packages/document-sharing/libs/interfaces/document-access-listener.interface.ts:11-18` says `onRoleChanged` "may name the role the member already had (a join that kept it)" and carries only `{ documentId, userId, role }`, no previous role; `document-sharing.service.ts:182`, `:219` and `:245` call it from `updateMember` (any role, up or down), `deleteMember` (the role kept through a space) and `join` (including a join that kept the role); `backend/src/packages/spaces/space-access.service.ts:15-17` and `:62-79` call the same interface from `announce` once per recomputed (document, user) pair.

Judgement: The spec wants `document-access` only for a first join or a raise (`spec.md:29`) and `space-access` for a space join, but if ticket 03 implements the listener it names as "`IDocumentAccessListener` or a new interface" (`03-…:15`), one space join would write a `document-access` row for every document in the space and a role lowering or an unchanged re-join would also notify. The ticket must say now that it adds a new interface with the previous role (or the repository returns it), and that the space path is not routed into `document-access`; otherwise the first test in ticket 03 ("each type goes to the right people and only them") fails or, worse, is written against the noisy behaviour.

Owner decision:

### 3. Email is built before addresses can be verified and for an epic that does not exist yet

Fact: `spec.md:18` puts "email confirmation" in the `account` epic, there is no `.scratch/account/` folder (`ls .scratch` shows 20 epics, none named `account`), sign-up in `backend/src/packages/auth/auth.service.ts` has no confirmation step, and `06-email-delivery.md:19` sends to `users.email` read "at the moment of sending", with the actor's name in the mail.

Judgement: Anyone can register with another person's address and, with a second account that mentions or shares to the first, make the system mail that person (20 per hour per account, many accounts) a message carrying a name of the attacker's choosing; verification is the control that closes it and it is planned after this epic. The `IMailer` reuse by `account` is also a plan for work nobody has ticketed, so ticket 06 is the part of this epic most likely to be built to a shape `account` then changes. Move 06 out (or after `account`'s verification ticket) and let the epic ship the in-app centre, which meets every acceptance item except the two mail lines.

Owner decision:

## Alternative

Ship 01, 02, 03a, 04, 03b, 05 and 07 (without the SMTP part) as the epic, with the ADR deciding the new access-event interface up front; make email a separate epic or a first ticket of `account` after address verification, reusing the sender timer chain and the `emailed_at` column (already allowed for in the table design of ticket 01 item 5). This is closer to the spec's own option A in fork 6; it is better than the spec's plan because nothing sends to an unverified address.

## What the critic cannot know

- No product analytics: how much a notification centre is wanted compared to mail, and whether the owner has an SMTP server in mind, is not known.
- Whether Bun runs the candidate SMTP library (nodemailer) was not tested; the spec itself defers it to ticket 01.
- The spec says `account` will depend on ticket 06; the owner may have an unwritten `account` plan that already fits it.
- The review did not run any test or the migration; it read the spec, the seven tickets, the listener interfaces and the services named above.

Итог: все три замечания приняты владельцем 2026-11-16 (03 разделён на 03 и 04, слушатель с previousRole, email перенесён в account).
