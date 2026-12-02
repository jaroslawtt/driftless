import { join } from "node:path";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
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

// Ticket account/09: the account epic (ADR-0024) through the real screens.
// An owner and an editor in two browser contexts, a real backend whose mail
// goes to Mailpit (`docker compose up -d`) and `next dev`, all from
// playwright.config.ts. The links come from the mails, read through
// Mailpit's HTTP API (only this run's recipients; nothing is deleted there).
// Event order:
//   the owner, signed out, asks for a reset link -> opens it from the mail,
//   sets a new password, signs in with it -> the editor and the owner have
//   the shared document open: the editor sees the owner in "People in this
//   document" -> the owner renames themself on /settings: the editor's
//   Documents table shows the new name, and the presence shows it from the
//   owner's next connection -> the owner uploads a photo on /settings: the
//   editor's table and presence draw it -> the owner deletes the account:
//   the editor's open document says it was deleted, and a reload is a 404.

const BACKEND = process.env["E2E_BACKEND_ORIGIN"] ?? "";
const FRONTEND = process.env["E2E_FRONTEND_ORIGIN"] ?? "";
const TAG = process.env["E2E_RUN_TAG"] ?? "";
const MAILPIT = process.env["E2E_MAILPIT_URL"] ?? "http://127.0.0.1:8025";
const SCREENSHOTS = join(import.meta.dirname, "results/screenshots");
const PASSWORD = "lovelace1";
const NEW_PASSWORD = "babbage-engine-2";

type User = { email: string; fullName: string; id: string; token: string };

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
  const email = `e2e-account-${TAG}-${crypto.randomUUID()}@example.com`;
  const response = await api("POST", "/auth/sign-up", undefined, {
    fullName,
    email,
    password: PASSWORD,
    hasAcceptedTerms: true,
  });
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };

  return { email, fullName, id: body.user.id, token: body.session.token };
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

type Mail = {
  Bcc: { Address: string }[] | null;
  Cc: { Address: string }[] | null;
  Subject: string;
  Text: string;
  To: { Address: string }[];
};

// Every mail whose recipient holds `fragment` (Mailpit's `to:` matches a
// part of the address).
const mailsTo = async (fragment: string): Promise<Mail[]> => {
  const url = new URL("/api/v1/search", MAILPIT);

  url.searchParams.set("query", `to:"${fragment}"`);
  url.searchParams.set("limit", "200");

  const found = (await (await fetch(url)).json()) as {
    messages: { ID: string }[];
  };

  return await Promise.all(
    found.messages.map(
      async ({ ID }) =>
        (await (
          await fetch(new URL(`/api/v1/message/${ID}`, MAILPIT))
        ).json()) as Mail,
    ),
  );
};

const waitMail = async (address: string, subject: string): Promise<Mail> => {
  let mail: Mail | undefined;

  await expect
    .poll(
      async () => {
        mail = (await mailsTo(address)).find(
          (candidate) =>
            candidate.Subject === subject &&
            candidate.To.some(({ Address }) => Address === address),
        );

        return mail !== undefined;
      },
      { intervals: [250], timeout: 15_000 },
    )
    .toBe(true);

  if (mail === undefined) throw new Error("No mail.");

  return mail;
};

const openContext = async (
  browser: Browser,
  user: User | null,
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });

  if (user !== null) {
    await context.addCookies([
      { name: "session", value: user.token, url: FRONTEND },
    ]);
  }

  return { context, page: await context.newPage() };
};

const shot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
};

const presenceOf = (page: Page): Locator =>
  page.getByRole("list", { name: "People in this document" });

// The owner's picture, wherever it is drawn: the bridge's address with the
// owner's id, loaded (a broken one keeps the initials).
const avatarOf = (scope: Locator, userId: string): Locator =>
  scope.locator(`img[src^="/api/users/${userId}/avatar?v="]`);

const expectLoaded = async (image: Locator): Promise<void> => {
  await expect(image.first()).toBeVisible();
  await expect
    .poll(async () =>
      image.first().evaluate((node) => (node as HTMLImageElement).naturalWidth),
    )
    .toBeGreaterThan(0);
};

test("an owner resets the password from the mail, renames themself, uploads a photo and deletes the account; the editor sees each change and then a deleted document", async ({
  browser,
}) => {
  const owner = await signUp(`Ada ${TAG}`);
  const editor = await signUp(`Bob ${TAG}`);
  const title = `Plan ${TAG}`;
  const documentId = await createDocument(owner, title);
  const documentUrl = `${FRONTEND}/documents/${documentId}`;
  const link = (await (
    await api("PUT", `/documents/${documentId}/share-link`, owner.token, {
      role: "editor",
    })
  ).json()) as { token: string };

  expect(
    (await api("POST", `/share-links/${link.token}/join`, editor.token)).status,
  ).toBe(200);

  // 1. Reset: the owner, signed out in this browser, asks for a link.
  const ownerSide = await openContext(browser, null);
  const ownerPage = ownerSide.page;

  await ownerPage.goto(`${FRONTEND}/forgot-password`);
  await ownerPage.getByLabel("Email").fill(owner.email);
  await ownerPage.getByRole("button", { name: "Send reset link" }).click();
  await expect(ownerPage.getByText("It works for an hour.")).toBeVisible();
  await shot(ownerPage, "01-reset-link-requested");

  const resetMail = await waitMail(owner.email, "Reset your Larption password");
  const resetLink = new RegExp(
    `${FRONTEND.replaceAll(".", "\\.")}/reset-password#token=[A-Za-z0-9_-]{43}`,
  ).exec(resetMail.Text)?.[0];

  expect(resetLink).toBeDefined();

  // The link from the mail: the token leaves the address bar, the new
  // password is set, and the sign-in page says so.
  await ownerPage.goto(resetLink ?? "");
  await ownerPage.getByLabel("New password").fill(NEW_PASSWORD);
  await expect(ownerPage).toHaveURL(`${FRONTEND}/reset-password`);
  await shot(ownerPage, "02-reset-password-form");
  await ownerPage.getByRole("button", { name: "Set new password" }).click();
  await ownerPage.waitForURL(/\/sign-in\?status=password-changed/);
  await expect(
    ownerPage.getByText("Password changed. Sign in with the new password."),
  ).toBeVisible();
  await waitMail(owner.email, "Your password was changed");

  // The old password no longer opens the account; the new one does.
  expect(
    (
      await api("POST", "/auth/sign-in", undefined, {
        email: owner.email,
        password: PASSWORD,
      })
    ).status,
  ).toBe(401);
  await ownerPage.getByLabel("Email").fill(owner.email);
  await ownerPage.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await ownerPage.getByRole("button", { name: "Sign in", exact: true }).click();
  await ownerPage.waitForURL(`${FRONTEND}/`);
  await shot(ownerPage, "03-signed-in-with-new-password");

  // 2. Both open the document: the editor sees the owner by name.
  const editorSide = await openContext(browser, editor);
  const editorPage = editorSide.page;

  await editorPage.goto(documentUrl);
  await ownerPage.goto(documentUrl);
  await expect(presenceOf(editorPage)).toContainText(owner.fullName);

  // 3. The owner renames themself.
  const newName = `Ada Byron ${TAG}`;
  const settings = await ownerSide.context.newPage();

  await settings.goto(`${FRONTEND}/settings`);
  await settings.getByLabel("Full name").fill(newName);
  await settings.getByRole("button", { name: "Save", exact: true }).click();
  await expect(settings.getByText("Name saved.")).toBeVisible();
  await shot(settings, "04-owner-renamed");

  // The editor's Documents table reads the name live.
  const editorList = await editorSide.context.newPage();

  await editorList.goto(`${FRONTEND}/?view=table`);

  const row = editorList.getByRole("row", { name: new RegExp(title) });

  await expect(row).toContainText(newName);
  await expect(row).not.toContainText(owner.fullName);
  await shot(editorList, "05-editor-table-new-name");

  // Presence takes the name of the connection's ticket: from the owner's
  // next connection on.
  await ownerPage.reload();
  await expect(presenceOf(editorPage)).toContainText(newName);
  await expect(presenceOf(editorPage)).not.toContainText(owner.fullName);
  await shot(editorPage, "06-editor-presence-new-name");

  // 4. The owner uploads a photo (any picture: the "Crop photo" dialog opens
  // on its centre square, and Save sends that square encoded again).
  const picture = await editorPage.screenshot({
    clip: { x: 0, y: 0, width: 320, height: 240 },
  });

  await settings
    .locator("input[type=file][accept^=image]")
    .setInputFiles({ name: "me.png", mimeType: "image/png", buffer: picture });

  const crop = settings.getByRole("dialog", { name: "Crop photo" });

  await expect(
    crop.getByRole("application", { name: "Crop area" }),
  ).toBeVisible();
  await crop.getByRole("button", { name: "Save photo" }).click();
  await expect(crop).toBeHidden();
  await expect(settings.getByText("Photo updated.")).toBeVisible();
  await shot(settings, "07-owner-photo-uploaded");

  // The editor's table draws it in "Owner".
  await editorList.reload();
  await expectLoaded(avatarOf(row, owner.id));
  await shot(editorList, "08-editor-table-owner-photo");

  // Presence: from the owner's next connection.
  await ownerPage.reload();
  await expectLoaded(avatarOf(presenceOf(editorPage), owner.id));
  await shot(editorPage, "09-editor-presence-owner-photo");

  // 5. The owner deletes the account. The editor keeps the document open.
  await ownerPage.close();
  await settings
    .getByRole("button", { name: /^Delete account/ })
    .first()
    .click();

  const dialog = settings.getByRole("alertdialog");

  await expect(dialog).toContainText("Documents: 1, 1 of them shared");
  await dialog.getByLabel("Password", { exact: true }).fill(NEW_PASSWORD);
  await dialog.getByLabel("Your email").fill(owner.email);
  await shot(settings, "10-owner-delete-dialog");
  await dialog.getByRole("button", { name: "Delete account" }).click();
  await settings.waitForURL(/\/sign-in\?status=account-deleted/);
  await expect(
    settings.getByText(
      "Your account was deleted, with its documents and spaces.",
    ),
  ).toBeVisible();
  await shot(settings, "11-owner-account-deleted");

  // The editor's open document: the room closed with 4404.
  await expect(
    editorPage.getByText("This document was deleted."),
  ).toBeVisible();
  await shot(editorPage, "12-editor-document-deleted");

  // A reload is the 404 page; the list no longer has it.
  await editorPage.reload();
  await expect(
    editorPage.getByRole("heading", { name: /This document isn.t available/ }),
  ).toBeVisible();
  await shot(editorPage, "13-editor-document-404");
  await editorList.reload();
  await expect(editorList.getByRole("link", { name: title })).toHaveCount(0);

  // One mail of deletion; every mail of the run went to the account it is
  // about and names no document or person.
  await waitMail(owner.email, "Your Larption account was deleted");

  const mails = await mailsTo(`e2e-account-${TAG}-`);

  expect(mails.map(({ Subject }) => Subject).sort()).toEqual([
    "Reset your Larption password",
    "Your Larption account was deleted",
    "Your password was changed",
  ]);

  for (const mail of mails) {
    expect(mail.To.map(({ Address }) => Address)).toEqual([owner.email]);
    expect(mail.Cc ?? []).toEqual([]);
    expect(mail.Bcc ?? []).toEqual([]);

    for (const secret of [title, owner.fullName, newName, editor.fullName]) {
      expect(mail.Text).not.toContain(secret);
    }
  }

  await ownerSide.context.close();
  await editorSide.context.close();
});
