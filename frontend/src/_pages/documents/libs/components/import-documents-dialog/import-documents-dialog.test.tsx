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
import { type DeliverDocumentChangesOptions } from "~/_pages/document-editor/libs/helpers/deliver-document-changes.helper";
import {
  uploadAttachment,
  type UploadAttachmentResult,
} from "~/packages/attachments/attachments";
import {
  documentCreateAction,
  type DocumentCreateActionResult,
} from "~/packages/documents/documents";
import { documentsMoveAction } from "~/packages/spaces/spaces";

// A PNG big enough for the parser to read as a picture.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const deliver = vi.hoisted(() =>
  vi.fn<(options: DeliverDocumentChangesOptions) => void>(),
);

const refresh = vi.hoisted(() => vi.fn());

vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));
vi.mock("~/packages/documents/documents", () => ({
  collaborationTicketAfterLeavingAction: vi.fn(),
  documentCreateAction: vi.fn(),
}));
vi.mock("~/packages/attachments/attachments", () => ({
  uploadAttachment: vi.fn(),
}));
vi.mock(
  "~/_pages/document-editor/libs/helpers/deliver-document-changes.helper",
  () => ({ deliverDocumentChanges: deliver }),
);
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

// Closes the dialog that renderDialog drew; null when none is mounted.
let closeDialog: (() => void) | null = null;

const renderDialog = (
  target: Parameters<typeof ImportDocumentsDialog>[0]["target"] = null,
): void => {
  const draw = (isOpen: boolean) => (
    <ImportDocumentsDialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      target={target}
      userId="user-1"
    />
  );
  const { rerender } = render(draw(true));

  closeDialog = () => {
    rerender(draw(false));
  };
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

let uploads = 0;

const uploaded = (): UploadAttachmentResult => {
  uploads += 1;

  return {
    status: "created",
    attachment: {
      id: `aaaaaaaa-0000-4000-8000-${String(uploads).padStart(12, "0")}`,
      kind: "image",
      name: "x.png",
      size: 3,
      contentType: "image/png",
      width: null,
      height: null,
    },
  };
};

beforeEach(() => {
  uploads = 0;
  vi.mocked(uploadAttachment).mockResolvedValue({
    status: "error",
    reason: "unreachable",
    message: "x",
  });
  // The room's side: the Y.Doc syncs, then the changes are acknowledged.
  deliver.mockImplementation((options) => {
    options.onSynced?.();
    options.onEnd?.({ status: "saved" });
  });
  vi.mocked(documentCreateAction).mockImplementation(() =>
    Promise.resolve(success(crypto.randomUUID())),
  );
  vi.mocked(documentsMoveAction).mockResolvedValue({
    status: "success",
    data: null,
  });
});

afterEach(async () => {
  if (closeDialog !== null) {
    // Radix's focus scope hands focus back in a timer it sets when the dialog
    // leaves. Unmounting an open dialog lets that timer fire after the test
    // environment is gone, so close it, wait for it to leave and for the
    // timer, and only then unmount.
    closeDialog();
    closeDialog = null;
    await waitFor(
      () => {
        expect(screen.queryByRole("dialog")).toBeNull();
      },
      { timeout: 5000 },
    );
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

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

  it("does not send the same files again after a run ended", async () => {
    renderDialog();
    pick([makeFile("a.md", "# A")]);
    await start();
    await waitFor(() => {
      expect(documentCreateAction).toHaveBeenCalledTimes(1);
    });
    await screen.findByText(/created/);

    const button = screen.getByRole("button", { name: /^Import 1 file/ });

    expect(button).toHaveAttribute("aria-disabled", "true");
    await act(async () => {
      fireEvent.click(button);
      await Promise.resolve();
    });
    expect(documentCreateAction).toHaveBeenCalledTimes(1);

    pick([makeFile("b.md", "# B")]);
    expect(
      screen.getByRole("button", { name: /^Import 1 file/ }),
    ).not.toHaveAttribute("aria-disabled");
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
    expect(row).toHaveTextContent(/1 web image became a link/i);
  });

  it("uploads each picture, replaces its placeholder, and moves the document into the space after that", async () => {
    vi.mocked(uploadAttachment).mockImplementation(() =>
      Promise.resolve(uploaded()),
    );

    const order: string[] = [];

    deliver.mockImplementation((options) => {
      order.push("replace");
      options.onSynced?.();
      options.onEnd?.({ status: "saved" });
    });
    vi.mocked(documentsMoveAction).mockImplementation(() => {
      order.push("move");

      return Promise.resolve({ status: "success", data: null });
    });
    renderDialog({ folderId: null, name: "Team", spaceId: "s1" });
    pick([
      makeFile(
        "page.md",
        `# T\n\n![One](data:image/png;base64,${PNG_BASE64})\n\n![Two](data:image/png;base64,${PNG_BASE64})\n`,
      ),
    ]);
    await start();

    const row = await screen.findByText(/created with changes/);

    expect(row).toHaveTextContent(/2 images uploaded/);
    expect(row).not.toHaveTextContent(/not imported/);
    expect(uploadAttachment).toHaveBeenCalledTimes(2);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver.mock.calls[0]?.[0]).toMatchObject({
      access: "owner",
      userId: "user-1",
    });
    expect(order).toEqual(["replace", "move"]);
  });

  it("names the pictures it uploaded and each one it could not, with the reason", async () => {
    vi.mocked(uploadAttachment)
      .mockResolvedValueOnce(uploaded())
      .mockResolvedValueOnce({
        status: "error",
        reason: "refused",
        code: "image-too-large",
        message: "x",
      });
    renderDialog();
    pick([
      makeFile(
        "page.md",
        `# T\n\n![One](data:image/png;base64,${PNG_BASE64})\n\n![Two](data:image/png;base64,${PNG_BASE64})\n`,
      ),
    ]);
    await start();

    const row = await screen.findByText(/created with changes/);

    expect(row).toHaveTextContent(/1 image not imported/);
    expect(row).toHaveTextContent(/1 image uploaded/);
    expect(row).toHaveTextContent(
      /wasn't uploaded: The picture is larger than 10 MB\./,
    );
  });

  it("a failed replacement leaves the placeholders, says so, and still moves the document", async () => {
    vi.mocked(uploadAttachment).mockImplementation(() =>
      Promise.resolve(uploaded()),
    );
    deliver.mockImplementation((options) => {
      options.onEnd?.({ status: "failed", reason: "generation-changed" });
    });
    renderDialog({ folderId: null, name: "Team", spaceId: "s1" });
    pick([
      makeFile(
        "page.md",
        `# T\n\n![One](data:image/png;base64,${PNG_BASE64})\n`,
      ),
    ]);
    await start();

    const row = await screen.findByText(/created with changes/);

    expect(row).toHaveTextContent(
      /The pictures were uploaded but couldn't be placed: open the document and add them again \(the document was restored in the meantime/,
    );
    expect(row).toHaveTextContent(/1 image not imported/);
    expect(documentsMoveAction).toHaveBeenCalledTimes(1);
  });

  it("refuses a file with more than 100 pictures before anything is created", async () => {
    renderDialog();

    const images = Array.from(
      { length: 101 },
      (_, index) => `![P${String(index)}](data:image/png;base64,${PNG_BASE64})`,
    ).join("\n\n");

    pick([makeFile("many.md", `# T\n\n${images}\n`)]);
    await start();

    expect(await screen.findByText(/not created: .*101/)).toBeInTheDocument();
    expect(documentCreateAction).not.toHaveBeenCalled();
    expect(uploadAttachment).not.toHaveBeenCalled();
  });

  it("uploads nothing when the document was already made by an earlier try", async () => {
    vi.mocked(documentCreateAction).mockResolvedValueOnce({
      status: "success",
      created: false,
      data: { id: "d1", version: 1, createdAt: "", updatedAt: "" },
    });
    renderDialog();
    pick([
      makeFile(
        "page.md",
        `# T\n\n![One](data:image/png;base64,${PNG_BASE64})\n`,
      ),
    ]);
    await start();

    const row = await screen.findByText(/created with changes/);

    expect(row).toHaveTextContent(/earlier try/);
    expect(uploadAttachment).not.toHaveBeenCalled();
    expect(deliver).not.toHaveBeenCalled();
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
