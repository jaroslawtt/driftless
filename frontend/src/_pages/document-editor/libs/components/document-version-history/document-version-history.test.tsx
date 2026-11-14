import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { Doc } from "yjs";
import { useDocumentSave } from "../document-save-provider/document-save-provider";
import { DocumentVersionHistory } from "./document-version-history";
import {
  documentVersionCreateAction,
  documentVersionDeleteAction,
  documentVersionGetAction,
  documentVersionsListAction,
} from "~/packages/document-versions/document-versions";
import { documentSharingGetAction } from "~/packages/documents/documents";

vi.mock("../document-save-provider/document-save-provider", () => ({
  useDocumentSave: vi.fn(),
}));
vi.mock("~/packages/document-versions/document-versions", () => ({
  documentVersionCreateAction: vi.fn(),
  documentVersionDeleteAction: vi.fn(),
  documentVersionGetAction: vi.fn(),
  documentVersionsListAction: vi.fn(),
}));
vi.mock("~/packages/documents/documents", () => ({
  documentSharingGetAction: vi.fn(),
}));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const USER_ID = "11111111-1111-4111-8111-111111111111";
const OTHER_ID = "22222222-2222-4222-8222-222222222222";
const GENERATION = "7a1c2b8e-8f3a-4d2e-9b7a-1c2d3e4f5a6b";

type Kind = "automatic" | "baseline" | "before-restore" | "named";

const makeVersion = (
  sequence: number,
  overrides: Partial<{
    kind: Kind;
    name: null | string;
    checkpointCreatorId: null | string;
    contentBytes: number;
  }> = {},
) => {
  return {
    id: `00000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`,
    documentId: DOCUMENT_ID,
    historySequence: sequence,
    createdAt: `2026-11-0${Math.min(sequence, 9)}T10:00:00.000Z`,
    schemaVersion: "1",
    contentHash: "a".repeat(64),
    contentBytes: 2048,
    kind: "automatic" as Kind,
    name: null,
    checkpointCreatorId: null,
    sourceGeneration: GENERATION,
    ...overrides,
  };
};

const AUTO = makeVersion(3);
const NAMED = makeVersion(2, {
  kind: "named",
  name: "Before review",
  checkpointCreatorId: USER_ID,
});
const BASELINE = makeVersion(1, { kind: "baseline" });

const CONTENT = {
  type: "doc" as const,
  content: [
    {
      type: "heading" as const,
      attrs: { level: 1 as const },
      content: [{ type: "text" as const, text: "Old title" }],
    },
    {
      type: "table" as const,
      content: [
        {
          type: "tableRow" as const,
          content: [
            {
              type: "tableCell" as const,
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [
                {
                  type: "paragraph" as const,
                  content: [{ type: "text" as const, text: "Cell text" }],
                },
              ],
            },
          ],
        },
      ],
    },
  ],
};

const detail = (version: ReturnType<typeof makeVersion>) => {
  return {
    status: "success" as const,
    data: { version, compatible: true as const, content: CONTENT },
  };
};

const listOf = (
  items: ReturnType<typeof makeVersion>[],
  nextCursor: null | string = null,
) => {
  return {
    status: "success" as const,
    data: { items, nextCursor, restoreEnabled: false },
  };
};

type Access = "editor" | "owner" | "viewer";

const yDocument = new Doc();

const mockSave = (
  access: Access,
  extra: Partial<{
    isArchived: boolean;
    document: null | { id: string; version: number };
    status: string;
  }> = {},
): void => {
  vi.mocked(useDocumentSave).mockReturnValue({
    access,
    document:
      extra.document === undefined
        ? { id: DOCUMENT_ID, version: 1 }
        : extra.document,
    user: { id: USER_ID, name: "Ada" },
    isArchived: extra.isArchived ?? false,
    yDocument,
    collaboration: extra.status === undefined ? null : { status: extra.status },
  } as unknown as ReturnType<typeof useDocumentSave>);
};

beforeAll(() => {
  Element.prototype.hasPointerCapture = (): boolean => false;
  Element.prototype.releasePointerCapture = (): void => undefined;
  Element.prototype.scrollIntoView = (): void => undefined;
});

beforeEach(() => {
  vi.mocked(documentVersionsListAction).mockResolvedValue(
    listOf([AUTO, NAMED, BASELINE]),
  );
  vi.mocked(documentVersionGetAction).mockImplementation((_id, versionId) => {
    const all = [AUTO, NAMED, BASELINE];

    return Promise.resolve(detail(all.find((v) => v.id === versionId) ?? AUTO));
  });
  vi.mocked(documentSharingGetAction).mockResolvedValue({
    status: "success",
    data: {
      link: null,
      members: [
        {
          userId: OTHER_ID,
          email: "alan@example.com",
          role: "editor",
          joinedAt: "2026-11-01T00:00:00.000Z",
        },
      ],
    },
  } as unknown as Awaited<ReturnType<typeof documentSharingGetAction>>);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void };

const createDeferred = <T,>(): Deferred<T> => {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });

  return { promise, resolve };
};

const openPanel = async (): Promise<HTMLElement> => {
  fireEvent.click(screen.getByRole("button", { name: "Version history" }));

  return await screen.findByRole("dialog", { name: "Version history" });
};

const flush = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
};

describe("DocumentVersionHistory", () => {
  it("has no entry on a draft", () => {
    mockSave("owner", { document: null });
    render(<DocumentVersionHistory />);

    expect(
      screen.queryByRole("button", { name: "Version history" }),
    ).toBeNull();
  });

  it.each(["signed-out", "session-changed", "access-revoked", "trashed"])(
    "has no entry once the connection ended with %s",
    (status) => {
      mockSave("owner", { status });
      render(<DocumentVersionHistory />);

      expect(
        screen.queryByRole("button", { name: "Version history" }),
      ).toBeNull();
    },
  );

  it("drops the loaded history when the connection ends for good", async () => {
    mockSave("owner");

    const { rerender } = render(<DocumentVersionHistory />);
    const panel = await openPanel();

    await within(panel).findByText("Before review");
    mockSave("owner", { status: "signed-out" });
    rerender(<DocumentVersionHistory />);

    expect(screen.queryByText("Before review")).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("lists the timeline with kinds, dates and attribution", async () => {
    mockSave("owner");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();
    const list = await within(panel).findByRole("list", {
      name: "Versions, newest first",
    });
    const rows = within(list).getAllByRole("listitem");

    expect(rows).toHaveLength(3);
    expect(rows[0]?.textContent).toContain("Automatic version");
    expect(rows[0]?.textContent).toContain("Automatic");
    expect(rows[1]?.textContent).toContain("Before review");
    expect(rows[1]?.textContent).toContain("You");
    expect(rows[2]?.textContent).toContain("Starting version");
  });

  it("names a checkpoint's creator from the members for the owner", async () => {
    vi.mocked(documentVersionsListAction).mockResolvedValue(
      listOf([
        makeVersion(5, {
          kind: "named",
          name: "Theirs",
          checkpointCreatorId: OTHER_ID,
        }),
      ]),
    );
    mockSave("owner");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();

    expect(await within(panel).findByText(/alan@example.com/)).toBeTruthy();
  });

  it("calls another person's checkpoint by a neutral name for an editor", async () => {
    vi.mocked(documentVersionsListAction).mockResolvedValue(
      listOf([
        makeVersion(5, {
          kind: "named",
          name: "Theirs",
          checkpointCreatorId: OTHER_ID,
        }),
      ]),
    );
    mockSave("editor");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();

    expect(await within(panel).findByText(/Another collaborator/)).toBeTruthy();
    expect(documentSharingGetAction).not.toHaveBeenCalled();
  });

  it("shows loading, then an empty list", async () => {
    const pending = createDeferred<ReturnType<typeof listOf>>();

    vi.mocked(documentVersionsListAction).mockReturnValue(pending.promise);
    mockSave("owner");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();

    expect(within(panel).getByText("Loading history…")).toBeTruthy();
    await act(async () => {
      pending.resolve(listOf([]));
      await pending.promise;
    });
    expect(within(panel).getByText(/No earlier versions yet/)).toBeTruthy();
  });

  it("shows an error and loads again on Try again", async () => {
    vi.mocked(documentVersionsListAction).mockResolvedValueOnce({
      status: "error",
      reason: "error",
      message: "Something went wrong. Please try again.",
    });
    mockSave("owner");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();

    expect(await within(panel).findByRole("alert")).toBeTruthy();
    fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));
    expect(await within(panel).findByText("Before review")).toBeTruthy();
    expect(documentVersionsListAction).toHaveBeenCalledTimes(2);
  });

  it("pages with the cursor and does not repeat a version", async () => {
    vi.mocked(documentVersionsListAction)
      .mockResolvedValueOnce(listOf([AUTO, NAMED], "2"))
      .mockResolvedValueOnce(listOf([NAMED, BASELINE]));
    mockSave("owner");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();

    await within(panel).findByText("Before review");
    fireEvent.click(
      within(panel).getByRole("button", { name: "Load older versions" }),
    );
    await within(panel).findByText("Starting version");

    expect(documentVersionsListAction).toHaveBeenLastCalledWith(
      DOCUMENT_ID,
      "2",
    );
    expect(within(panel).getAllByText("Before review")).toHaveLength(1);
    expect(
      within(panel).queryByRole("button", { name: "Load older versions" }),
    ).toBeNull();
  });

  it("keeps the loaded page when the next one fails", async () => {
    vi.mocked(documentVersionsListAction)
      .mockResolvedValueOnce(listOf([AUTO], "2"))
      .mockResolvedValueOnce({
        status: "error",
        reason: "error",
        message: "Next page failed",
      });
    mockSave("owner");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();

    await within(panel).findByText("Automatic version");
    fireEvent.click(
      within(panel).getByRole("button", { name: "Load older versions" }),
    );
    expect(await within(panel).findByText("Next page failed")).toBeTruthy();
    expect(within(panel).getByText("Automatic version")).toBeTruthy();
  });

  it("ignores a list that was out when the panel was closed and opened again", async () => {
    const slow = createDeferred<ReturnType<typeof listOf>>();

    vi.mocked(documentVersionsListAction)
      .mockReturnValueOnce(slow.promise)
      .mockResolvedValueOnce(listOf([NAMED]));
    mockSave("owner");
    render(<DocumentVersionHistory />);

    const panel = await openPanel();

    fireEvent.keyDown(panel, { key: "Escape" });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });
    fireEvent.click(screen.getByRole("button", { name: "Version history" }));
    await screen.findByText("Before review");
    await act(async () => {
      slow.resolve(listOf([BASELINE]));
      await slow.promise;
    });

    expect(screen.queryByText("Starting version")).toBeNull();
    expect(screen.getByText("Before review")).toBeTruthy();
  });

  describe("rights", () => {
    it("lets a viewer read but not name or delete", async () => {
      mockSave("viewer");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      expect(
        within(panel).queryByRole("button", { name: "Name this version" }),
      ).toBeNull();
      expect(
        within(panel).queryByRole("button", { name: /^Delete/ }),
      ).toBeNull();
    });

    it("lets an editor name but not delete", async () => {
      mockSave("editor");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      expect(
        within(panel).getByRole("button", { name: "Name this version" }),
      ).toBeTruthy();
      expect(
        within(panel).queryByRole("button", { name: /^Delete/ }),
      ).toBeNull();
    });

    it("lets the owner delete a protected version only", async () => {
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      expect(
        within(panel).getAllByRole("button", { name: /^Delete/ }),
      ).toHaveLength(1);
    });

    it("offers neither on an archived document", async () => {
      mockSave("owner", { isArchived: true });
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      expect(
        within(panel).queryByRole("button", { name: "Name this version" }),
      ).toBeNull();
      expect(
        within(panel).queryByRole("button", { name: /^Delete/ }),
      ).toBeNull();
      expect(within(panel).getByText(/Unarchive the document/)).toBeTruthy();
    });

    it.each(["not-found", "forbidden"] as const)(
      "drops everything when the list answers %s",
      async (reason) => {
        vi.mocked(documentVersionsListAction).mockResolvedValue({
          status: "error",
          reason,
          message: "Document not found",
        });
        mockSave("viewer");
        render(<DocumentVersionHistory />);

        const panel = await openPanel();

        expect(
          await within(panel).findByText(/no longer have access/),
        ).toBeTruthy();
        expect(within(panel).queryByRole("list")).toBeNull();
      },
    );

    it("has no restore button and never reads restoreEnabled", async () => {
      vi.mocked(documentVersionsListAction).mockResolvedValue({
        status: "success",
        data: { items: [NAMED], nextCursor: null, restoreEnabled: true },
      });
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));
      await within(panel).findByText("Old title");
      expect(screen.queryByRole("button", { name: /restore/i })).toBeNull();
    });
  });

  describe("preview", () => {
    it("draws the version read-only without touching the live document", async () => {
      const updates = vi.fn();

      yDocument.on("update", updates);
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));

      expect(await within(panel).findByText("Old title")).toBeTruthy();
      expect(within(panel).getByText("Cell text")).toBeTruthy();
      expect(panel.querySelector("[contenteditable='true']")).toBeNull();
      expect(panel.querySelector(".ProseMirror")).toBeNull();
      expect(updates).not.toHaveBeenCalled();
      expect(yDocument.share.size).toBe(0);
      expect(documentVersionGetAction).toHaveBeenCalledWith(
        DOCUMENT_ID,
        NAMED.id,
      );
      yDocument.off("update", updates);
    });

    it("explains a version of another editor schema and shows no content", async () => {
      vi.mocked(documentVersionGetAction).mockResolvedValue({
        status: "success",
        data: {
          version: NAMED,
          compatible: false,
          reason: "unsupported-schema",
        },
      });
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));

      expect(await within(panel).findByRole("note")).toBeTruthy();
      expect(within(panel).queryByText("Old title")).toBeNull();
    });

    it("shows an error for a version and retries it", async () => {
      vi.mocked(documentVersionGetAction).mockResolvedValueOnce({
        status: "error",
        reason: "error",
        message: "Could not read it",
      });
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));
      await within(panel).findByText("Could not read it");
      fireEvent.click(within(panel).getByRole("button", { name: "Try again" }));

      expect(await within(panel).findByText("Old title")).toBeTruthy();
    });

    it("puts two versions side by side with their dates and names", async () => {
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));
      await within(panel).findByText("Old title");

      const trigger = within(panel).getByRole("combobox", {
        name: "Compare with",
      });

      fireEvent.keyDown(trigger, { key: "Enter" });
      fireEvent.keyDown(
        await screen.findByRole("option", { name: /Starting version/ }),
        { key: "Enter" },
      );

      const a = await within(panel).findByRole("region", {
        name: "Version A",
      });
      const b = await within(panel).findByRole("region", {
        name: "Version B",
      });

      expect(a.textContent).toContain("Before review");
      expect(b.textContent).toContain("Starting version");
      await waitFor(() => {
        expect(within(b).getByText("Old title")).toBeTruthy();
      });
    });

    it("shows nothing of a version whose answer comes after Back", async () => {
      const pending = createDeferred<ReturnType<typeof detail>>();

      vi.mocked(documentVersionGetAction).mockReturnValue(pending.promise);
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));
      fireEvent.click(
        await within(panel).findByRole("button", { name: "Back to history" }),
      );
      await act(async () => {
        pending.resolve(detail(NAMED));
        await pending.promise;
      });

      expect(screen.queryByText("Old title")).toBeNull();
      expect(within(panel).getByRole("list")).toBeTruthy();
    });

    it("shows the last chosen version when two answers cross", async () => {
      const first = createDeferred<ReturnType<typeof detail>>();

      vi.mocked(documentVersionGetAction)
        .mockReturnValueOnce(first.promise)
        .mockResolvedValueOnce({
          status: "success",
          data: {
            version: AUTO,
            compatible: true,
            content: {
              type: "doc",
              content: [
                {
                  type: "paragraph",
                  content: [{ type: "text", text: "Newer text" }],
                },
              ],
            },
          },
        });
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));
      fireEvent.click(
        await within(panel).findByRole("button", { name: "Back to history" }),
      );
      fireEvent.click(within(panel).getByText("Automatic version"));
      await within(panel).findByText("Newer text");
      await act(async () => {
        first.resolve(detail(NAMED));
        await first.promise;
      });

      expect(within(panel).getByText("Newer text")).toBeTruthy();
      expect(screen.queryByText("Old title")).toBeNull();
    });

    it("drops a version that is read for a document left meanwhile", async () => {
      const pending = createDeferred<ReturnType<typeof detail>>();

      vi.mocked(documentVersionGetAction).mockReturnValue(pending.promise);
      mockSave("owner");

      const { rerender } = render(<DocumentVersionHistory />);
      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));
      mockSave("owner", { document: { id: OTHER_ID, version: 1 } });
      rerender(<DocumentVersionHistory />);
      await act(async () => {
        pending.resolve(detail(NAMED));
        await pending.promise;
      });

      expect(screen.queryByText("Old title")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });
  });

  describe("checkpoint", () => {
    const openDialog = async (): Promise<HTMLElement> => {
      mockSave("editor");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(
        within(panel).getByRole("button", { name: "Name this version" }),
      );

      return await screen.findByRole("dialog", { name: "Name this version" });
    };

    it("refuses a blank name without a request", async () => {
      const dialog = await openDialog();

      fireEvent.change(within(dialog).getByLabelText("Version name"), {
        target: { value: "   " },
      });
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Save version" }),
      );

      expect((await within(dialog).findByRole("alert")).textContent).toMatch(
        /1–120/,
      );
      expect(documentVersionCreateAction).not.toHaveBeenCalled();
    });

    it("refuses a name over 120 characters", async () => {
      const dialog = await openDialog();

      fireEvent.change(within(dialog).getByLabelText("Version name"), {
        target: { value: "a".repeat(121) },
      });
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Save version" }),
      );

      await within(dialog).findByText(/1–120/);
      expect(documentVersionCreateAction).not.toHaveBeenCalled();
    });

    it("adds the version the backend answered and closes", async () => {
      const created = makeVersion(4, {
        kind: "named",
        name: "Release",
        checkpointCreatorId: USER_ID,
      });

      vi.mocked(documentVersionCreateAction).mockResolvedValue(detail(created));

      const dialog = await openDialog();

      fireEvent.change(within(dialog).getByLabelText("Version name"), {
        target: { value: "  Release  " },
      });
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Save version" }),
      );

      await waitFor(() => {
        expect(
          screen.queryByRole("dialog", { name: "Name this version" }),
        ).toBeNull();
      });
      expect(documentVersionCreateAction).toHaveBeenCalledWith(DOCUMENT_ID, {
        name: "  Release  ",
      });
      expect(await screen.findByText("Release")).toBeTruthy();
    });

    it("shows a refusal, keeps the name and adds nothing", async () => {
      vi.mocked(documentVersionCreateAction).mockResolvedValue({
        status: "error",
        reason: "limit",
        message: "Protected history limit reached; the owner can delete some",
      });

      const dialog = await openDialog();

      fireEvent.change(within(dialog).getByLabelText("Version name"), {
        target: { value: "Release" },
      });
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Save version" }),
      );

      expect(
        await within(dialog).findByText(/Protected history limit/),
      ).toBeTruthy();
      expect(
        (within(dialog).getByLabelText("Version name") as HTMLInputElement)
          .value,
      ).toBe("Release");
      expect(screen.queryByText("Release", { selector: "span" })).toBeNull();
    });

    it("sends one request however often it is submitted", async () => {
      const pending = createDeferred<ReturnType<typeof detail>>();

      vi.mocked(documentVersionCreateAction).mockReturnValue(pending.promise);

      const dialog = await openDialog();

      fireEvent.change(within(dialog).getByLabelText("Version name"), {
        target: { value: "Release" },
      });

      const save = within(dialog).getByRole("button", { name: "Save version" });

      fireEvent.click(save);
      fireEvent.click(save);
      expect(documentVersionCreateAction).toHaveBeenCalledTimes(1);
      await act(async () => {
        pending.resolve(
          detail(makeVersion(4, { kind: "named", name: "Release" })),
        );
        await pending.promise;
      });
    });

    it("drops everything when the answer says access is gone", async () => {
      vi.mocked(documentVersionCreateAction).mockResolvedValue({
        status: "error",
        reason: "forbidden",
        message: "You do not have permission to do this with the document",
      });

      const dialog = await openDialog();

      fireEvent.change(within(dialog).getByLabelText("Version name"), {
        target: { value: "Release" },
      });
      fireEvent.click(
        within(dialog).getByRole("button", { name: "Save version" }),
      );

      expect(await screen.findByText(/no longer have access/)).toBeTruthy();
      expect(screen.queryByText("Before review")).toBeNull();
    });
  });

  describe("delete", () => {
    const openDelete = async (): Promise<HTMLElement> => {
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(
        within(panel).getByRole("button", {
          name: /^Delete Before review/,
        }),
      );

      return await screen.findByRole("alertdialog");
    };

    it("warns that the version is lost and keeps it on Cancel", async () => {
      const dialog = await openDelete();

      expect(dialog.textContent).toMatch(/can't be brought back/);
      expect(dialog.textContent).toMatch(/document itself stays/);
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });

      expect(documentVersionDeleteAction).not.toHaveBeenCalled();
      expect(screen.getByText("Before review")).toBeTruthy();
    });

    it("deletes on confirmation and says how much was freed", async () => {
      vi.mocked(documentVersionDeleteAction).mockResolvedValue({
        status: "success",
        data: null,
      });

      const dialog = await openDelete();

      fireEvent.click(
        within(dialog).getByRole("button", { name: "Delete version" }),
      );

      await waitFor(() => {
        expect(screen.queryByText("Before review")).toBeNull();
      });
      expect(documentVersionDeleteAction).toHaveBeenCalledWith(
        DOCUMENT_ID,
        NAMED.id,
      );
      expect(
        screen.getByText(/2\.0 KB of protected history freed/),
      ).toBeTruthy();
    });

    it("keeps the version and shows the reason when the backend refuses", async () => {
      vi.mocked(documentVersionDeleteAction).mockResolvedValue({
        status: "error",
        reason: "reserved",
        message: "Version is reserved by an unfinished restore",
      });

      const dialog = await openDelete();

      fireEvent.click(
        within(dialog).getByRole("button", { name: "Delete version" }),
      );

      expect(
        await within(dialog).findByText(/reserved by an unfinished restore/),
      ).toBeTruthy();
      expect(screen.queryByText(/protected history freed/)).toBeNull();
      fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
      await waitFor(() => {
        expect(screen.queryByRole("alertdialog")).toBeNull();
      });
      expect(screen.getByText("Before review")).toBeTruthy();
    });

    it("shows no deletion when access was lost during the request", async () => {
      vi.mocked(documentVersionDeleteAction).mockResolvedValue({
        status: "error",
        reason: "not-found",
        message: "Document not found",
      });

      const dialog = await openDelete();

      fireEvent.click(
        within(dialog).getByRole("button", { name: "Delete version" }),
      );

      expect(await screen.findByText(/no longer have access/)).toBeTruthy();
      expect(screen.queryByText(/protected history freed/)).toBeNull();
      expect(screen.queryByText("Before review")).toBeNull();
    });

    it("deletes from the preview and returns to the list without it", async () => {
      vi.mocked(documentVersionDeleteAction).mockResolvedValue({
        status: "success",
        data: null,
      });
      mockSave("owner");
      render(<DocumentVersionHistory />);

      const panel = await openPanel();

      await within(panel).findByText("Before review");
      fireEvent.click(within(panel).getByText("Before review"));
      fireEvent.click(
        await within(panel).findByRole("button", {
          name: "Delete this version",
        }),
      );
      fireEvent.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Delete version",
        }),
      );

      await waitFor(() => {
        expect(documentVersionDeleteAction).toHaveBeenCalled();
      });
      await flush();
      expect(screen.queryByText("Old title")).toBeNull();
    });
  });
});
