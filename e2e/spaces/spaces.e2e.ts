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

// Ticket spaces/06: spaces through the real screens (ADR-0020). An owner and
// a member who joins by the space link, in two browser contexts, a real
// backend and `next dev`, both from playwright.config.ts. Event order:
//   the owner creates a space and a folder in the sidebar -> moves two
//   documents into it with "Move to…" (table, then the folder) -> turns the
//   space link on in "Share space" -> the member opens the link, sees the
//   space in the sidebar and its documents, and edits one live with the owner
//   -> the owner takes that document out of the space from the editor's
//   menu: the member's editor shows the final status and the document is
//   gone from the member's list -> the owner removes the member, and the
//   member's open space screen goes back to the screen without it (a
//   redirect, not a 404).

const BACKEND = process.env["E2E_BACKEND_ORIGIN"] ?? "";
const FRONTEND = process.env["E2E_FRONTEND_ORIGIN"] ?? "";
const TAG = process.env["E2E_RUN_TAG"] ?? "";
const SCREENSHOTS = join(import.meta.dirname, "results/screenshots");

type User = { id: string; token: string };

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
    email: `e2e-spaces-${TAG}-${crypto.randomUUID()}@example.com`,
    password: "lovelace1",
    hasAcceptedTerms: true,
  });
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };

  return { id: body.user.id, token: body.session.token };
};

const contentOf = (title: string, text: string): DocumentContent =>
  sanitizeDocumentContent(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: title }],
        },
        { type: "paragraph", content: [{ type: "text", text }] },
      ],
    }),
  );

const createDocument = async (
  owner: User,
  title: string,
  text: string,
): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    contentOf(title, text),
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
  await page.waitForTimeout(700);
  await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
};

const editorOf = (page: Page) => page.locator(".ProseMirror").first();

const typeAtEnd = async (page: Page, value: string): Promise<void> => {
  await editorOf(page).locator("p").last().click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
  await page.keyboard.type(value);
};

// "Move to…" dialog: pick a place by its name and confirm.
const moveTo = async (page: Page, place: string): Promise<void> => {
  const dialog = page.getByRole("dialog", { name: "Move to…" });

  await expect(dialog).toBeVisible();
  await dialog.getByRole("radio", { name: place }).check();
  await dialog.getByRole("button", { name: "Move", exact: true }).click();
  await expect(dialog).toHaveCount(0);
};

test("an owner shares a space, a member edits in it, and loses the document when it moves out", async ({
  browser,
}) => {
  const owner = await signUp("Ada Owner");
  const member = await signUp("Eve Member");
  const roadmap = `Roadmap ${TAG}`;
  const notes = `Notes ${TAG}`;
  const roadmapId = await createDocument(owner, roadmap, "alpha");

  await createDocument(owner, notes, "bravo");

  const ownerSide = await openContext(browser, owner);
  const memberSide = await openContext(browser, member);
  const ownerPage = ownerSide.page;
  const memberPage = memberSide.page;

  // 1. The owner creates a space and a folder in the sidebar.
  await ownerPage.goto(`${FRONTEND}/?view=table`);
  await ownerPage.getByRole("button", { name: "New space" }).click();
  await ownerPage.getByLabel("Name").fill("Design team");
  await ownerPage.getByRole("button", { name: "Create" }).click();
  await expect(
    ownerPage.getByRole("link", { name: "Design team" }),
  ).toBeVisible();
  await ownerPage
    .getByRole("button", { name: "More options for Design team" })
    .click();
  await ownerPage.getByRole("menuitem", { name: "New folder" }).click();
  await ownerPage.getByLabel("Name").fill("Drafts");
  await ownerPage.getByRole("button", { name: "Create" }).click();
  await expect(
    ownerPage.getByRole("button", { name: "Folders in Design team" }),
  ).toBeVisible();
  await shot(ownerPage, "01-owner-space-and-folder");

  // 2. Both documents go into the space with "Move to…" from the table.
  await ownerPage.getByLabel(`Select ${roadmap}`).check();
  await ownerPage.getByLabel(`Select ${notes}`).check();
  await ownerPage.getByRole("button", { name: "Move to…" }).click();
  await moveTo(ownerPage, "Design team");
  await ownerPage
    .getByRole("complementary")
    .getByRole("link", { name: "Design team" })
    .click();
  await expect(ownerPage).toHaveURL(/[?&]space=/);
  await ownerPage.goto(`${ownerPage.url()}&view=table`);
  await expect(
    ownerPage.getByRole("heading", { name: "Design team" }),
  ).toBeVisible();
  await expect(ownerPage.getByRole("link", { name: roadmap })).toBeVisible();
  await expect(ownerPage.getByRole("link", { name: notes })).toBeVisible();

  // ...and one of them on into the folder.
  await ownerPage.getByLabel(`Select ${notes}`).check();
  await ownerPage.getByRole("button", { name: "Move to…" }).click();
  await moveTo(ownerPage, "Drafts");
  await ownerPage
    .getByRole("complementary")
    .getByRole("link", { name: "Drafts" })
    .click();
  await expect(ownerPage).toHaveURL(/[?&]folder=/);
  await expect(ownerPage.getByRole("link", { name: notes })).toBeVisible();
  await expect(ownerPage.getByRole("link", { name: roadmap })).toHaveCount(0);
  await ownerPage
    .getByRole("complementary")
    .getByRole("link", { name: "Design team" })
    .click();
  await expect(ownerPage).not.toHaveURL(/[?&]folder=/);
  await shot(ownerPage, "02-owner-space-screen");

  // 3. The owner turns the space link on and reads it.
  await ownerPage.getByRole("button", { name: "Share", exact: true }).click();

  const dialog = ownerPage.getByRole("dialog", { name: /Share/ });

  await dialog.getByRole("switch", { name: "Anyone with the link" }).click();

  const linkField = dialog.getByLabel("Space link");

  await expect(linkField).toHaveValue(/\/space-invite\//);

  const linkUrl = await linkField.inputValue();
  const linkToken = linkUrl.split("/").pop() ?? "";

  await shot(ownerPage, "03-owner-share-space");

  // The link gives view access; the owner raises it to editor.
  expect(
    (
      await api(
        "PUT",
        `/spaces/${new URL(ownerPage.url()).searchParams.get("space")}/share-link`,
        owner.token,
        { role: "editor" },
      )
    ).status,
  ).toBe(200);
  await ownerPage.keyboard.press("Escape");

  // 4. The member opens the link: the space is in the sidebar, with the
  // document; both edit it live.
  await memberPage.goto(linkUrl);
  await expect(memberPage).toHaveURL(/[?&]space=/);

  const spaceId = new URL(memberPage.url()).searchParams.get("space") ?? "";

  expect(linkToken.length).toBe(43);
  await expect(
    memberPage.getByRole("link", { name: /Design team/ }).first(),
  ).toBeVisible();
  await expect(
    memberPage.getByText(/documents · Shared by Ada Owner, can edit/),
  ).toBeVisible();
  await expect(memberPage.getByRole("link", { name: roadmap })).toBeVisible();
  await shot(memberPage, "04-member-space-screen");

  const documentUrl = `${FRONTEND}/documents/${roadmapId}`;

  await ownerPage.goto(documentUrl);
  await memberPage.getByRole("link", { name: roadmap }).click();
  await memberPage.waitForURL(documentUrl);
  for (const page of [ownerPage, memberPage]) {
    await expect(editorOf(page)).toContainText("alpha");
    await expect(
      page.getByText("Saved", { exact: true }).first(),
    ).toBeVisible();
  }

  await typeAtEnd(memberPage, "member-edit");
  await expect(editorOf(ownerPage)).toContainText("member-edit");
  await typeAtEnd(ownerPage, "owner-edit");
  await expect(editorOf(memberPage)).toContainText("owner-edit");
  await shot(memberPage, "05-member-edits");

  // 5. The owner takes the document out of the space from the editor.
  await ownerPage.getByRole("button", { name: "More options" }).click();
  await ownerPage.getByRole("menuitem", { name: "Move to…" }).click();
  await moveTo(ownerPage, "No space");

  // The member's editor reaches the final status and the list loses it.
  await expect(
    memberPage.getByText("You no longer have access to this document."),
  ).toBeVisible({ timeout: 30_000 });
  await shot(memberPage, "06-member-final-status");
  await memberPage.goto(`${FRONTEND}/?space=${spaceId}`);
  await expect(memberPage.getByRole("link", { name: roadmap })).toHaveCount(0);
  expect(
    (await api("GET", `/documents/${roadmapId}`, member.token)).status,
  ).toBe(404);

  // 6. The owner removes the member; the member's space screen goes back to
  // the screen without the space (a redirect, not a 404 page).
  expect(
    (
      await api(
        "DELETE",
        `/spaces/${spaceId}/members/${member.id}`,
        owner.token,
      )
    ).status,
  ).toBe(204);
  await memberPage.goto(`${FRONTEND}/?space=${spaceId}`);
  await expect(memberPage).not.toHaveURL(/space=/);
  await expect(
    memberPage.getByRole("link", { name: /Design team/ }),
  ).toHaveCount(0);
  await shot(memberPage, "07-member-after-removal");

  await ownerSide.context.close();
  await memberSide.context.close();
});
