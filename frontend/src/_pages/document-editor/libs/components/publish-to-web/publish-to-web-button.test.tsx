import { type DocumentPublicationDto } from "@shared/index";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type DocumentPublicationState } from "../../types/types";
import { DocumentSaveProvider } from "../document-save-provider/document-save-provider";
import { DocumentPublicationProvider } from "./document-publication-provider";
import { PublishToWebButton } from "./publish-to-web-button";
import {
  documentPublicationGetAction,
  documentPublicationPublishAction,
  documentPublicationUnpublishAction,
} from "~/packages/document-publications/document-publications";

// DocumentSaveProvider takes the router and opens a connection to the
// document's room; the button needs neither.
vi.mock("next/navigation", () => ({
  useRouter: vi.fn(() => ({ refresh: vi.fn() })),
}));
vi.mock("../../helpers/create-collaboration-connection.helper", async () => {
  const { Awareness } = await import("y-protocols/awareness");
  const { Doc } = await import("yjs");

  return {
    createPendingChanges: () => ({ made: 0, confirmed: 0 }),
    createCollaborationConnection: vi.fn(() => ({
      awareness: new Awareness(new Doc()),
      connect: vi.fn(),
      fail: vi.fn(),
      destroy: vi.fn(),
    })),
  };
});

vi.mock("~/packages/document-publications/document-publications", () => ({
  documentPublicationGetAction: vi.fn(),
  documentPublicationPublishAction: vi.fn(),
  documentPublicationUnpublishAction: vi.fn(),
}));

vi.mock("~/packages/documents/documents", () => ({
  collaborationTicketAction: vi.fn(),
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
}));

const USER = { id: "user-id", name: "Ada Lovelace" };
const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const PUBLISHED_TOKEN = "published-page-token-".padEnd(43, "c");
const PUBLICATION: DocumentPublicationDto = {
  token: PUBLISHED_TOKEN,
  publishedAt: "2026-11-22T10:00:00.000Z",
  updatedAt: "2026-11-22T10:30:00.000Z",
  isCurrent: true,
};
const PUBLISH_CONFIRMATION =
  "Anyone with the link can read this page without signing in. It shows the document as it is now, with its pictures; comments, history and names are not shown.";

const writeText = vi.fn((_text: string) => Promise.resolve());

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
};

const createDeferred = <T,>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
};

// The read on opening answers what the page already knows unless a test
// says otherwise.
const answerPublication = (
  publication: DocumentPublicationDto | null,
): void => {
  vi.mocked(documentPublicationGetAction).mockResolvedValue({
    status: "success",
    data: { publication },
  });
};

const ready = (
  publication: DocumentPublicationDto | null,
): DocumentPublicationState => ({ status: "ready", publication });

beforeEach(() => {
  answerPublication(null);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderButton = ({
  initial,
  access = "owner",
  document = { id: DOCUMENT_ID, version: 3 },
}: {
  initial?: DocumentPublicationState;
  access?: "editor" | "owner" | "viewer";
  document?: null | { id: string; version: number };
}): ReturnType<typeof render> => {
  return render(
    <DocumentSaveProvider document={document} access={access} user={USER}>
      <DocumentPublicationProvider
        {...(initial === undefined ? {} : { initial })}
      >
        <PublishToWebButton />
      </DocumentPublicationProvider>
    </DocumentSaveProvider>,
  );
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

const getGlobe = (): HTMLElement => {
  return screen.getByRole("button", { name: /^Publish(ed)? to( the)? web$/ });
};

// Opens the popover and waits for its read.
const openPopover = async (): Promise<HTMLElement> => {
  fireEvent.click(getGlobe());

  const popover = await screen.findByRole("dialog", { name: "Publish to web" });

  await flush();

  return popover;
};

const getPublishSwitch = (popover: HTMLElement): HTMLElement => {
  return within(popover).getByRole("switch", { name: "Publish to web" });
};

const getNotice = (popover: HTMLElement): HTMLElement => {
  const notice = popover.querySelector("[aria-live='polite']");

  if (!(notice instanceof HTMLElement)) {
    throw new Error("no notice line");
  }

  return notice;
};

describe("PublishToWebButton: when it is drawn", () => {
  it.each([
    ["an editor", { access: "editor", initial: ready(null) }],
    ["a viewer", { access: "viewer", initial: ready(null) }],
    ["the owner before the document exists", { document: null }],
    [
      "publishing off or an unreadable publication",
      {
        initial: { status: "unavailable" },
      },
    ],
  ] as const)("%s: no globe", (_case, options) => {
    renderButton(options);

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("not published: an outline globe named Publish to web, no dot, the same text in the tooltip", async () => {
    renderButton({ initial: ready(null) });

    const globe = screen.getByRole("button", { name: "Publish to web" });

    expect(globe).toHaveAttribute("data-published", "false");
    expect(globe.querySelector("[data-published-dot]")).toBeNull();
    expect(globe.querySelector("svg")).not.toHaveClass("text-published");

    act(() => {
      globe.focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Publish to web",
    );
  });

  it("published: the globe in the live colour with a dot, named Published to the web, in the tooltip too", async () => {
    renderButton({ initial: ready(PUBLICATION) });

    const globe = screen.getByRole("button", { name: "Published to the web" });

    expect(globe).toHaveAttribute("data-published", "true");
    expect(globe.querySelector("svg")).toHaveClass("text-published");
    expect(globe.querySelector("[data-published-dot]")).toHaveClass(
      "bg-published",
    );
    expect(globe.querySelector("[data-published-dot]")).toHaveAttribute(
      "aria-hidden",
      "true",
    );

    act(() => {
      globe.focus();
    });

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      "Published to the web",
    );
  });

  it("without a server read (a new document once created) reads on mount; a 404 draws nothing", async () => {
    answerPublication(PUBLICATION);
    renderButton({});
    await flush();

    expect(documentPublicationGetAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(
      screen.getByRole("button", { name: "Published to the web" }),
    ).toBeInTheDocument();

    cleanup();
    vi.mocked(documentPublicationGetAction).mockResolvedValueOnce({
      status: "error",
      reason: "not-found",
      message: "Not found",
    });
    renderButton({});
    await flush();

    expect(screen.queryByRole("button")).toBeNull();
  });

  it("a page drawn again on the server (a new initial) replaces what the page knew", () => {
    const { rerender } = renderButton({ initial: ready(PUBLICATION) });

    expect(
      screen.getByRole("button", { name: "Published to the web" }),
    ).toBeInTheDocument();

    rerender(
      <DocumentSaveProvider
        document={{ id: DOCUMENT_ID, version: 3 }}
        access="owner"
        user={USER}
      >
        <DocumentPublicationProvider initial={ready(null)}>
          <PublishToWebButton />
        </DocumentPublicationProvider>
      </DocumentSaveProvider>,
    );

    expect(
      screen.getByRole("button", { name: "Publish to web" }),
    ).toBeInTheDocument();
  });
});

describe("PublishToWebButton: the popover", () => {
  it("opens under the globe with the switch focused, reads the publication again, Escape returns focus to the globe", async () => {
    renderButton({ initial: ready(null) });

    const popover = await openPopover();

    expect(documentPublicationGetAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(getPublishSwitch(popover)).not.toBeChecked();
    expect(
      within(popover).getByText(
        "Off. Anyone with the link can read a published copy, without signing in.",
      ),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(getPublishSwitch(popover)).toHaveFocus();
    });

    fireEvent.keyDown(popover, { key: "Escape" });

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    expect(getGlobe()).toHaveFocus();
  });

  it("publishes after the confirmation; the popover stays, shows only the answer's link and time, and the globe goes live", async () => {
    vi.mocked(documentPublicationPublishAction).mockResolvedValue({
      status: "success",
      data: PUBLICATION,
    });
    renderButton({ initial: ready(null) });

    const popover = await openPopover();

    fireEvent.click(getPublishSwitch(popover));

    const confirmation = await screen.findByRole("alertdialog");

    expect(
      within(confirmation).getByText(PUBLISH_CONFIRMATION),
    ).toBeInTheDocument();
    expect(documentPublicationPublishAction).not.toHaveBeenCalled();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Publish" }),
    );
    await flush();

    expect(documentPublicationPublishAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(screen.getByRole("dialog", { name: "Publish to web" })).toBe(
      popover,
    );
    expect(getPublishSwitch(popover)).toBeChecked();
    expect(
      within(popover).getByRole("textbox", { name: "Public link" }),
    ).toHaveValue(`${window.location.origin}/p/${PUBLISHED_TOKEN}`);
    expect(
      within(popover).getByText("Published version from 2026-11-22 10:30 UTC"),
    ).toBeInTheDocument();
    expect(getNotice(popover)).toHaveTextContent("Published");
    expect(
      screen.getByRole("button", { name: "Published to the web" }),
    ).toHaveAttribute("data-published", "true");
  });

  it("Cancel in the confirmation sends nothing and keeps the popover open", async () => {
    renderButton({ initial: ready(null) });

    const popover = await openPopover();

    fireEvent.click(getPublishSwitch(popover));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Cancel",
      }),
    );
    await flush();

    expect(documentPublicationPublishAction).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Publish to web" })).toBe(
      popover,
    );
    expect(getPublishSwitch(popover)).not.toBeChecked();
  });

  it("Copy link puts the public link in the clipboard and says Copied", async () => {
    answerPublication(PUBLICATION);
    renderButton({ initial: ready(PUBLICATION) });

    const popover = await openPopover();

    fireEvent.click(
      within(popover).getByRole("button", { name: "Copy public link" }),
    );
    await flush();

    expect(writeText).toHaveBeenCalledExactlyOnceWith(
      `${window.location.origin}/p/${PUBLISHED_TOKEN}`,
    );
    expect(getNotice(popover)).toHaveTextContent("Copied");
  });

  it("the read on opening learns the document changed: says so, and Update published version updates it", async () => {
    answerPublication({ ...PUBLICATION, isCurrent: false });
    vi.mocked(documentPublicationPublishAction).mockResolvedValue({
      status: "success",
      data: { ...PUBLICATION, updatedAt: "2026-11-22T11:00:00.000Z" },
    });
    renderButton({ initial: ready(PUBLICATION) });

    const popover = await openPopover();

    expect(
      within(popover).getByText(
        "The document has changed since it was published",
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(popover).getByRole("button", { name: "Update published version" }),
    );
    await flush();

    expect(documentPublicationPublishAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(
      within(popover).queryByText(
        "The document has changed since it was published",
      ),
    ).toBeNull();
    expect(
      within(popover).getByText("Published version from 2026-11-22 11:00 UTC"),
    ).toBeInTheDocument();
  });

  it("unpublishes after the confirmation; the globe stops being live", async () => {
    answerPublication(PUBLICATION);
    vi.mocked(documentPublicationUnpublishAction).mockResolvedValue({
      status: "success",
      data: null,
    });
    renderButton({ initial: ready(PUBLICATION) });

    const popover = await openPopover();

    fireEvent.click(getPublishSwitch(popover));

    const confirmation = await screen.findByRole("alertdialog");

    expect(
      within(confirmation).getByText(
        "The link will stop working for good. Publishing again makes a new link.",
      ),
    ).toBeInTheDocument();

    fireEvent.click(
      within(confirmation).getByRole("button", { name: "Unpublish" }),
    );
    await flush();

    expect(documentPublicationUnpublishAction).toHaveBeenCalledExactlyOnceWith(
      DOCUMENT_ID,
    );
    expect(getPublishSwitch(popover)).not.toBeChecked();
    expect(
      within(popover).queryByRole("textbox", { name: "Public link" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Publish to web" }),
    ).toHaveAttribute("data-published", "false");
  });

  it("one change at a time: while Update is out every control is aria-disabled and says Saving…", async () => {
    answerPublication({ ...PUBLICATION, isCurrent: false });

    const pending =
      createDeferred<
        Awaited<ReturnType<typeof documentPublicationPublishAction>>
      >();

    vi.mocked(documentPublicationPublishAction).mockReturnValue(
      pending.promise,
    );
    renderButton({ initial: ready(PUBLICATION) });

    const popover = await openPopover();

    fireEvent.click(
      within(popover).getByRole("button", { name: "Update published version" }),
    );
    await flush();

    expect(getPublishSwitch(popover)).toHaveAttribute("aria-disabled", "true");
    expect(
      within(popover).getByRole("button", { name: "Update published version" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(
      within(popover).getByRole("button", { name: "Copy public link" }),
    ).toHaveAttribute("aria-disabled", "true");
    expect(getNotice(popover)).toHaveTextContent("Saving…");

    fireEvent.click(
      within(popover).getByRole("button", { name: "Update published version" }),
    );
    fireEvent.click(getPublishSwitch(popover));
    fireEvent.click(
      within(popover).getByRole("button", { name: "Copy public link" }),
    );
    await flush();

    expect(documentPublicationPublishAction).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(writeText).not.toHaveBeenCalled();

    pending.resolve({
      status: "success",
      data: { ...PUBLICATION, updatedAt: "2026-11-22T11:00:00.000Z" },
    });
    await flush();

    expect(getPublishSwitch(popover)).toHaveAttribute("aria-disabled", "false");
    expect(
      within(popover).getByText("Published version from 2026-11-22 11:00 UTC"),
    ).toBeInTheDocument();
  });

  it("a refusal is shown in the alert and nothing changes", async () => {
    vi.mocked(documentPublicationPublishAction).mockResolvedValue({
      status: "error",
      reason: "rate-limited",
      message: "Too many attempts. Try again later.",
    });
    renderButton({ initial: ready(null) });

    const popover = await openPopover();

    fireEvent.click(getPublishSwitch(popover));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Publish",
      }),
    );
    await flush();

    expect(within(popover).getByRole("alert")).toHaveTextContent(
      "Too many attempts. Try again later.",
    );
    expect(getPublishSwitch(popover)).not.toBeChecked();
    expect(
      screen.getByRole("button", { name: "Publish to web" }),
    ).toHaveAttribute("data-published", "false");
  });

  it("a read on opening that comes back after a change started is dropped", async () => {
    const read =
      createDeferred<
        Awaited<ReturnType<typeof documentPublicationGetAction>>
      >();

    vi.mocked(documentPublicationGetAction).mockReturnValueOnce(read.promise);
    vi.mocked(documentPublicationPublishAction).mockResolvedValue({
      status: "success",
      data: PUBLICATION,
    });
    renderButton({ initial: ready(null) });

    const popover = await openPopover();

    fireEvent.click(getPublishSwitch(popover));
    fireEvent.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Publish",
      }),
    );
    await flush();

    expect(getPublishSwitch(popover)).toBeChecked();

    // The read was sent before the publish, and says "not published".
    read.resolve({ status: "success", data: { publication: null } });
    await flush();

    expect(getPublishSwitch(popover)).toBeChecked();
  });

  it("the read on opening: a 404 takes the globe away, any other failure keeps what the page knew", async () => {
    vi.mocked(documentPublicationGetAction).mockResolvedValueOnce({
      status: "error",
      reason: "error",
      message: "Something went wrong",
    });
    renderButton({ initial: ready(PUBLICATION) });

    const popover = await openPopover();

    expect(getPublishSwitch(popover)).toBeChecked();

    fireEvent.keyDown(popover, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    vi.mocked(documentPublicationGetAction).mockResolvedValueOnce({
      status: "error",
      reason: "not-found",
      message: "Not found",
    });
    fireEvent.click(getGlobe());
    await flush();

    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
