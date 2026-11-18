import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { zipSync } from "fflate";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildDocx,
  encode,
  paragraph,
  picture,
} from "../../import-document/libs/test-helpers/build-docx.helper";
import { ImportDocumentsDialog } from "./import-documents-dialog";
import {
  documentCreateAction,
  type DocumentCreateActionResult,
} from "~/packages/documents/documents";
import { documentsMoveAction } from "~/packages/spaces/spaces";

const refresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));
vi.mock("~/packages/documents/documents", () => ({
  documentCreateAction: vi.fn(),
}));
vi.mock("~/packages/spaces/spaces", () => ({
  documentsMoveAction: vi.fn(),
}));

const onOpenChange = vi.fn();

const makeFile = (name: string, content: string, size?: number): File => {
  const file = new File([content], name);

  if (size !== undefined) {
    Object.defineProperty(file, "size", { value: size });
  }

  Object.defineProperty(file, "text", {
    configurable: true,
    value: () => Promise.resolve(content),
  });

  return file;
};

const makeBinaryFile = (name: string, bytes: Uint8Array): File => {
  const file = new File([bytes as BlobPart], name);

  Object.defineProperty(file, "arrayBuffer", {
    configurable: true,
    value: () =>
      Promise.resolve(
        bytes.buffer.slice(
          bytes.byteOffset,
          bytes.byteOffset + bytes.byteLength,
        ),
      ),
  });

  return file;
};

const makeZip = (files: Record<string, string>): File =>
  makeBinaryFile(
    "notes.zip",
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([name, text]) => [name, encode(text)]),
      ),
    ),
  );

const success = (id: string): DocumentCreateActionResult => ({
  status: "success",
  created: true,
  data: { id, version: 1, createdAt: "", updatedAt: "" },
});

const renderDialog = (
  target: Parameters<typeof ImportDocumentsDialog>[0]["target"] = null,
): void => {
  render(
    <ImportDocumentsDialog
      isOpen
      onOpenChange={onOpenChange}
      target={target}
      userId="user-1"
    />,
  );
};

const pick = (files: File[]): void => {
  fireEvent.change(screen.getByLabelText(/^Files/), { target: { files } });
};

const start = async (): Promise<void> => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: /^Import \d+ file/ }));
    await Promise.resolve();
  });
};

const sentPayloads = (): { draftId?: string | undefined; state: string }[] =>
  vi.mocked(documentCreateAction).mock.calls.map(([payload]) => payload);

beforeEach(() => {
  vi.mocked(documentCreateAction).mockImplementation(() =>
    Promise.resolve(success(crypto.randomUUID())),
  );
  vi.mocked(documentsMoveAction).mockResolvedValue({
    status: "success",
    data: null,
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("ImportDocumentsDialog", () => {
  it("imports 20 files one by one, each with its own draft id; a 21st is refused before reading", async () => {
    renderDialog();

    const tooMany = Array.from({ length: 21 }, (_, index) =>
      makeFile(`n${String(index)}.md`, "# T"),
    );
    const text = vi.fn();

    Object.defineProperty(tooMany[0], "text", { value: text });
    pick(tooMany);

    expect(screen.getByRole("alert")).toHaveTextContent(/at most 20/);
    expect(text).not.toHaveBeenCalled();

    const files = Array.from({ length: 20 }, (_, index) =>
      makeFile(`n${String(index)}.md`, `# Title ${String(index)}`),
    );

    pick(files);
    await start();

    await waitFor(
      () => {
        expect(documentCreateAction).toHaveBeenCalledTimes(20);
      },
      { timeout: 20_000 },
    );

    const draftIds = sentPayloads().map((payload) => payload.draftId);

    expect(new Set(draftIds).size).toBe(20);
    await waitFor(() => {
      expect(refresh).toHaveBeenCalledTimes(1);
    });
  }, 30_000);

  it("refuses a file over 5 MiB without reading it and goes on", async () => {
    renderDialog();

    const big = makeFile("big.md", "# Big", 5 * 1024 * 1024 + 1);
    const text = vi.fn();

    Object.defineProperty(big, "text", { value: text });
    pick([big, makeFile("ok.md", "# Ok")]);
    await start();

    expect(await screen.findByText(/larger than 5 MiB/)).toBeInTheDocument();
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(1);
    });
    expect(text).not.toHaveBeenCalled();
  });

  it("retries a lost answer with the same draft id", async () => {
    vi.mocked(documentCreateAction).mockResolvedValueOnce({
      status: "error",
      message: "x",
    });
    renderDialog();
    pick([makeFile("a.md", "# A")]);
    await start();

    const retry = await screen.findByRole("button", { name: "Try again" });

    await act(async () => {
      fireEvent.click(retry);
      await Promise.resolve();
    });
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(2);
    });

    const [first, second] = sentPayloads();

    expect(first?.draftId).toBeDefined();
    expect(second?.draftId).toBe(first?.draftId);
  });

  it("names a data: picture and an exported attachment block, and keeps a web picture as a link", async () => {
    renderDialog();

    const html = [
      "<h1>Doc</h1>",
      "<p><img src='data:image/png;base64,iVBORw0KGgo=' alt='Inline'></p>",
      "<div data-type='file' data-attachment-id='3b241101-e2bb-4255-8caf-4136c566a962' data-name='plan.pdf'></div>",
      "<p><img src='https://example.com/a.png' alt='Web'></p>",
    ].join("");

    pick([makeFile("page.html", html)]);
    await start();

    const row = await screen.findByText(/created with changes/);

    expect(row).toHaveTextContent(/1 image not imported.*1 file not imported/i);
    expect(row).toHaveTextContent(/1 web image became links/i);
  });

  it("moves the new document into the space on its screen, and says so when the move fails", async () => {
    vi.mocked(documentsMoveAction).mockResolvedValueOnce({
      status: "error",
      reason: "document-limit",
      message: "limit",
    });
    renderDialog({ folderId: "f1", name: "Team", spaceId: "s1" });
    pick([makeFile("a.md", "# A"), makeFile("b.md", "# B")]);
    await start();

    await waitFor(() => {
      expect(documentsMoveAction).toHaveBeenCalledTimes(2);
    });
    expect(documentsMoveAction).toHaveBeenCalledWith(expect.any(Array), {
      spaceId: "s1",
      folderId: "f1",
    });
    expect(
      await screen.findByText(/it is in All documents/),
    ).toBeInTheDocument();
  });

  it("does not stop at a refused file, and stops the rest on session-changed", async () => {
    vi.mocked(documentCreateAction)
      .mockResolvedValueOnce({ status: "invalid" })
      .mockResolvedValueOnce({ status: "session-changed" });
    renderDialog();
    pick([
      makeFile("a.md", "# A"),
      makeFile("b.md", "# B"),
      makeFile("c.md", "# C"),
    ]);
    await start();

    await waitFor(() => {
      expect(screen.getAllByText(/not created/)).toHaveLength(3);
    });
    expect(documentCreateAction).toHaveBeenCalledTimes(2);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("does not close while importing", async () => {
    const pending = Promise.withResolvers<DocumentCreateActionResult>();

    vi.mocked(documentCreateAction).mockReturnValue(pending.promise);
    renderDialog();
    pick([makeFile("a.md", "# A")]);
    await start();
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalled();
    });

    expect(screen.getByRole("button", { name: "Importing…" })).toHaveAttribute(
      "aria-disabled",
      "true",
    );
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => {
      pending.resolve(success("d1"));
      await pending.promise;
    });
    fireEvent.click(await screen.findByRole("button", { name: "Done" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("makes a document for each text file of a zip and counts the files it skipped", async () => {
    renderDialog();
    pick([
      makeZip({
        "a/one.md": "# One\n\n![p](p.png)",
        "two.md": "# Two",
        "three.html": "<h1>Three</h1>",
        "readme.txt": "x",
        "__MACOSX/._two.md": "x",
      }),
    ]);
    await start();

    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(3);
    });
    expect(
      await screen.findByText(/1 file in the archive was skipped/),
    ).toBeInTheDocument();
    expect(screen.getByText(/notes.zip › a\/one.md/)).toBeInTheDocument();
    expect(sentPayloads().map((payload) => payload.draftId)).toHaveLength(3);
  });

  it("refuses a zip with an unsafe path before any document is made", async () => {
    renderDialog();
    pick([makeZip({ "ok.md": "# Ok", "../evil.md": "# Evil" })]);
    await start();

    expect(
      await screen.findByText(/This archive has an unsafe path/),
    ).toBeInTheDocument();
    expect(documentCreateAction).not.toHaveBeenCalled();
  });

  it("refuses a zip of 101 documents whole, and counts archives with the files chosen", async () => {
    renderDialog();

    const many = (count: number): Record<string, string> =>
      Object.fromEntries(
        Array.from({ length: count }, (_, index) => [
          `d${String(index)}.md`,
          "# T",
        ]),
      );

    pick([makeZip(many(101))]);
    await start();

    expect(
      await screen.findByText(
        /This archive holds 101 documents; up to 100 can be imported at a time/,
      ),
    ).toBeInTheDocument();
    expect(documentCreateAction).not.toHaveBeenCalled();
  });

  it("refuses a file after 100 documents are already held, and makes none of it", async () => {
    renderDialog();

    const hundred = Object.fromEntries(
      Array.from({ length: 100 }, (_, index) => [
        `d${String(index)}.md`,
        "# T",
      ]),
    );

    pick([makeZip(hundred), makeFile("one-more.md", "# More")]);
    await start();

    expect(
      await screen.findByText(/up to 100 documents can be imported at a time/),
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(100);
    });
  });

  it("refuses a .docx over 25 MiB and a .zip over 200 MiB without reading them", async () => {
    renderDialog();

    const docx = makeBinaryFile("big.docx", new Uint8Array(1));
    const zip = makeBinaryFile("big.zip", new Uint8Array(1));
    const read = vi.fn();

    Object.defineProperty(docx, "size", { value: 25 * 1024 * 1024 + 1 });
    Object.defineProperty(zip, "size", { value: 200 * 1024 * 1024 + 1 });
    Object.defineProperty(docx, "arrayBuffer", { value: read });
    Object.defineProperty(zip, "arrayBuffer", { value: read });
    pick([docx, zip]);
    await start();

    expect(await screen.findByText(/larger than 25 MiB/)).toBeInTheDocument();
    expect(screen.getByText(/larger than 200 MiB/)).toBeInTheDocument();
    expect(read).not.toHaveBeenCalled();
    expect(documentCreateAction).not.toHaveBeenCalled();
  });

  it("imports a .docx and names what it lost in the line of changes", async () => {
    renderDialog();

    const body = `<w:p><w:r><w:rPr><w:rFonts w:ascii="Comic Sans MS"/><w:color w:val="FF0000"/></w:rPr><w:t>Red</w:t></w:r></w:p>${paragraph("Title", "Heading1")}${picture}`;

    pick([makeBinaryFile("report.docx", buildDocx({ body }))]);
    await start();

    const row = await screen.findByText(/created with changes/);

    expect(row).toHaveTextContent(/fonts and text colors weren't imported/);
    expect(row).toHaveTextContent(/1 image not imported/);
    expect(documentCreateAction).toHaveBeenCalledTimes(1);
  });
});
