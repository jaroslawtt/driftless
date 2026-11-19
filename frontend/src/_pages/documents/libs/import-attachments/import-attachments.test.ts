import {
  checkYjsDocument,
  COLLABORATION_FRAGMENT_NAME,
  contentToHtml,
  type DocumentContent,
  type DocumentContentPayload,
  documentContentValidationSchema,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { afterEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";
import {
  parseImportFile,
  type ImportAttachment,
  type ParsedImport,
} from "../import-document/import-document";
import {
  attachImportedFiles,
  getAttachmentLimitRefusal,
  uploadImportAttachments,
} from "./import-attachments";
import { deliverDocumentChanges } from "~/_pages/document-editor/libs/helpers/deliver-document-changes.helper";
import { FakeCollaborationRoom } from "~/_pages/document-editor/libs/test-helpers/fake-collaboration-room.helper";
import { type UploadAttachmentResult } from "~/packages/attachments/attachments";

const getTicket = vi.hoisted(() => vi.fn());

vi.mock("~/packages/documents/documents", () => ({
  collaborationTicketAfterLeavingAction: getTicket,
}));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const USER_ID = "5f1e2d3c-4b5a-4c6d-8e7f-0a1b2c3d4e5f";
const GENERATION = "11111111-2222-4333-8444-555555555555";
const OLD_IMAGE_ID = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";
const OLD_FILE_ID = "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21";
const MIB = 1024 * 1024;
const IMAGE_JSON = String.raw`"type":"image"`;
// A 1x1 PNG.
const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";

const parsed: ParsedImport[] = [];

const parse = (
  text: string,
  options: { assets?: Map<string, Uint8Array>; fileName?: string } = {},
): ParsedImport => {
  const result = parseImportFile({
    fileName: options.fileName ?? "notes.md",
    text,
    ...(options.assets === undefined ? {} : { assets: options.assets }),
  });

  if (result.status !== "ok") {
    throw new Error(`refused: ${result.message}`);
  }

  parsed.push(result);

  return result;
};

const getJson = (doc: Y.Doc): DocumentContentPayload => {
  return documentContentValidationSchema.parse(
    yXmlFragmentToDocumentContent(
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    ),
  );
};

const makeRoom = (document: Y.Doc): FakeCollaborationRoom => {
  const roomDoc = new Y.Doc();

  Y.applyUpdate(roomDoc, Y.encodeStateAsUpdate(document));

  return new FakeCollaborationRoom(roomDoc);
};

let created = 0;

// The upload's answer: a new attachment, never the id the file had.
const accept = (
  kind: "file" | "image",
  name: string,
): UploadAttachmentResult => {
  created += 1;

  return {
    status: "created",
    attachment: {
      id: `aaaaaaaa-0000-4000-8000-${String(created).padStart(12, "0")}`,
      kind,
      name,
      size: 3,
      contentType: kind === "image" ? "image/png" : "application/octet-stream",
      width: null,
      height: null,
    },
  };
};

const uploadAll = (file: File): UploadAttachmentResult => {
  return accept(
    file.type.startsWith("image/") || file.name.endsWith(".png")
      ? "image"
      : "file",
    file.name,
  );
};

const run = async (
  result: ParsedImport,
  room: FakeCollaborationRoom,
  options: {
    timeout?: number;
    upload?: (options: {
      documentId: string;
      file: File;
    }) => Promise<UploadAttachmentResult>;
  } = {},
): ReturnType<typeof attachImportedFiles> => {
  return await attachImportedFiles({
    attachments: result.attachments,
    document: result.document,
    documentId: DOCUMENT_ID,
    userId: USER_ID,
    upload: options.upload ?? (({ file }) => Promise.resolve(uploadAll(file))),
    wait: () => Promise.resolve(),
    deliver: (deliverOptions) => {
      deliverDocumentChanges({
        ...deliverOptions,
        WebSocketPolyfill: room.createSocket(),
        ...(options.timeout === undefined ? {} : { timeout: options.timeout }),
      });
    },
  });
};

const withImageAndFile = (): ParsedImport => {
  return parse(
    `# Title\n\nBefore\n\n![Pixel](data:image/png;base64,${PNG_BASE64})\n\nAfter\n`,
  );
};

const fakeAttachment = (bytes: number): ImportAttachment => {
  const data = new Uint8Array(1);

  Object.defineProperty(data, "byteLength", { value: bytes });

  return {
    alt: "",
    bytes: data,
    contentType: "image/png",
    kind: "image",
    name: "x.png",
    path: null,
    placeholder: new Y.XmlElement("paragraph"),
  };
};

afterEach(() => {
  for (const result of parsed.splice(0)) {
    result.document.destroy();
  }

  created = 0;
  getTicket.mockReset();
  getTicket.mockImplementation(() =>
    Promise.resolve({
      status: "success",
      data: {
        ticket: "T",
        url: "ws://localhost:3001/collaboration",
        access: "owner",
        userId: USER_ID,
        generation: GENERATION,
      },
    }),
  );
});

getTicket.mockImplementation(() =>
  Promise.resolve({
    status: "success",
    data: {
      ticket: "T",
      url: "ws://localhost:3001/collaboration",
      access: "owner",
      userId: USER_ID,
      generation: GENERATION,
    },
  }),
);

describe("getAttachmentLimitRefusal", () => {
  it("refuses 101 pictures and files, takes 100", () => {
    const attachments = Array.from({ length: 101 }, () => fakeAttachment(1));

    expect(getAttachmentLimitRefusal(attachments)).toMatch(/101/);
    expect(getAttachmentLimitRefusal(attachments.slice(1))).toBeNull();
  });

  it("refuses more than 200 MiB, takes exactly 200", () => {
    expect(
      getAttachmentLimitRefusal([
        fakeAttachment(100 * MIB),
        fakeAttachment(100 * MIB + 1),
      ]),
    ).toMatch(/200 MiB/);
    expect(
      getAttachmentLimitRefusal([
        fakeAttachment(100 * MIB),
        fakeAttachment(100 * MIB),
      ]),
    ).toBeNull();
  });

  it("does not count entries with no bytes", () => {
    const attachments = Array.from({ length: 150 }, () => ({
      ...fakeAttachment(1),
      bytes: null,
    }));

    expect(getAttachmentLimitRefusal(attachments)).toBeNull();
  });
});

describe("uploadImportAttachments", () => {
  const entries = (count: number): ImportAttachment[] =>
    Array.from({ length: count }, (_, index) => ({
      ...fakeAttachment(1),
      name: `p${String(index)}.png`,
    }));

  it("uploads one file at a time, in order", async () => {
    let running = 0;
    let most = 0;
    const names: string[] = [];
    const outcomes = await uploadImportAttachments({
      attachments: entries(3),
      documentId: DOCUMENT_ID,
      upload: async ({ file }) => {
        running += 1;
        most = Math.max(most, running);
        names.push(file.name);
        await Promise.resolve();
        running -= 1;

        return uploadAll(file);
      },
    });

    expect(most).toBe(1);
    expect(names).toEqual(["p0.png", "p1.png", "p2.png"]);
    expect(outcomes.map((outcome) => outcome?.status)).toEqual([
      "uploaded",
      "uploaded",
      "uploaded",
    ]);
  });

  it("waits out a 429's Retry-After and sends the same file again", async () => {
    const wait = vi.fn(() => Promise.resolve());
    const names: string[] = [];
    let calls = 0;
    const outcomes = await uploadImportAttachments({
      attachments: entries(2),
      documentId: DOCUMENT_ID,
      wait,
      upload: ({ file }) => {
        names.push(file.name);
        calls += 1;

        return Promise.resolve(
          calls === 1
            ? {
                status: "error",
                reason: "rate-limited",
                message: "x",
                retryAfterSeconds: 2,
              }
            : uploadAll(file),
        );
      },
    });

    expect(wait).toHaveBeenCalledTimes(1);
    expect(wait).toHaveBeenCalledWith(2000);
    expect(names).toEqual(["p0.png", "p0.png", "p1.png"]);
    expect(outcomes.map((outcome) => outcome?.status)).toEqual([
      "uploaded",
      "uploaded",
    ]);
  });

  it("gives up on a file the limiter never lets through and goes on", async () => {
    const wait = vi.fn(() => Promise.resolve());
    const outcomes = await uploadImportAttachments({
      attachments: entries(2),
      documentId: DOCUMENT_ID,
      wait,
      upload: ({ file }) =>
        Promise.resolve(
          file.name === "p0.png"
            ? { status: "error", reason: "rate-limited", message: "x" }
            : uploadAll(file),
        ),
    });

    expect(outcomes[0]).toMatchObject({ status: "refused" });
    expect(outcomes[1]).toMatchObject({ status: "uploaded" });
    expect(wait).toHaveBeenCalledWith(2000);
  });

  it("refuses a file by the server's code and goes on with the rest", async () => {
    const outcomes = await uploadImportAttachments({
      attachments: entries(3),
      documentId: DOCUMENT_ID,
      upload: ({ file }) =>
        Promise.resolve(
          file.name === "p0.png"
            ? {
                status: "error",
                reason: "refused",
                code: "file-too-large",
                message: "x",
              }
            : file.name === "p1.png"
              ? {
                  status: "error",
                  reason: "refused",
                  code: "invalid-image",
                  message: "x",
                }
              : uploadAll(file),
        ),
    });

    expect(outcomes[0]).toEqual({
      status: "refused",
      message: "The file is larger than 25 MB.",
    });
    expect(outcomes[1]).toMatchObject({ status: "refused" });
    expect(outcomes[2]).toMatchObject({ status: "uploaded" });
  });

  it("an owner's full storage ends the run: the rest are not sent", async () => {
    const upload = vi.fn(({ file }: { file: File }) =>
      Promise.resolve<UploadAttachmentResult>(
        file.name === "p1.png"
          ? {
              status: "error",
              reason: "refused",
              code: "owner-quota",
              message: "x",
            }
          : uploadAll(file),
      ),
    );
    const outcomes = await uploadImportAttachments({
      attachments: entries(4),
      documentId: DOCUMENT_ID,
      upload,
    });

    expect(upload).toHaveBeenCalledTimes(2);
    expect(outcomes.map((outcome) => outcome?.status)).toEqual([
      "uploaded",
      "refused",
      "refused",
      "refused",
    ]);
    expect(outcomes[3]).toEqual(outcomes[1]);
  });

  it("leaves an entry with no bytes alone", async () => {
    const upload = vi.fn(({ file }: { file: File }) =>
      Promise.resolve(uploadAll(file)),
    );
    const outcomes = await uploadImportAttachments({
      attachments: [{ ...fakeAttachment(1), bytes: null }, ...entries(1)],
      documentId: DOCUMENT_ID,
      upload,
    });

    expect(outcomes[0]).toBeNull();
    expect(upload).toHaveBeenCalledTimes(1);
  });
});

describe("attachImportedFiles", () => {
  it("replaces the placeholder with an image node of the new id, text untouched", async () => {
    const result = withImageAndFile();
    const room = makeRoom(result.document);
    const before = getJson(room.doc);

    expect(JSON.stringify(before)).toContain("Image not imported: Pixel");

    const outcome = await run(result, room);
    const after = getJson(room.doc);
    const json = JSON.stringify(after);

    expect(outcome.lines).toEqual(["1 image uploaded"]);
    expect(outcome.notImported).toEqual({ files: 0, images: 0 });
    expect(json).not.toContain("not imported");
    expect(after.content.map((node) => node.type)).toEqual([
      "heading",
      "paragraph",
      "image",
      "paragraph",
    ]);
    expect(after.content[2]).toEqual({
      type: "image",
      attrs: {
        attachmentId: "aaaaaaaa-0000-4000-8000-000000000001",
        alt: "Pixel",
      },
    });
    expect(after.content[0]).toEqual(before.content[0]);
    expect(after.content[1]).toEqual(before.content[1]);
    expect(after.content[3]).toEqual(before.content[3]);
    expect(checkYjsDocument(room.doc)).not.toBeNull();
  });

  it("places a file node with the answer's name and size", async () => {
    const html = parse(
      `<h1>T</h1><div data-type='file' data-attachment-id='${OLD_FILE_ID}'><a href='assets/${OLD_FILE_ID}-report.pdf'>report.pdf</a></div>`,
      {
        assets: new Map([
          [`assets/${OLD_FILE_ID}-report.pdf`, new Uint8Array([1, 2, 3])],
        ]),
        fileName: "e.html",
      },
    );
    const room = makeRoom(html.document);
    const outcome = await run(html, room);
    const after = getJson(room.doc);

    expect(outcome.lines).toEqual(["1 file uploaded"]);
    expect(after.content[1]).toEqual({
      type: "file",
      attrs: {
        attachmentId: "aaaaaaaa-0000-4000-8000-000000000001",
        name: "report.pdf",
        size: 3,
      },
    });
    expect(JSON.stringify(after)).not.toContain(OLD_FILE_ID);
  });

  it("takes the node type from the server's answer, not the source's guess", async () => {
    const result = withImageAndFile();
    const room = makeRoom(result.document);
    const outcome = await run(result, room, {
      upload: () => Promise.resolve(accept("file", "pixel.png")),
    });
    const node = getJson(room.doc).content.find(
      (entry) => entry.type === "file",
    );

    expect(outcome.lines).toEqual(["1 file uploaded"]);
    expect(node).toMatchObject({
      attrs: { name: "pixel.png", size: 3 },
    });
    expect(JSON.stringify(getJson(room.doc))).not.toContain(IMAGE_JSON);
  });

  it("a refused file keeps its placeholder and says why; the others go in", async () => {
    const result = parse(
      `# T\n\n![One](data:image/png;base64,${PNG_BASE64})\n\n![Two](data:image/png;base64,${PNG_BASE64})\n`,
    );
    const room = makeRoom(result.document);
    let calls = 0;
    const outcome = await run(result, room, {
      upload: ({ file }) => {
        calls += 1;

        return Promise.resolve(
          calls === 1
            ? {
                status: "error",
                reason: "refused",
                code: "image-too-large",
                message: "x",
              }
            : uploadAll(file),
        );
      },
    });
    const types = getJson(room.doc).content.map((node) => node.type);

    expect(outcome.lines).toContain("1 image uploaded");
    expect(
      outcome.lines.some((line) =>
        line.endsWith("wasn't uploaded: The picture is larger than 10 MB."),
      ),
    ).toBe(true);
    expect(outcome.notImported).toEqual({ files: 0, images: 1 });
    expect(types).toContain("image");
    expect(JSON.stringify(getJson(room.doc))).toContain("Image not imported");
  });

  it("an owner-quota refusal leaves this and the remaining placeholders", async () => {
    const result = parse(
      `# T\n\n![One](data:image/png;base64,${PNG_BASE64})\n\n![Two](data:image/png;base64,${PNG_BASE64})\n\n![Three](data:image/png;base64,${PNG_BASE64})\n`,
    );
    const room = makeRoom(result.document);
    let calls = 0;
    const outcome = await run(result, room, {
      upload: ({ file }) => {
        calls += 1;

        return Promise.resolve(
          calls === 2
            ? {
                status: "error",
                reason: "refused",
                code: "owner-quota",
                message: "x",
              }
            : uploadAll(file),
        );
      },
    });
    const json = JSON.stringify(getJson(room.doc));

    expect(calls).toBe(2);
    expect(outcome.notImported).toEqual({ files: 0, images: 2 });
    expect(
      outcome.lines.filter((line) => line.includes("wasn't uploaded")),
    ).toHaveLength(2);
    expect(json.match(/Image not imported/g)).toHaveLength(2);
    expect(json.match(/"type":"image"/g)).toHaveLength(1);
  });

  it("skips a placeholder someone deleted meanwhile", async () => {
    const result = withImageAndFile();
    const room = makeRoom(result.document);
    const [entry] = result.attachments;

    // The room's copy loses the paragraph before the client syncs.
    const roomFragment = room.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);
    const index = roomFragment
      .toArray()
      .findIndex((node) => node.toString().includes("Image not imported"));

    roomFragment.delete(index, 1);

    const outcome = await run(result, room);

    expect(entry).toBeDefined();
    expect(outcome.lines).toEqual([
      "Pixel was uploaded but couldn't be placed: its place in the text was deleted meanwhile",
    ]);
    expect(outcome.notImported).toEqual({ files: 0, images: 1 });
    expect(JSON.stringify(getJson(room.doc))).not.toContain(IMAGE_JSON);
  });

  it("leaves a placeholder inside a table cell as text", async () => {
    const result = parse(
      `# T\n\n| A |\n| - |\n| ![Cell](data:image/png;base64,${PNG_BASE64}) |\n`,
    );

    expect(result.attachments).toHaveLength(1);

    const room = makeRoom(result.document);
    const outcome = await run(result, room);

    expect(JSON.stringify(getJson(room.doc))).not.toContain(IMAGE_JSON);
    expect(outcome.notImported.images).toBe(1);
  });

  it("a failed replacement leaves the placeholder and says the pictures were uploaded", async () => {
    const result = withImageAndFile();
    const room = makeRoom(result.document);

    room.isAcking = false;

    const outcome = await run(result, room, { timeout: 80 });

    expect(outcome.lines).toEqual([
      "The pictures were uploaded but couldn't be placed: open the document and add them again (the server didn't confirm the change in time; Pixel)",
    ]);
    expect(outcome.notImported).toEqual({ files: 0, images: 1 });
  });

  it("a refused ticket (restored meanwhile) is a failed replacement with its reason", async () => {
    getTicket.mockImplementation(() =>
      Promise.resolve({ status: "generation-changed" }),
    );

    const result = withImageAndFile();
    const room = makeRoom(result.document);
    const outcome = await run(result, room);

    expect(outcome.lines[0]).toContain(
      "the document was restored in the meantime",
    );
    expect(JSON.stringify(getJson(room.doc))).toContain("Image not imported");
  });

  it("opens no connection when nothing was uploaded", async () => {
    const result = withImageAndFile();
    const room = makeRoom(result.document);
    const outcome = await run(result, room, {
      upload: () =>
        Promise.resolve({
          status: "error",
          reason: "unreachable",
          message: "x",
        }),
    });

    expect(room.urls).toEqual([]);
    expect(outcome.notImported).toEqual({ files: 0, images: 1 });
  });

  it("closes the connection on the ack", async () => {
    const result = withImageAndFile();
    const room = makeRoom(result.document);

    await run(result, room);

    expect(room.received.length).toBeGreaterThan(0);
    expect(room.urls).toHaveLength(1);
  });
});

describe("export to import round trip", () => {
  it("an HTML export with a picture and a file imports to the same text and structure with new ids", async () => {
    const content: DocumentContent = {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Report" }],
        },
        {
          type: "paragraph",
          content: [
            { type: "text", text: "Bold", marks: [{ type: "bold" }] },
            { type: "text", text: " and plain" },
          ],
        },
        {
          type: "image",
          attrs: { attachmentId: OLD_IMAGE_ID, alt: "A chart" },
        },
        {
          type: "file",
          attrs: { attachmentId: OLD_FILE_ID, name: "report.pdf", size: 3 },
        },
        { type: "paragraph", content: [{ type: "text", text: "The end" }] },
      ],
    };
    const exported = contentToHtml(content, {
      attachments: new Map([
        [OLD_IMAGE_ID, { name: "chart.png", isAvailable: true }],
        [OLD_FILE_ID, { name: "report.pdf", isAvailable: true }],
      ]),
    });
    const assets = new Map(
      exported.assets.map((asset, index) => [
        asset.path,
        new Uint8Array([index + 1]),
      ]),
    );
    const result = parse(exported.text, { assets, fileName: "export.html" });
    const room = makeRoom(result.document);
    const outcome = await run(result, room, {
      upload: ({ file }) =>
        Promise.resolve(
          accept(file.name === "report.pdf" ? "file" : "image", file.name),
        ),
    });
    const imported = getJson(room.doc);

    expect(outcome.lines).toEqual(["1 file uploaded", "1 image uploaded"]);
    expect(imported.content.map((node) => node.type)).toEqual(
      content.content.map((node) => node.type),
    );
    expect(imported.content[0]).toEqual(content.content[0]);
    expect(imported.content[1]).toEqual(content.content[1]);
    expect(imported.content[4]).toEqual(content.content[4]);
    expect(imported.content[2]).toMatchObject({
      type: "image",
      attrs: { alt: "A chart" },
    });
    expect(imported.content[3]).toMatchObject({
      type: "file",
      attrs: { name: "report.pdf" },
    });

    const json = JSON.stringify(imported);

    expect(json).not.toContain(OLD_IMAGE_ID);
    expect(json).not.toContain(OLD_FILE_ID);
    expect(json).toContain("aaaaaaaa-0000-4000-8000-000000000001");
    expect(json).toContain("aaaaaaaa-0000-4000-8000-000000000002");
  });
});
