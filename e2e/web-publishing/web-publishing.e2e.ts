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

// Ticket web-publishing/06: the web-publishing scenario (ADR-0029) with real
// browser contexts: the owner, a guest in a clean context with no cookie, and
// a second signed-in user, against a real backend (WEB_PUBLISHING_ENABLED, an
// ATTACHMENTS_DIR of the run's own) and `next dev` with the service worker
// switched on for the other pages. Servers, database and the directory come
// from playwright.config.ts. The screenshots are light.
//
// Event order: the owner writes a document with a picture and a file ->
// the globe left of Share ("Publish to web"), its popover's switch, the
// confirmation, "Copy link", the globe now "Published to the web" -> the guest opens
// /p/<token> (headers, HTML without names, no service worker) -> a signed-in
// stranger sees the same page (the picture's revalidation is a 304; a burst
// from one address makes the page "Too many requests", status 200) -> the owner edits, "Update published version"
// -> (a held request shows "Saving…" and the inert controls) -> the guest
// reloads and sees the change -> Settings' "Published pages"
// and "Unpublish" -> the guest sees the 404 page -> publish again, move to
// Trash ("Moved to Trash and unpublished"), Restore: the link stays 404.

const BACKEND = process.env["E2E_BACKEND_ORIGIN"] ?? "";
const FRONTEND = process.env["E2E_FRONTEND_ORIGIN"] ?? "";
const TAG = process.env["E2E_RUN_TAG"] ?? "";
const SCREENSHOTS = join(import.meta.dirname, "results/screenshots");

// A real 1x1 PNG, so the browser can decode and draw it.
const PIXEL = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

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
  const email = `e2e-web-publishing-${TAG}-${crypto.randomUUID()}@example.com`;
  const response = await api("POST", "/auth/sign-up", undefined, {
    fullName,
    email,
    password: "lovelace1",
    hasAcceptedTerms: true,
  });
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };

  return { email, fullName, id: body.user.id, token: body.session.token };
};

const text = (value: string) => ({ type: "text", text: value });

const plan = (): DocumentContent =>
  sanitizeDocumentContent(
    documentContentValidationSchema.parse({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [text("Weekly web plan")],
        },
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

// The globe immediately left of Share in the editor's top bar, named by the
// page's state (the top bar's header sits inside main: no banner landmark).
const globeOf = (page: Page) =>
  page.getByRole("button", {
    name: /^(Publish to web|Published to the web)$/,
  });

// Opens the globe's popover; the Share dialog no longer has the section.
const openPublish = async (page: Page) => {
  await globeOf(page).click();

  const popover = page.getByRole("dialog", { name: "Publish to web" });

  await expect(
    popover.getByRole("switch", { name: "Publish to web" }),
  ).toBeVisible();

  return popover;
};

const publicLink = async (page: Page): Promise<string> =>
  await page.getByLabel("Public link", { exact: true }).inputValue();

test("the owner publishes a page with a picture and a file; a guest and a signed-in stranger read it; update, unpublish, Trash", async ({
  browser,
}) => {
  const owner = await signUp("Ada Owner");
  const stranger = await signUp("Sam Stranger");
  const documentId = await createDocument(owner);
  const ownerSide = await openContext(browser, owner);
  const ownerPage = ownerSide.page;

  await ownerPage.goto(`${FRONTEND}/documents/${documentId}`);
  await expect(editorOf(ownerPage)).toContainText("alpha beta gamma delta");

  // A picture from the "/" menu and a text file dropped on the text.
  await newLineAtEnd(ownerPage);
  await ownerPage.keyboard.type("/image");

  const chooserPromise = ownerPage.waitForEvent("filechooser");

  await ownerPage.getByRole("option", { name: /^Image/ }).click();
  await (
    await chooserPromise
  ).setFiles({ name: "chart.png", mimeType: "image/png", buffer: PIXEL });
  await expect(editorOf(ownerPage).locator("img")).toBeVisible();
  await dropFile(ownerPage, {
    mimeType: "text/plain",
    name: "notes.txt",
    text: "some notes",
  });
  await expect(editorOf(ownerPage)).toContainText("notes.txt");

  // The globe sits immediately left of Share, the same height, not live yet.
  const globe = globeOf(ownerPage);
  const share = ownerPage.getByRole("button", { name: "Share", exact: true });

  await expect(globe).toHaveAccessibleName("Publish to web");
  await expect(globe).toHaveAttribute("data-published", "false");

  const [globeBox, shareBox] = [
    await globe.boundingBox(),
    await share.boundingBox(),
  ];

  expect(globeBox?.height).toBe(shareBox?.height);
  expect((globeBox?.x ?? 0) + (globeBox?.width ?? 0)).toBeLessThanOrEqual(
    shareBox?.x ?? 0,
  );
  expect(
    await globe.evaluate(
      (element) => element.nextElementSibling?.textContent ?? "",
    ),
  ).toBe("Share");
  await share.click();
  await expect(
    ownerPage
      .getByRole("dialog", { name: "Share document" })
      .getByRole("switch", { name: "Anyone with the link" }),
  ).toBeVisible();
  await expect(
    ownerPage
      .getByRole("dialog", { name: "Share document" })
      .getByRole("switch", { name: "Publish to web" }),
  ).toHaveCount(0);
  await ownerPage.keyboard.press("Escape");

  // The globe: its popover's switch, the confirmation, then the link.
  let dialog = await openPublish(ownerPage);

  await dialog.getByRole("switch", { name: "Publish to web" }).click();

  const confirm = ownerPage.getByRole("alertdialog", {
    name: "Publish to web?",
  });

  await expect(confirm).toBeVisible();
  await shot(ownerPage, "01-publish-confirmation");
  await confirm.getByRole("button", { name: "Publish" }).click();
  await expect(dialog.getByLabel("Public link", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Copy public link" }).click();
  await expect(globe).toHaveAccessibleName("Published to the web");
  await expect(globe).toHaveAttribute("data-published", "true");
  await shot(ownerPage, "02-published");

  const link = await publicLink(ownerPage);
  const token = link.split("/p/")[1] ?? "";

  expect(token).toHaveLength(43);

  // The guest: a clean context, no cookie.
  const guestContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
  });
  const guestPage = await guestContext.newPage();
  const response = await guestPage.goto(`${FRONTEND}/p/${token}`);

  expect(response?.status()).toBe(200);

  const headers = response?.headers() ?? {};

  expect(headers["x-robots-tag"]).toContain("noindex");
  // `next dev` rewrites Cache-Control of every page to "no-cache,
  // must-revalidate", so the configured "no-store" of next.config.ts is only
  // seen in a production build: here the page must at least not be cacheable.
  expect(headers["cache-control"]).toMatch(/no-store|no-cache/);
  expect(headers["referrer-policy"]).toBe("no-referrer");
  expect(headers["x-frame-options"]).toBe("DENY");
  await expect(
    guestPage.getByRole("heading", { name: "Weekly web plan" }),
  ).toBeVisible();
  await expect(guestPage.getByText("alpha beta gamma delta")).toBeVisible();
  await expect
    .poll(async () =>
      guestPage
        .locator("img")
        .first()
        .evaluate((image: HTMLImageElement) => image.naturalWidth),
    )
    .toBeGreaterThan(0);
  await expect(guestPage.getByText("notes.txt")).toBeVisible();
  expect(await guestPage.getByRole("link", { name: /download/i }).count()).toBe(
    0,
  );

  // The picture bridge answers a revalidation with 304 (`private, no-cache`
  // and the ETag): the browser asks again on a reload and gets no bytes.
  const bridgeStatuses: number[] = [];

  guestPage.on("response", (bridgeResponse) => {
    if (
      new URL(bridgeResponse.url()).pathname.startsWith(
        `/api/published/${token}/attachments/`,
      )
    ) {
      bridgeStatuses.push(bridgeResponse.status());
    }
  });
  await guestPage.reload();
  await expect.poll(() => bridgeStatuses).toContain(304);
  await expect(guestPage.getByText("alpha beta gamma delta")).toBeVisible();

  const html = await guestPage.content();

  for (const secret of [documentId, owner.email, owner.fullName, owner.id]) {
    expect(html).not.toContain(secret);
  }

  expect(
    await guestPage.evaluate(
      async () => (await navigator.serviceWorker.getRegistrations()).length,
    ),
  ).toBe(0);
  await shot(guestPage, "03-guest-page");

  // A signed-in stranger sees the same page.
  const strangerSide = await openContext(browser, stranger);

  await strangerSide.page.goto(`${FRONTEND}/p/${token}`);
  await expect(
    strangerSide.page.getByRole("heading", { name: "Weekly web plan" }),
  ).toBeVisible();
  await expect(
    strangerSide.page.getByText("alpha beta gamma delta"),
  ).toBeVisible();

  // The guest's address bucket (60 pages a minute per client address, the
  // first X-Forwarded-For address): an address of its own in the documentation
  // range (RFC 5737) is used up by a burst, and the next guest from it reads
  // the page "Too many requests" with status 200 (a page cannot set 429).
  const burstAddress = `203.0.113.${String(1 + Math.floor(Math.random() * 254))}`;

  await Promise.all(
    Array.from({ length: 100 }, async () => {
      await fetch(`${FRONTEND}/p/${token}`, {
        headers: { "X-Forwarded-For": burstAddress },
      });
    }),
  );

  const limitedContext = await browser.newContext({
    extraHTTPHeaders: { "X-Forwarded-For": burstAddress },
    viewport: { width: 1280, height: 800 },
  });
  const limitedPage = await limitedContext.newPage();
  const limitedResponse = await limitedPage.goto(`${FRONTEND}/p/${token}`);

  expect(limitedResponse?.status()).toBe(200);
  await expect(
    limitedPage.getByText("Too many requests. Try again in a minute."),
  ).toBeVisible();
  await shot(limitedPage, "03a-too-many-requests");
  await limitedContext.close();

  // The owner edits; the popover, read again on opening, offers an update.
  await ownerPage.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await editorOf(ownerPage).click();
  await ownerPage.keyboard.press("ControlOrMeta+End");
  await ownerPage.keyboard.type(" and an addition epsilon");
  await ownerPage.waitForTimeout(800);
  dialog = await openPublish(ownerPage);
  await expect(
    dialog.getByText("The document has changed since it was published"),
  ).toBeVisible();
  await shot(ownerPage, "04-changed");
  // The first server action the click sends is held, so the dialog can be
  // seen while the change is in flight: the notice, and the switch and "Copy
  // link" inert (aria-disabled), with the dialog showing only the server's
  // answer once the request is let go.
  let isActionHeld = false;
  let releaseAction: () => void = () => {};
  const actionReleased = new Promise<void>((resolve) => {
    releaseAction = resolve;
  });
  const documentPath = `/documents/${documentId}`;

  await ownerPage.route(
    (url) => url.pathname === documentPath,
    async (route) => {
      if (
        !isActionHeld &&
        route.request().method() === "POST" &&
        route.request().headers()["next-action"] !== undefined
      ) {
        isActionHeld = true;
        await actionReleased;
      }

      await route.continue();
    },
  );
  await dialog
    .getByRole("button", { name: "Update published version" })
    .click();
  await expect.poll(() => isActionHeld).toBe(true);
  await expect(dialog.locator("[aria-live='polite']")).toHaveText("Saving…");
  await expect(
    dialog.getByRole("switch", { name: "Publish to web" }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByRole("button", { name: "Copy public link" }),
  ).toHaveAttribute("aria-disabled", "true");
  await expect(
    dialog.getByText("The document has changed since it was published"),
  ).toBeVisible();
  await shot(ownerPage, "04a-saving");
  releaseAction();
  await expect(
    dialog.getByText("The document has changed since it was published"),
  ).toBeHidden();
  await ownerPage.unroute((url) => url.pathname === documentPath);
  await expect(
    dialog.getByRole("switch", { name: "Publish to web" }),
  ).toHaveAttribute("aria-disabled", "false");
  await guestPage.reload();
  await expect(guestPage.getByText("epsilon")).toBeVisible();

  // Settings: "Published pages" and Unpublish.
  await ownerPage.goto(`${FRONTEND}/settings`);
  await expect(
    ownerPage.getByRole("heading", { name: "Published pages" }),
  ).toBeVisible();
  await ownerPage
    .getByRole("button", { name: "Unpublish Weekly web plan" })
    .click();

  const unpublish = ownerPage.getByRole("alertdialog");

  await expect(unpublish).toBeVisible();
  await shot(ownerPage, "05-unpublish-confirmation");
  await unpublish
    .getByRole("button", { name: "Unpublish", exact: true })
    .click();
  await expect(
    ownerPage.getByRole("button", { name: "Unpublish Weekly web plan" }),
  ).toBeHidden();
  await guestPage.reload();
  await expect(
    guestPage.getByRole("heading", { name: "This page isn\u2019t available" }),
  ).toBeVisible();
  await shot(guestPage, "06-unpublished");

  // Publish again, move to Trash from the editor's menu, Restore. The page,
  // drawn after Settings unpublished it, has the globe off from the start.
  await ownerPage.goto(`${FRONTEND}/documents/${documentId}`);
  await expect(globeOf(ownerPage)).toHaveAccessibleName("Publish to web");
  dialog = await openPublish(ownerPage);
  await dialog.getByRole("switch", { name: "Publish to web" }).click();
  await ownerPage
    .getByRole("alertdialog", { name: "Publish to web?" })
    .getByRole("button", { name: "Publish" })
    .click();
  await expect(dialog.getByLabel("Public link", { exact: true })).toBeVisible();

  const second = (await publicLink(ownerPage)).split("/p/")[1] ?? "";

  expect(second).not.toBe(token);
  await guestPage.goto(`${FRONTEND}/p/${second}`);
  await expect(guestPage.getByText("epsilon")).toBeVisible();
  await ownerPage.keyboard.press("Escape");
  await ownerPage.getByRole("button", { name: "More options" }).click();
  await ownerPage.getByRole("menuitem", { name: "Move to Trash" }).click();
  await expect(
    ownerPage.getByText("Moved to Trash and unpublished"),
  ).toBeVisible();
  await shot(ownerPage, "07-trashed");
  await guestPage.reload();
  await expect(
    guestPage.getByRole("heading", { name: "This page isn\u2019t available" }),
  ).toBeVisible();

  expect(
    (
      await api("POST", "/documents/restore", owner.token, {
        ids: [documentId],
      })
    ).status,
  ).toBe(204);
  await guestPage.reload();
  await expect(
    guestPage.getByRole("heading", { name: "This page isn\u2019t available" }),
  ).toBeVisible();
});
