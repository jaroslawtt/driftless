import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  type Browser,
  type BrowserContext,
  expect,
  type Locator,
  type Page,
} from "@playwright/test";
import {
  COLLABORATION_FRAGMENT_NAME,
  type DocumentContent,
  documentContentToYXmlFragment,
  encodeCollaborationState,
} from "@shared/index";
import * as Y from "yjs";
import {
  type ContrastNode,
  measureContrast,
  type MeasuredText,
} from "./contrast";

// Shared by the scenarios of ticket dark-theme/06.
const BACKEND = process.env["E2E_BACKEND_ORIGIN"] ?? "";
const FRONTEND = process.env["E2E_FRONTEND_ORIGIN"] ?? "";
const TAG = process.env["E2E_RUN_TAG"] ?? "";
const RESULTS = join(import.meta.dirname, "results");
const SCREENSHOTS = join(RESULTS, "screenshots");
const THEME_KEY = "driftless-theme";

// The three ways a page gets its theme: the OS light or dark with no key
// (System), and "Dark" chosen on the device while the OS is light.
const MODES = ["light", "dark", "dark-chosen"] as const;

type Mode = (typeof MODES)[number];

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
    email: `e2e-dark-theme-${TAG}-${crypto.randomUUID()}@example.com`,
    password: "lovelace1",
    hasAcceptedTerms: true,
  });

  expect(response.ok).toBe(true);
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };

  return { id: body.user.id, token: body.session.token };
};

const createDocument = async (
  owner: User,
  content: DocumentContent,
): Promise<string> => {
  const doc = new Y.Doc();

  documentContentToYXmlFragment(
    content,
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  const response = await api("POST", "/documents", owner.token, {
    state: encodeCollaborationState(Y.encodeStateAsUpdate(doc)),
  });

  expect(response.status).toBe(201);

  return ((await response.json()) as { id: string }).id;
};

// Console errors that name hydration, collected per page: a theme that the
// server and the browser draw differently shows up here.
const hydrationErrors: string[] = [];

const track = (page: Page): void => {
  page.on("console", (message) => {
    if (message.type() === "error" && /hydrat/iu.test(message.text())) {
      hydrationErrors.push(`${page.url()}: ${message.text().slice(0, 300)}`);
    }
  });
  page.on("pageerror", (error) => {
    if (/hydrat/iu.test(error.message)) {
      hydrationErrors.push(`${page.url()}: ${error.message.slice(0, 300)}`);
    }
  });
};

const openContext = async (
  browser: Browser,
  user: User | null,
  mode: Mode,
  {
    isChoiceMadeOnScreen = false,
    ...options
  }: {
    forcedColors?: "active";
    // "Dark" is picked in the Appearance section instead of being stored
    // before the first page.
    isChoiceMadeOnScreen?: boolean;
    serviceWorkers?: "allow";
  } = {},
): Promise<{ context: BrowserContext; page: Page }> => {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    colorScheme: mode === "dark" ? "dark" : "light",
    // The run's own certificate of the wss: relay (playwright.config.ts).
    ignoreHTTPSErrors: true,
    ...options,
  });

  if (mode === "dark-chosen" && !isChoiceMadeOnScreen) {
    // The device's stored choice, as the Appearance section writes it; the
    // owner's screens make it in the section itself.
    await context.addInitScript(
      ([key]) => {
        localStorage.setItem(key ?? "", "dark");
      },
      [THEME_KEY],
    );
  }
  if (user !== null) {
    await context.addCookies([
      { name: "session", value: user.token, url: FRONTEND },
    ]);
  }
  const page = await context.newPage();

  track(page);

  return { context, page };
};

const editorOf = (page: Page): Locator => page.locator(".ProseMirror").first();

const waitForSaved = async (page: Page): Promise<void> => {
  await expect(editorOf(page)).toBeVisible();
  await expect(page.getByText("Saved", { exact: true }).first()).toBeVisible();
};

// Selects `count` characters of the editor's text from the phrase's start.
const selectText = async (
  page: Page,
  phrase: string,
  count: number,
): Promise<void> => {
  await page.evaluate(
    ({ length, needle }) => {
      type Editor = {
        commands: {
          focus: () => void;
          setTextSelection: (range: { from: number; to: number }) => void;
        };
        state: {
          doc: {
            descendants: (
              visit: (
                node: { isText: boolean; text?: string },
                at: number,
              ) => boolean | undefined,
            ) => void;
          };
        };
      };
      const root = document.querySelector(".ProseMirror") as
        | (HTMLElement & { editor?: Editor })
        | null;
      const editor = root?.editor;

      if (editor === undefined) throw new Error("no editor");
      let from = -1;

      editor.state.doc.descendants((node, at) => {
        if (from === -1 && node.isText && node.text?.includes(needle)) {
          from = at + (node.text?.indexOf(needle) ?? 0);
        }

        return from === -1;
      });
      if (from === -1) throw new Error(`"${needle}" not found`);
      editor.commands.focus();
      editor.commands.setTextSelection({ from, to: from + length });
    },
    { length: count, needle: phrase },
  );
};

const shot = async (page: Page, name: string): Promise<void> => {
  mkdirSync(SCREENSHOTS, { recursive: true });
  // Let a sheet or a popover finish its animation before the picture.
  await page.waitForTimeout(600);
  await page.screenshot({ path: join(SCREENSHOTS, `${name}.png`) });
};

type ThemeFigures = {
  checked: number;
  covered: number;
  exempt: number;
  lowest: ContrastNode | null;
  skipped: number;
};

// What the walks found, per mode (and the print and forced-colours runs).
const figures = new Map<string, ThemeFigures>();
const failures: string[] = [];

// Runs the contrast walk on what the page shows now. Each text node counts
// once per page load, so a screen scrolled in parts adds only new nodes.
const measure = async (
  page: Page,
  bucket: string,
  screen: string,
  // A later part of a screen already measured may hold no new text.
  isPart = false,
): Promise<{ bodyBackground: string; measured: MeasuredText[] }> => {
  // Animations (a sheet sliding in, a fade) end before the colours are read.
  await page.waitForTimeout(600);
  const report = await page.evaluate(measureContrast);
  const current = figures.get(bucket) ?? {
    checked: 0,
    covered: 0,
    exempt: 0,
    lowest: null,
    skipped: 0,
  };

  current.checked += report.checked;
  current.covered += report.covered;
  current.exempt += report.exempt;
  current.skipped += report.skipped;
  if (
    report.lowest !== null &&
    (current.lowest === null || report.lowest.ratio < current.lowest.ratio)
  ) {
    current.lowest = {
      ...report.lowest,
      text: `${screen}: ${report.lowest.text}`,
    };
  }
  figures.set(bucket, current);
  for (const node of report.failures) {
    failures.push(
      `[${bucket}] ${screen}: "${node.text}" ${String(node.ratio)}:1 < ${String(node.required)} (${node.color} on ${node.background}, ${node.element})`,
    );
  }
  if (!isPart) {
    expect(
      report.checked,
      `${bucket} ${screen}: no text measured`,
    ).toBeGreaterThan(0);
  }

  return { bodyBackground: report.bodyBackground, measured: report.measured };
};

// Measures the screen, then brings each matching element into view and
// measures what that adds. Answers every text node it measured.
const measureScrolling = async (
  page: Page,
  bucket: string,
  screen: string,
  selector: string,
): Promise<MeasuredText[]> => {
  const { measured } = await measure(page, bucket, screen);
  const count = await page.locator(selector).count();

  for (let index = 0; index < count; index += 1) {
    await page.locator(selector).nth(index).scrollIntoViewIfNeeded();
    measured.push(...(await measure(page, bucket, screen, true)).measured);
  }

  return measured;
};

const hexLuminance = (hex: string): number => {
  const channel = (offset: number): number => {
    const value = parseInt(hex.slice(offset, offset + 2), 16) / 255;

    return value <= 0.04045
      ? value / 12.92
      : Math.pow((value + 0.055) / 1.055, 2.4);
  };

  return 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
};

// Writes the figures of a test to results/contrast.log and prints them.
const writeFigures = (testName: string): void => {
  mkdirSync(RESULTS, { recursive: true });
  const lines = [...figures.entries()].map(
    ([bucket, value]) =>
      `${testName} [${bucket}] text nodes ${String(value.checked)} (exempt ${String(value.exempt)}, covered ${String(value.covered)}, over an image ${String(value.skipped)}), lowest ${String(value.lowest?.ratio ?? "-")}:1 (${value.lowest?.text ?? ""}; ${value.lowest?.color ?? ""} on ${value.lowest?.background ?? ""})`,
  );

  appendFileSync(join(RESULTS, "contrast.log"), `${lines.join("\n")}\n`);
  for (const line of lines) console.log(line);
  figures.clear();
};

const takeFailures = (): string[] => failures.splice(0, failures.length);

const takeHydrationErrors = (): string[] =>
  hydrationErrors.splice(0, hydrationErrors.length);

export {
  api,
  createDocument,
  editorOf,
  FRONTEND,
  hexLuminance,
  measure,
  measureScrolling,
  type Mode,
  MODES,
  openContext,
  selectText,
  shot,
  signUp,
  takeFailures,
  takeHydrationErrors,
  THEME_KEY,
  type User,
  waitForSaved,
  writeFigures,
};
