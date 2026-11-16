import { join } from "node:path";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Page,
  test,
} from "@playwright/test";
import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  encodeCollaborationState,
  sanitizeDocumentContent,
} from "@shared/index";
import * as Y from "yjs";

// Ticket notifications/07: the notification centre through the real screens
// (ADR-0021). An owner and a viewer in two browser contexts, a real backend
// and `next dev`, both from playwright.config.ts. The viewer never opens the
// document until the end: everything it learns comes from the bell. Event
// order:
//   the viewer joins by the document link and opens the Documents screen:
//   the bell counts the access -> "Mark all as read" -> the owner selects a
//   phrase, types "@Ev" in a new comment, picks the viewer from the list and
//   sends -> the viewer's next poll (the 30 s timer: nothing nudges it) shows
//   the mention -> the viewer replies in the thread, the owner replies back
//   -> the viewer's bell counts the reply (the window gets focus, as a user
//   coming back to it) -> the viewer opens the mention row, which marks it
//   read and opens the document -> the owner raises the viewer to editor:
//   one more item -> back on the Documents screen the owner removes the
//   viewer, and the list loses every item and every trace of the title.

const BACKEND = process.env["E2E_BACKEND_ORIGIN"] ?? "";
const FRONTEND = process.env["E2E_FRONTEND_ORIGIN"] ?? "";
const TAG = process.env["E2E_RUN_TAG"] ?? "";
const SCREENSHOTS = join(import.meta.dirname, "results/screenshots");

type User = { fullName: string; id: string; token: string };

const api = async (
  method: string,
  path: string,
  token?: string,
  body?: unknown,
): Promise<Response> =>
  await fetch(`${BACKEND}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token === undefined ? {} : { authorization: `Bearer ${token}` }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });

const signUp = async (fullName: string): Promise<User> => {
  const response = await api("POST", "/auth/sign-up", undefined, {
    fullName,
    email: `e2e-notifications-${TAG}-${crypto.randomUUID()}@example.com`,
    password: "lovelace1",
    hasAcceptedTerms: true,
  });
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };

  return { fullName, id: body.user.id, token: body.session.token };
};

const text = (value: string) => ({ type: "text", text: value });

const plan = (title: string): DocumentContent =>
  sanitizeDocumentContent(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [text(title)] },
        { type: "paragraph", content: [text("alpha beta gamma delta")] },
      ],
    }),
  );

const createDocument = async (owner: User, title: string): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    plan(title),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );

  const response = await api("POST", "/documents", owner.token, {
    state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
  });

  return ((await response.json()) as { id: string }).id;
};

const openContext = async (
  browser: Browser,
  user: User,
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });

  await context.addCookies([
    { name: "session", value: user.token, url: FRONTEND },
  ]);

  return { context, page: await context.newPage() };
};

const shot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
};

const editorOf = (page: Page) => page.locator(".ProseMirror").first();

// Selects `length` characters of the document from `offset` characters into
// the first occurrence of `phrase`, through the editor itself.
const select = async (
  page: Page,
  phrase: string,
  offset = 0,
  length = 0,
): Promise<void> => {
  await page.evaluate(
    ({ length: count, offset: shift, phrase: needle }) => {
      const root = document.querySelector(".ProseMirror") as
        | (HTMLElement & {
            editor?: {
              commands: {
                focus: () => boolean;
                setTextSelection: (range: {
                  from: number;
                  to: number;
                }) => boolean;
              };
              state: {
                doc: {
                  descendants: (
                    callback: (
                      node: { isText: boolean; text?: string },
                      at: number,
                    ) => boolean | undefined,
                  ) => void;
                };
              };
            };
          })
        | null;
      const editor = root?.editor;

      if (editor === undefined) throw new Error("no editor");

      let from = -1;

      editor.state.doc.descendants((node, at) => {
        if (from === -1 && node.isText && node.text?.includes(needle)) {
          from = at + (node.text?.indexOf(needle) ?? 0) + shift;
        }

        return from === -1;
      });

      if (from === -1) throw new Error(`"${needle}" not found`);

      editor.commands.focus();
      editor.commands.setTextSelection({ from, to: from + count });
    },
    { length, offset, phrase },
  );
};

const bellOf = (page: Page) =>
  page.getByRole("button", { name: /^Notifications/ });

const popoverOf = (page: Page) =>
  page.getByRole("dialog", { name: "Notifications" });

// A user coming back to the window: the poll reads at once, but never closer
// than 5 s to the previous read, so the check repeats until the bell shows
// what the server holds.
const expectBell = async (page: Page, name: string): Promise<void> => {
  await expect
    .poll(
      async () => {
        await page.evaluate(() => {
          window.dispatchEvent(new Event("focus"));
        });

        return await bellOf(page).getAttribute("aria-label");
      },
      { intervals: [1500], timeout: 40_000 },
    )
    .toBe(name);
};

const openBell = async (page: Page): Promise<void> => {
  await bellOf(page).click();
  await expect(popoverOf(page)).toBeVisible();
};

const closeBell = async (page: Page): Promise<void> => {
  await page.keyboard.press("Escape");
  await expect(popoverOf(page)).toHaveCount(0);
};

test("a viewer who never opened the document is told of a mention, a reply, a raise and the loss of access, and the list never names the document afterwards", async ({
  browser,
}) => {
  const owner = await signUp("Ada Owner");
  const viewer = await signUp("Eve Viewer");
  const title = `Notes ${TAG}`;
  const documentId = await createDocument(owner, title);
  const documentUrl = `${FRONTEND}/documents/${documentId}`;
  const link = (await (
    await api("PUT", `/documents/${documentId}/share-link`, owner.token, {
      role: "viewer",
    })
  ).json()) as { token: string };

  expect(
    (await api("POST", `/share-links/${link.token}/join`, viewer.token)).status,
  ).toBe(200);

  const ownerSide = await openContext(browser, owner);
  const viewerSide = await openContext(browser, viewer);
  const ownerPage = ownerSide.page;
  const viewerPage = viewerSide.page;

  // 1. The viewer's Documents screen: the bell holds the access, the list
  // says so, and "Mark all as read" empties the badge.
  await viewerPage.goto(`${FRONTEND}/`);
  await expect(bellOf(viewerPage)).toHaveAttribute(
    "aria-label",
    "Notifications, 1 unread",
  );
  await openBell(viewerPage);
  await expect(popoverOf(viewerPage)).toContainText(
    "You were given access (Can view)",
  );
  await expect(popoverOf(viewerPage)).toContainText(title);
  await shot(viewerPage, "01-viewer-access-notification");
  await popoverOf(viewerPage)
    .getByRole("button", { name: "Mark all as read" })
    .click();
  await expect(bellOf(viewerPage)).toHaveAttribute(
    "aria-label",
    "Notifications, 0 unread",
  );
  await closeBell(viewerPage);

  // 2. The owner comments on "beta" and mentions the viewer from the list.
  await ownerPage.goto(documentUrl);
  await expect(editorOf(ownerPage)).toContainText("alpha beta gamma delta");
  await select(ownerPage, "beta", 0, 4);
  await ownerPage.keyboard.press("ControlOrMeta+Alt+m");

  const panel = ownerPage.getByRole("complementary", { name: "Comments" });
  const field = panel.getByLabel("New comment");

  await expect(panel).toBeVisible();
  await field.click();
  await field.pressSequentially("@Ev");
  await ownerPage.getByRole("option", { name: "Eve Viewer" }).click();
  await field.pressSequentially("could you check this?");
  await shot(ownerPage, "02-owner-mentions-the-viewer");

  const sent = Date.now();

  await panel.getByRole("button", { name: "Comment", exact: true }).click();
  await expect(panel.getByRole("article")).toContainText("Eve Viewer");

  // 3. The viewer's bell learns of it by its own timer (no event nudges it:
  // the page has no document open), within one 30 s period.
  await expect(bellOf(viewerPage)).toHaveAttribute(
    "aria-label",
    "Notifications, 1 unread",
    { timeout: 45_000 },
  );
  console.log(
    `time from the mention to the viewer's badge (30 s timer): ${String(Date.now() - sent)} ms`,
  );
  await openBell(viewerPage);
  await expect(popoverOf(viewerPage)).toContainText("Ada Owner mentioned you");
  await expect(popoverOf(viewerPage)).not.toContainText("could you check");
  await shot(viewerPage, "03-viewer-mention-notification");
  await closeBell(viewerPage);

  // 4. The viewer replies in the thread (a viewer may comment), the owner
  // replies back: the viewer wrote in the thread, so a reply comes to them.
  const threads = (await (
    await api("GET", `/documents/${documentId}/comments`, viewer.token)
  ).json()) as { threads: { id: string }[] };
  const threadId = threads.threads[0]?.id ?? "";

  expect(threadId).not.toBe("");

  const reply = async (user: User, body: string): Promise<void> => {
    const response = await api(
      "POST",
      `/documents/${documentId}/comments/${threadId}/comments`,
      user.token,
      { requestId: crypto.randomUUID(), body },
    );

    expect(response.status).toBe(201);
  };

  await reply(viewer, "On it.");
  await reply(owner, "Thanks, take your time.");
  await reply(owner, "No rush at all.");
  await expectBell(viewerPage, "Notifications, 2 unread");
  await openBell(viewerPage);
  await expect(popoverOf(viewerPage)).toContainText(
    "2 new replies from Ada Owner",
  );
  await expect(popoverOf(viewerPage)).toContainText("Ada Owner mentioned you");
  await expect(popoverOf(viewerPage)).not.toContainText("take your time");
  await shot(viewerPage, "04-viewer-merged-reply");

  // 5. Opening the mention row marks it read and goes to the document.
  await popoverOf(viewerPage)
    .getByRole("link", { name: /Ada Owner mentioned you/ })
    .click();
  await viewerPage.waitForURL(documentUrl);
  await expect(editorOf(viewerPage)).toContainText("alpha beta gamma delta");
  await expectBell(viewerPage, "Notifications, 1 unread");
  await shot(viewerPage, "05-viewer-opened-the-mention");

  // 6. The owner raises the viewer to editor: one more item, with the role.
  expect(
    (
      await api(
        "PATCH",
        `/documents/${documentId}/members/${viewer.id}`,
        owner.token,
        { role: "editor" },
      )
    ).status,
  ).toBe(200);
  await expectBell(viewerPage, "Notifications, 2 unread");
  await openBell(viewerPage);
  await expect(popoverOf(viewerPage)).toContainText(
    "You were given access (Can edit)",
  );
  await shot(viewerPage, "06-viewer-raised-to-editor");
  await closeBell(viewerPage);

  // 7. The viewer is back on the Documents screen; the owner removes them.
  // The list loses every item and nothing of the document is left in it.
  await viewerPage.goto(`${FRONTEND}/`);
  await expect(bellOf(viewerPage)).toHaveAttribute(
    "aria-label",
    "Notifications, 2 unread",
  );
  expect(
    (
      await api(
        "DELETE",
        `/documents/${documentId}/members/${viewer.id}`,
        owner.token,
      )
    ).status,
  ).toBe(204);
  await expectBell(viewerPage, "Notifications, 0 unread");

  // A fresh load of the Documents screen: the card of the document is gone
  // from the list too, and the empty bell stands on a screen that never
  // held it.
  await viewerPage.reload();
  await expect(
    viewerPage.getByRole("heading", { name: "All documents" }),
  ).toBeVisible();
  await expect(viewerPage.getByRole("link", { name: title })).toHaveCount(0);
  await openBell(viewerPage);
  await expect(popoverOf(viewerPage)).toContainText("No notifications yet");
  await expect(popoverOf(viewerPage)).not.toContainText(title);
  await shot(viewerPage, "07-viewer-after-losing-access");

  const left = await api("GET", "/notifications", viewer.token);

  expect(left.status).toBe(200);
  expect(await left.text()).not.toContain(title);

  await ownerSide.context.close();
  await viewerSide.context.close();
});
