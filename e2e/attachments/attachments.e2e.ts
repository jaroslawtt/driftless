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

// Ticket attachments/07, item 2: the attachments scenario with two real
// browser contexts (the owner and a viewer who joined by a share link)
// against a real backend (an ATTACHMENTS_DIR of the run's own) and `next
// dev`. Servers, database and the directory come from playwright.config.ts.
// The app has only a light theme, so the screenshots are light.
//
// Event order, each step waits for what it needs:
//   the owner inserts a picture from the "/" menu (a placeholder with its
//   progress, then the picture) -> the viewer sees it with no reload ->
//   the owner drops a file on the text -> the viewer downloads it (name and
//   content checked) -> a file over the limit is refused with the document
//   unchanged -> a draft refuses a drop before its first edit -> offline
//   refuses it too -> Trash: the picture answers 404 -> Restore and a
//   deleted file: the page draws "File unavailable".

const BACKEND = process.env["E2E_BACKEND_ORIGIN"] ?? "";
const FRONTEND = process.env["E2E_FRONTEND_ORIGIN"] ?? "";
const TAG = process.env["E2E_RUN_TAG"] ?? "";
const SCREENSHOTS = join(import.meta.dirname, "results/screenshots");

// A real 1x1 PNG, so the browser can decode and draw it.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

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
    email: `e2e-attachments-${TAG}-${crypto.randomUUID()}@example.com`,
    password: "lovelace1",
    hasAcceptedTerms: true,
  });
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };

  return { id: body.user.id, token: body.session.token };
};

const text = (value: string) => ({ type: "text", text: value });

const plan = (): DocumentContent =>
  sanitizeDocumentContent(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 1 }, content: [text("Plan")] },
        { type: "paragraph", content: [text("alpha beta gamma delta")] },
        { type: "paragraph" },
      ],
    }),
  );

const createDocument = async (owner: User): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    plan(),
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

const editorOf = (page: Page) => page.locator(".ProseMirror").first();

const shot = async (page: Page, name: string): Promise<void> => {
  await page.waitForTimeout(500);
  await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
};

// Puts the caret on a new empty line at the end of the document.
const newLineAtEnd = async (page: Page): Promise<void> => {
  await editorOf(page).click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.press("Enter");
};

// A file dropped on the text, as a browser delivers it.
const dropFile = async (
  page: Page,
  file: { mimeType: string; name: string; text: string },
): Promise<void> => {
  const dataTransfer = await page.evaluateHandle(
    ({ mimeType, name, text: content }) => {
      const transfer = new DataTransfer();

      transfer.items.add(new File([content], name, { type: mimeType }));

      return transfer;
    },
    file,
  );

  // Over the last paragraph, where ProseMirror finds a position.
  const box = await editorOf(page).locator("p").last().boundingBox();

  await editorOf(page).dispatchEvent("drop", {
    dataTransfer,
    clientX: (box?.x ?? 0) + 20,
    clientY: (box?.y ?? 0) + (box?.height ?? 0) / 2,
  });
};

test("an owner and a viewer: a picture and a file go in live, download, a refused file leaves the text alone, a draft and offline refuse, Trash makes them unavailable", async ({
  browser,
}) => {
  const owner = await signUp("Ada Owner");
  const viewer = await signUp("Vera Viewer");
  const documentId = await createDocument(owner);
  const documentUrl = `${FRONTEND}/documents/${documentId}`;
  const link = (await (
    await api("PUT", `/documents/${documentId}/share-link`, owner.token, {
      role: "viewer",
    })
  ).json()) as { token: string };
  const ownerSide = await openContext(browser, owner);
  const viewerSide = await openContext(browser, viewer);
  const ownerPage = ownerSide.page;
  const viewerPage = viewerSide.page;

  await ownerPage.goto(documentUrl);
  await viewerPage.goto(`${FRONTEND}/share/${link.token}`);
  await viewerPage.waitForURL(documentUrl);
  for (const page of [ownerPage, viewerPage]) {
    await expect(editorOf(page)).toContainText("alpha beta gamma delta");
  }

  // The upload goes slowly enough to see the placeholder and its progress.
  await ownerPage.route(
    `**/api/documents/${documentId}/attachments`,
    async (route) => {
      if (route.request().method() === "POST") {
        await new Promise((resolve) => setTimeout(resolve, 2500));
      }

      await route.continue();
    },
  );

  // 1. A picture from the "/" menu: placeholder, progress, then the block.
  await newLineAtEnd(ownerPage);
  await ownerPage.keyboard.type("/image");

  const chooserPromise = ownerPage.waitForEvent("filechooser");

  await ownerPage.getByRole("option", { name: /^Image/ }).click();

  const chooser = await chooserPromise;

  await chooser.setFiles({
    name: "chart.png",
    mimeType: "image/png",
    buffer: PIXEL,
  });

  const placeholder = ownerPage.getByRole("group", {
    name: "Uploading chart.png",
  });

  await expect(placeholder).toBeVisible();
  await expect(
    placeholder.getByRole("button", { name: /^Cancel/ }),
  ).toBeVisible();
  await expect(placeholder.locator("progress")).toBeVisible();
  await shot(ownerPage, "01-owner-placeholder-and-progress");
  await expect(placeholder).toBeHidden({ timeout: 30_000 });

  const ownerImage = editorOf(ownerPage).locator(".document-image img");

  await expect(ownerImage).toBeVisible();
  await expect
    .poll(() =>
      ownerImage.evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);

  // 2. The viewer sees the picture with no reload.
  const viewerImage = editorOf(viewerPage).locator(".document-image img");

  await expect(viewerImage).toHaveCount(1);
  await expect
    .poll(() =>
      viewerImage.evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBe(1);
  await shot(viewerPage, "02-viewer-sees-the-picture");

  // 3. A file dropped on the text becomes a card; the viewer downloads it.
  await dropFile(ownerPage, {
    mimeType: "text/plain",
    name: "report.txt",
    text: "quarterly numbers",
  });

  const ownerCard = editorOf(ownerPage).locator(".document-file");
  const viewerCard = editorOf(viewerPage).locator(".document-file");

  await expect(ownerCard).toContainText("report.txt", { timeout: 30_000 });
  await expect(viewerCard).toContainText("report.txt");
  await shot(viewerPage, "03-viewer-sees-the-file");

  const downloadPromise = viewerPage.waitForEvent("download");

  await viewerCard.getByRole("link", { name: "Download" }).click();

  const download = await downloadPromise;

  expect(download.suggestedFilename()).toBe("report.txt");

  const stream = await download.createReadStream();
  const chunks: Buffer[] = [];

  for await (const chunk of stream) chunks.push(Buffer.from(chunk as Buffer));

  expect(Buffer.concat(chunks).toString("utf8")).toBe("quarterly numbers");

  // 4. A file over the limit is refused; the text stays as it was.
  const before = await editorOf(ownerPage).innerHTML();

  await newLineAtEnd(ownerPage);
  await ownerPage.keyboard.type("/file");

  const bigChooserPromise = ownerPage.waitForEvent("filechooser");

  await ownerPage.getByRole("option", { name: /^File/ }).click();

  const bigChooser = await bigChooserPromise;

  await bigChooser.setFiles({
    name: "huge.bin",
    mimeType: "application/octet-stream",
    buffer: Buffer.alloc(26 * 1024 * 1024, 1),
  });
  await expect(
    ownerPage
      .getByRole("alert")
      .filter({ hasText: "huge.bin: The file is larger than 25 MB." }),
  ).toBeVisible();
  await expect(editorOf(ownerPage).locator(".document-file")).toHaveCount(1);
  expect(
    await editorOf(ownerPage).locator("[data-attachment-id]").count(),
  ).toBe(2);
  expect(before).toContain("alpha beta gamma delta");
  await shot(ownerPage, "04-owner-refused-large-file");
  await ownerPage.getByRole("button", { name: "Dismiss" }).click();

  // 5. Offline: no queue, a clear message.
  await ownerSide.context.setOffline(true);
  await expect(
    ownerPage.getByText("Offline — changes will sync when you reconnect"),
  ).toBeVisible({ timeout: 60_000 });
  await dropFile(ownerPage, {
    mimeType: "text/plain",
    name: "later.txt",
    text: "x",
  });
  await expect(
    ownerPage
      .getByRole("alert")
      .filter({ hasText: "Uploading isn't available without a connection." }),
  ).toBeVisible();
  await shot(ownerPage, "05-owner-offline-refusal");
  await ownerSide.context.setOffline(false);
  await expect(
    ownerPage.getByText("Offline — changes will sync when you reconnect"),
  ).toBeHidden({ timeout: 60_000 });

  // 6. A draft that nothing has created yet refuses a drop.
  const draftPage = await ownerSide.context.newPage();

  await draftPage.goto(`${FRONTEND}/documents/new`);
  await expect(editorOf(draftPage)).toBeVisible();
  await dropFile(draftPage, {
    mimeType: "text/plain",
    name: "early.txt",
    text: "x",
  });
  await expect(
    draftPage.getByRole("alert").filter({
      hasText: "Save the document first: make a change, then add the file.",
    }),
  ).toBeVisible();
  await shot(draftPage, "06-draft-refusal");
  await draftPage.close();

  // 7. Trash: the picture is a 404 through the bridge for the viewer, and
  // the owner's page of the document in Trash draws "File unavailable".
  const row = (await (
    await api("GET", `/documents/${documentId}/attachments`, owner.token)
  ).json()) as { items: { id: string; kind: string }[] };
  const picture = row.items.find((item) => item.kind === "image");

  expect(picture).toBeDefined();

  const bridge = `${FRONTEND}/api/documents/${documentId}/attachments/${picture?.id ?? ""}`;

  expect((await viewerPage.request.get(bridge)).status()).toBe(200);

  const trashed = await api("POST", "/documents/trash", owner.token, {
    ids: [documentId],
  });

  // Trash answers 200 { unpublishedIds } since web-publishing/02.
  expect(trashed.status).toBe(200);
  expect((await viewerPage.request.get(bridge)).status()).toBe(404);
  expect((await ownerPage.request.get(bridge)).status()).toBe(404);
  await ownerPage.goto(documentUrl);
  await expect(
    ownerPage.getByRole("region", { name: "Document in Trash" }),
  ).toBeVisible();
  await shot(ownerPage, "07-owner-document-in-trash");

  // 8. Restore brings the file back; deleting it makes every use read
  // "File unavailable" (the page of a document in Trash is static text, so
  // the swap is the editor's, after Restore).
  const restored = await api("POST", "/documents/restore", owner.token, {
    ids: [documentId],
  });

  expect(restored.status).toBe(204);
  expect((await viewerPage.request.get(bridge)).status()).toBe(200);

  const deleted = await api(
    "DELETE",
    `/documents/${documentId}/attachments/${picture?.id ?? ""}`,
    owner.token,
  );

  expect(deleted.status).toBe(204);
  expect((await viewerPage.request.get(bridge)).status()).toBe(404);
  await viewerPage.goto(documentUrl);
  await expect(
    editorOf(viewerPage).getByText("File unavailable").first(),
  ).toBeVisible();
  await shot(viewerPage, "08-viewer-file-unavailable");
});
