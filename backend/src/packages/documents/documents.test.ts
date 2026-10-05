import { documentListResponseValidationSchema } from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentModel } from "~/packages/documents/document.model";
import { DocumentRepository } from "~/packages/documents/document.repository";
import { backfillDocumentExcerpts } from "~/packages/documents/documents";
import { userModel } from "~/packages/users/user.model";

// Response texts are a contract with the frontend: literals, so a silent
// change of DocumentErrorMessage fails here.
const NOT_FOUND_BODY = { message: "Document not found" };
const CONFLICT_MESSAGE = "The document was changed elsewhere";
const UNAUTHORIZED_BODY = { message: "Authentication required" };

// driftless_test is shared by every worktree: each test signs up random
// users, and afterEach deletes only those users by id. Their documents and
// sessions go with them through ON DELETE CASCADE.
const createdUserIds: string[] = [];

type Author = { id: string; token: string };

type DocumentBody = {
  access: string;
  content: unknown;
  createdAt: string;
  id: string;
  title: string;
  updatedAt: string;
  version: number;
};

afterEach(async () => {
  const ids = createdUserIds.splice(0);

  if (ids.length > 0) {
    await database.client.delete(userModel).where(inArray(userModel.id, ids));
  }
});

const signUp = async (): Promise<Author> => {
  const response = await serverApp.app.request("/auth/sign-up", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      fullName: "Ada Lovelace",
      email: `documents-${crypto.randomUUID()}@example.com`,
      password: "lovelace1",
      hasAcceptedTerms: true,
    }),
  });
  const body = (await response.json()) as {
    session: { token: string };
    user: { id: string };
  };
  createdUserIds.push(body.user.id);
  expect(response.status).toBe(200);

  return { id: body.user.id, token: body.session.token };
};

const request = async ({
  body,
  method,
  path,
  token,
}: {
  body?: unknown;
  method: "GET" | "PATCH" | "POST";
  path: string;
  token?: string;
}): Promise<Response> => {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };

  if (token !== undefined) {
    headers["authorization"] = `Bearer ${token}`;
  }

  return await serverApp.app.request(path, {
    method,
    headers,
    ...(body === undefined
      ? {}
      : { body: typeof body === "string" ? body : JSON.stringify(body) }),
  });
};

const paragraph = (text: string, marks?: unknown[]): unknown => {
  return {
    type: "paragraph",
    content: [marks ? { type: "text", text, marks } : { type: "text", text }],
  };
};

const doc = (...content: unknown[]): unknown => {
  return { type: "doc", content };
};

const heading = (text: string): unknown => {
  return {
    type: "heading",
    attrs: { level: 1 },
    content: [{ type: "text", text }],
  };
};

const editorLink = (href: string): unknown => {
  return {
    type: "link",
    attrs: {
      href,
      target: "_blank",
      rel: "noopener noreferrer nofollow",
      class: "fixed inset-0",
      title: "hidden",
    },
  };
};

const createDocument = async (
  author: Author,
  body: unknown = { title: "", content: doc(heading("Plan"), paragraph("x")) },
): Promise<DocumentBody> => {
  const response = await request({
    method: "POST",
    path: "/documents",
    token: author.token,
    body,
  });
  expect(response.status).toBe(201);

  return (await response.json()) as DocumentBody;
};

// The row as stored; `content` is compared with the plain JSON a test sent.
type StoredRow = Omit<typeof documentModel.$inferSelect, "content"> & {
  content: unknown;
};

const storedRow = async (id: string): Promise<StoredRow | undefined> => {
  const [row] = await database.client
    .select()
    .from(documentModel)
    .where(eq(documentModel.id, id));

  return row;
};

describe("POST /documents", () => {
  test("201: creates the document with version 1", async () => {
    const author = await signUp();
    const content = doc(heading("Weekly plan"), paragraph("Monday"));

    const response = await request({
      method: "POST",
      path: "/documents",
      token: author.token,
      body: { title: "ignored", content },
    });
    const body = (await response.json()) as DocumentBody;

    expect(response.status).toBe(201);
    expect(body).toEqual({
      id: expect.any(String),
      title: "Weekly plan",
      content,
      version: 1,
      createdAt: expect.any(String),
      updatedAt: expect.any(String),
      access: "owner",
    });
    expect(Object.keys(body)).not.toContain("ownerId");

    const row = await storedRow(body.id);
    expect(row?.ownerId).toBe(author.id);
    expect(row?.version).toBe(1);
    expect(row?.content).toEqual(content);
    // The text after the title heading, stored for lists.
    expect(row?.excerpt).toBe("Monday");

    // Stored as a JSON object, not a JSON string holding one.
    const [kind] = await database.client.execute<{ kind: string }>(
      sql`select jsonb_typeof(content) as kind from documents where id = ${body.id}`,
    );
    expect(kind?.kind).toBe("object");
  });

  test("title: the request's title without a heading, Untitled without both", async () => {
    const author = await signUp();

    const fromBody = await createDocument(author, {
      title: "  Notes  ",
      content: doc(paragraph("x")),
    });
    const untitled = await createDocument(author, {
      title: " ",
      content: doc({ type: "paragraph" }),
    });

    expect(fromBody.title).toBe("Notes");
    expect(untitled.title).toBe("Untitled");
  });

  // "java&#x09;script:" is the tab written as an HTML entity: HTML decodes it,
  // JSON does not, so in a JSON body the attack arrives as a real tab.
  test.each([
    "javascript:alert(1)",
    " JavaScript:alert(document.cookie)",
    "java\tscript:alert(1)",
    "java\tscript:80/alert(1)",
    "javascript\n:80/alert(1)",
    "data:text/html,<script>alert(1)</script>",
  ])("a link to %j loses its mark in the stored JSON", async (href) => {
    const author = await signUp();

    const body = await createDocument(author, {
      title: "",
      content: doc(paragraph("click", [{ type: "bold" }, editorLink(href)])),
    });
    const expected = doc({
      type: "paragraph",
      content: [{ type: "text", text: "click", marks: [{ type: "bold" }] }],
    });

    expect(body.content).toEqual(expected);
    expect((await storedRow(body.id))?.content).toEqual(expected);
  });

  test("the entity text itself, undecoded, is stored only as an https link", async () => {
    const author = await signUp();

    const body = await createDocument(author, {
      title: "",
      content: doc(
        paragraph("click", [editorLink("java&#x09;script:alert(1)")]),
      ),
    });
    // No scheme before the "&", so getLinkHref reads it as a bare address and
    // prefixes https://, as the editor's own link field does.
    expect((await storedRow(body.id))?.content).toEqual(
      doc(
        paragraph("click", [
          {
            type: "link",
            attrs: { href: "https://java&/#x09;script:alert(1)" },
          },
        ]),
      ),
    );
  });

  test("a link keeps only its normalized href: no class, target, rel or title", async () => {
    const author = await signUp();

    const body = await createDocument(author, {
      title: "",
      content: doc(
        paragraph("site", [editorLink(" HTTPS://Example.com/Docs ")]),
      ),
    });
    const stored = (await storedRow(body.id))?.content;

    expect(stored).toEqual(
      doc(
        paragraph("site", [
          { type: "link", attrs: { href: "https://example.com/Docs" } },
        ]),
      ),
    );
    expect(JSON.stringify(stored)).not.toMatch(/class|target|rel|fixed/);
  });

  // ADR-0009: a new document keeps a highlight's palette key and a
  // paragraph's center alignment; GET reads back what POST answered.
  test("201: a highlight and a centered paragraph are stored and read back", async () => {
    const author = await signUp();
    const content = doc(heading("Plan"), {
      type: "paragraph",
      attrs: { textAlign: "center" },
      content: [
        {
          type: "text",
          text: "marked",
          marks: [{ type: "highlight", attrs: { color: "green" } }],
        },
      ],
    });

    const created = await createDocument(author, { title: "", content });

    expect(created.content).toEqual(content);

    const read = await request({
      method: "GET",
      path: `/documents/${created.id}`,
      token: author.token,
    });

    expect(read.status).toBe(200);
    expect(((await read.json()) as DocumentBody).content).toEqual(content);
  });

  test.each([
    [
      "an unknown node type",
      { title: "", content: doc({ type: "image", attrs: { src: "x.png" } }) },
    ],
    [
      "an unknown mark",
      { title: "", content: doc(paragraph("x", [{ type: "subscript" }])) },
    ],
    [
      "content over 1 MB",
      { title: "", content: doc(paragraph("a".repeat(1_048_576))) },
    ],
    ["no content", { title: "x" }],
    ["a body that is not JSON", "{"],
  ])("422: %s, nothing is stored", async (_name, body) => {
    const author = await signUp();

    const response = await request({
      method: "POST",
      path: "/documents",
      token: author.token,
      body,
    });

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      message: "Invalid document payload",
    });

    const rows = await database.client
      .select({ id: documentModel.id })
      .from(documentModel)
      .where(eq(documentModel.ownerId, author.id));
    expect(rows).toEqual([]);
  });

  test("413: a body over the limit is refused before it is parsed", async () => {
    const author = await signUp();

    const response = await request({
      method: "POST",
      path: "/documents",
      token: author.token,
      body: { title: "", content: doc(paragraph("a".repeat(3_000_000))) },
    });

    expect(response.status).toBe(413);
  });
});

describe("GET /documents", () => {
  type ListBody = {
    items: Record<string, unknown>[];
    page: number;
    pageSize: number;
    total: number;
  };

  const list = async (author: Author, query = ""): Promise<Response> => {
    return await request({
      method: "GET",
      path: `/documents${query}`,
      token: author.token,
    });
  };

  const listBody = async (author: Author, query = ""): Promise<ListBody> => {
    const response = await list(author, query);
    expect(response.status).toBe(200);

    return (await response.json()) as ListBody;
  };

  const ids = (body: ListBody): unknown[] => {
    return body.items.map((item) => item["id"]);
  };

  // Rows written one after another may share a timestamp; the order under
  // test is set explicitly instead.
  const setUpdatedAt = async (id: string, updatedAt: Date): Promise<void> => {
    await database.client
      .update(documentModel)
      .set({ updatedAt })
      .where(eq(documentModel.id, id));
  };

  const createDocuments = async (
    author: Author,
    count: number,
  ): Promise<DocumentBody[]> => {
    const documents: DocumentBody[] = [];

    for (let index = 0; index < count; index += 1) {
      documents.push(await createDocument(author));
    }

    return documents;
  };

  test("200: only the caller's documents, newest update first, without content", async () => {
    const author = await signUp();
    const stranger = await signUp();
    const oldest = await createDocument(author, {
      title: "",
      content: doc(heading("Oldest"), paragraph("First  line"), paragraph("x")),
    });
    const newest = await createDocument(author);
    const middle = await createDocument(author);
    await createDocument(stranger);
    const now = Date.now();
    await setUpdatedAt(oldest.id, new Date(now - 3 * 60_000));
    await setUpdatedAt(middle.id, new Date(now - 2 * 60_000));
    await setUpdatedAt(newest.id, new Date(now - 60_000));

    const body = await listBody(author);

    expect(body).toMatchObject({ total: 3, page: 1, pageSize: 8 });
    expect(ids(body)).toEqual([newest.id, middle.id, oldest.id]);
    expect(body.items[2]).toEqual({
      id: oldest.id,
      title: "Oldest",
      excerpt: "First line x",
      version: 1,
      createdAt: oldest.createdAt,
      updatedAt: new Date(now - 3 * 60_000).toISOString(),
    });
    expect(documentListResponseValidationSchema.safeParse(body).success).toBe(
      true,
    );
  });

  test("200: documents updated at the same moment are ordered by id", async () => {
    const author = await signUp();
    // Eight ids that differ only in the last digit, so their order is known;
    // the random rest keeps parallel runs on driftless_test apart. They are
    // inserted in ascending order, the reverse of the expected one: without
    // the id tie-break the rows come back as inserted and the test fails.
    const base = crypto.randomUUID().slice(0, -1);
    const ascending = Array.from(
      { length: 8 },
      (_, index) => `${base}${String(index)}`,
    );
    const moment = new Date();

    for (const id of ascending) {
      await database.client.insert(documentModel).values({
        id,
        ownerId: author.id,
        title: "Same moment",
        content: { type: "doc", content: [] },
        updatedAt: moment,
        createdAt: moment,
      });
    }

    const body = await listBody(author);

    expect(ids(body)).toEqual([...ascending].reverse());
  });

  test("200: pages split the list and each carries the total", async () => {
    const author = await signUp();
    const documents = await createDocuments(author, 5);
    const now = Date.now();

    // documents[0] is the newest.
    for (const [index, document] of documents.entries()) {
      await setUpdatedAt(document.id, new Date(now - index * 60_000));
    }

    const expected = documents.map((document) => document.id);
    const pages = await Promise.all(
      [1, 2, 3, 4].map((page) =>
        listBody(author, `?page=${String(page)}&pageSize=2`),
      ),
    );

    expect(pages.map(ids)).toEqual([
      expected.slice(0, 2),
      expected.slice(2, 4),
      expected.slice(4),
      [],
    ]);

    for (const [index, body] of pages.entries()) {
      expect(body).toMatchObject({ total: 5, page: index + 1, pageSize: 2 });
    }
  });

  test("200: page 1 and 8 per page by default; 50 per page is allowed", async () => {
    const author = await signUp();
    await createDocuments(author, 9);

    const byDefault = await listBody(author);
    const largest = await listBody(author, "?pageSize=50");

    expect(byDefault).toMatchObject({ total: 9, page: 1, pageSize: 8 });
    expect(byDefault.items).toHaveLength(8);
    expect(largest).toMatchObject({ total: 9, page: 1, pageSize: 50 });
    expect(largest.items).toHaveLength(9);
  });

  test("200: no documents is an empty page", async () => {
    const author = await signUp();

    expect(await listBody(author)).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 8,
    });
  });

  test.each([
    "?page=0",
    "?page=-1",
    "?page=abc",
    "?page=1.5",
    "?page=",
    "?page=1e1",
    "?page=99999999999999999999",
    "?pageSize=0",
    "?pageSize=51",
    "?pageSize=",
    "?pageSize=8x",
    // A repeated key has no single meaning, in either order of its values.
    "?page=1&page=2",
    "?page=2&page=1",
    "?pageSize=8&pageSize=9",
    "?pageSize=9&pageSize=8",
  ])("422: %s", async (query) => {
    const author = await signUp();

    const response = await list(author, query);

    expect(response.status).toBe(422);
    expect(await response.json()).toEqual({
      message: "Invalid page or page size",
    });
  });

  test("200: other query keys are ignored, repeated or not", async () => {
    const author = await signUp();

    expect(await listBody(author, "?view=table&view=cards&page=1")).toEqual({
      items: [],
      total: 0,
      page: 1,
      pageSize: 8,
    });
  });

  test("200: the excerpt comes from its column, not from the content", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    await database.client
      .update(documentModel)
      .set({ excerpt: "Stored excerpt" })
      .where(eq(documentModel.id, created.id));

    const body = await listBody(author);

    expect(body.items[0]?.["excerpt"]).toBe("Stored excerpt");
  });

  test("the list query reads the list columns only, never content", async () => {
    const author = await signUp();
    await createDocument(author);

    const rows = await new DocumentRepository(database.client).findOwnedPage({
      limit: 8,
      offset: 0,
      ownerId: author.id,
    });

    expect(rows).toHaveLength(1);
    expect(Object.keys(rows[0] ?? {}).sort()).toEqual(
      ["createdAt", "excerpt", "id", "title", "updatedAt", "version"].sort(),
    );
  });
});

describe("backfillDocumentExcerpts", () => {
  test("fills empty excerpts in batches, leaves updated_at, and a second run changes nothing", async () => {
    const author = await signUp();
    const first = await createDocument(author, {
      title: "",
      content: doc(heading("One"), paragraph("First text")),
    });
    const second = await createDocument(author, {
      title: "",
      content: doc(heading("Two"), paragraph("Second text")),
    });
    const titleOnly = await createDocument(author, {
      title: "",
      content: doc(heading("Three")),
    });
    // As rows saved before migration 0004 look.
    await database.client
      .update(documentModel)
      .set({ excerpt: "" })
      .where(eq(documentModel.ownerId, author.id));
    const before = await storedRow(first.id);

    const run = await backfillDocumentExcerpts({
      batchSize: 1,
      executor: database.client,
      ownerId: author.id,
    });
    const rerun = await backfillDocumentExcerpts({
      batchSize: 1,
      executor: database.client,
      ownerId: author.id,
    });

    expect(run).toEqual({ updated: 2 });
    expect(rerun).toEqual({ updated: 0 });
    expect((await storedRow(first.id))?.excerpt).toBe("First text");
    expect((await storedRow(second.id))?.excerpt).toBe("Second text");
    expect((await storedRow(titleOnly.id))?.excerpt).toBe("");
    expect((await storedRow(first.id))?.updatedAt).toEqual(before?.updatedAt);
  });
});

describe("GET /documents/:id", () => {
  test("200: the author reads the document", async () => {
    const author = await signUp();
    const created = await createDocument(author);

    const response = await request({
      method: "GET",
      path: `/documents/${created.id}`,
      token: author.token,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(created);
  });

  test("404: someone else's, a missing and a malformed id get the same answer", async () => {
    const author = await signUp();
    const stranger = await signUp();
    const created = await createDocument(author);

    const responses = await Promise.all(
      [created.id, crypto.randomUUID(), "not-a-uuid"].map((id) =>
        request({
          method: "GET",
          path: `/documents/${id}`,
          token: stranger.token,
        }),
      ),
    );

    for (const response of responses) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(NOT_FOUND_BODY);
    }
  });
});

describe("PATCH /documents/:id", () => {
  test("200: saves the content and raises the version", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    const content = doc(heading("Renamed"), paragraph("Tuesday"));

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: { title: "", content, version: 1 },
    });
    const body = (await response.json()) as DocumentBody;

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      id: created.id,
      title: "Renamed",
      content,
      version: 2,
      createdAt: created.createdAt,
      access: "owner",
    });
    expect(Date.parse(body.updatedAt)).toBeGreaterThanOrEqual(
      Date.parse(created.updatedAt),
    );

    const row = await storedRow(created.id);
    expect(row?.version).toBe(2);
    expect(row?.content).toEqual(content);
    // The excerpt is rewritten with the content: "x" was the created one.
    expect(row?.excerpt).toBe("Tuesday");
    // The UPDATE sets updated_at itself; created_at stays.
    expect(row?.updatedAt.getTime()).toBeGreaterThan(
      row?.createdAt.getTime() ?? Infinity,
    );
  });

  test("200: a javascript: link sent in an update loses its mark in the row", async () => {
    const author = await signUp();
    const created = await createDocument(author);

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: {
        title: "",
        content: doc(paragraph("click", [editorLink("javascript:alert(1)")])),
        version: 1,
      },
    });
    const expected = doc(paragraph("click"));

    expect(response.status).toBe(200);
    expect(((await response.json()) as DocumentBody).content).toEqual(expected);
    expect((await storedRow(created.id))?.content).toEqual(expected);
  });

  // ADR-0009: a palette key and an alignment go through as sent; the
  // default alignment (null, as the editor writes it) is not stored.
  test("200: a highlight and alignments are stored and read back", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    const aligned = (attrs?: { textAlign: null | string }): unknown => ({
      type: "paragraph",
      ...(attrs === undefined ? {} : { attrs }),
      content: [
        { type: "text", text: "plain " },
        {
          type: "text",
          text: "marked",
          marks: [{ type: "highlight", attrs: { color: "purple" } }],
        },
      ],
    });
    const centeredHeading = {
      type: "heading",
      attrs: { level: 1, textAlign: "center" },
      content: [{ type: "text", text: "Plan" }],
    };

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: {
        title: "",
        content: doc(
          centeredHeading,
          aligned({ textAlign: "right" }),
          aligned({ textAlign: null }),
        ),
        version: 1,
      },
    });
    const expected = doc(
      centeredHeading,
      aligned({ textAlign: "right" }),
      aligned(),
    );

    expect(response.status).toBe(200);
    expect(((await response.json()) as DocumentBody).content).toEqual(expected);

    const read = await request({
      method: "GET",
      path: `/documents/${created.id}`,
      token: author.token,
    });

    expect(((await read.json()) as DocumentBody).content).toEqual(expected);
  });

  test.each([
    ["a hex highlight colour", { type: "highlight", attrs: { color: "#ff0" } }],
    [
      "a CSS highlight colour",
      { type: "highlight", attrs: { color: "red; x: y" } },
    ],
  ])("422: %s", async (_name, mark) => {
    const author = await signUp();
    const created = await createDocument(author);

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: { title: "", content: doc(paragraph("x", [mark])), version: 1 },
    });

    expect(response.status).toBe(422);
    expect((await storedRow(created.id))?.version).toBe(1);
  });

  test("200: a divider and callouts of both variants are stored, a missing variant as info", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    const callout = (variant: string | undefined, text: string): unknown => {
      return {
        type: "callout",
        ...(variant === undefined ? {} : { attrs: { variant } }),
        content: [paragraph(text)],
      };
    };

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: {
        title: "",
        content: doc(
          heading("Plan"),
          { type: "horizontalRule" },
          callout("warning", "Careful"),
          callout(undefined, "Note"),
        ),
        version: 1,
      },
    });
    const expected = doc(
      heading("Plan"),
      { type: "horizontalRule" },
      callout("warning", "Careful"),
      callout("info", "Note"),
    );

    expect(response.status).toBe(200);
    expect(((await response.json()) as DocumentBody).content).toEqual(expected);

    const row = await storedRow(created.id);
    expect(row?.content).toEqual(expected);
    expect(row?.excerpt).toBe("Careful Note");
  });

  test("200: code in a line and code blocks are stored, the text verbatim and a null language as plaintext", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    const source = "\n  if (x) {\n\treturn 1;\n  }\n\n";
    const codeBlock = (language: null | string, text?: string): unknown => {
      return {
        type: "codeBlock",
        attrs: { language },
        ...(text === undefined ? {} : { content: [{ type: "text", text }] }),
      };
    };

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: {
        title: "",
        content: doc(
          heading("Setup"),
          paragraph("pnpm install", [{ type: "code" }]),
          codeBlock("typescript", source),
          codeBlock(null, "plain"),
          codeBlock("bash"),
        ),
        version: 1,
      },
    });
    const expected = doc(
      heading("Setup"),
      paragraph("pnpm install", [{ type: "code" }]),
      codeBlock("typescript", source),
      codeBlock("plaintext", "plain"),
      codeBlock("bash"),
    );

    expect(response.status).toBe(200);
    expect(((await response.json()) as DocumentBody).content).toEqual(expected);

    const row = await storedRow(created.id);
    expect(row?.content).toEqual(expected);
    // A code block is left out of the excerpt; code in a line is text.
    expect(row?.excerpt).toBe("pnpm install");
  });

  // Tables (ADR-0009, decisions 3, 7 and 8): a header row, a merged cell,
  // column widths and a formatted paragraph in a cell are stored, a cell
  // without attrs gets the defaults written out, and the excerpt in the
  // documents list holds the cells' text row by row.
  test("200: a table is stored with its cell attributes, and its text is in the list's excerpt", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    const cell = (
      type: "tableCell" | "tableHeader",
      text: string,
      attrs?: unknown,
    ): unknown => {
      return {
        type,
        ...(attrs === undefined ? {} : { attrs }),
        content: [paragraph(text)],
      };
    };
    const row = (...cells: unknown[]): unknown => {
      return { type: "tableRow", content: cells };
    };
    const formatted = {
      type: "tableCell",
      attrs: { colspan: 1, rowspan: 1, colwidth: [180] },
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: "center" },
          content: [
            {
              type: "text",
              text: "Ada",
              marks: [{ type: "highlight", attrs: { color: "yellow" } }],
            },
          ],
        },
      ],
    };
    const table = (lastCell: unknown): unknown => {
      return {
        type: "table",
        content: [
          row(
            cell("tableHeader", "Team", {
              colspan: 2,
              rowspan: 1,
              colwidth: [180, 0],
            }),
          ),
          row(formatted, lastCell),
        ],
      };
    };

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: {
        title: "",
        content: doc(heading("Roster"), table(cell("tableCell", "Lead"))),
        version: 1,
      },
    });
    const expected = doc(
      heading("Roster"),
      table(
        cell("tableCell", "Lead", { colspan: 1, rowspan: 1, colwidth: null }),
      ),
    );

    expect(response.status).toBe(200);
    expect(((await response.json()) as DocumentBody).content).toEqual(expected);

    const read = await request({
      method: "GET",
      path: `/documents/${created.id}`,
      token: author.token,
    });

    expect(((await read.json()) as DocumentBody).content).toEqual(expected);

    const list = await request({
      method: "GET",
      path: "/documents",
      token: author.token,
    });
    const { items } = (await list.json()) as {
      items: { excerpt: string; id: string }[];
    };

    expect(items.find(({ id }) => id === created.id)?.excerpt).toBe(
      "Team Ada Lead",
    );
  });

  test("201: POST stores a table too", async () => {
    const author = await signUp();
    const table = {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableHeader",
              attrs: { colspan: 1, rowspan: 1, colwidth: [120] },
              content: [paragraph("Name")],
            },
          ],
        },
      ],
    };

    const created = await createDocument(author, {
      title: "",
      content: doc(table),
    });

    expect(created.content).toEqual(doc(table));
    expect((await storedRow(created.id))?.excerpt).toBe("Name");
  });

  test.each([
    ["colwidth [0]", { colspan: 1, rowspan: 1, colwidth: [0] }],
    ["colwidth [3000]", { colspan: 1, rowspan: 1, colwidth: [3000] }],
    ["colwidth [1.5]", { colspan: 1, rowspan: 1, colwidth: [1.5] }],
    ["colwidth not one per column", { colspan: 2, rowspan: 1, colwidth: [9] }],
    ["colspan 51", { colspan: 51, rowspan: 1, colwidth: null }],
    ["rowspan 0", { colspan: 1, rowspan: 0, colwidth: null }],
  ])("422: a table cell with %s", async (_name, attrs) => {
    const author = await signUp();
    const created = await createDocument(author);

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: {
        title: "",
        content: doc({
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableCell", attrs, content: [paragraph("x")] },
              ],
            },
          ],
        }),
        version: 1,
      },
    });

    expect(response.status).toBe(422);
    expect((await storedRow(created.id))?.version).toBe(1);
  });

  // prosemirror-tables keeps a row whose columns are all covered by a
  // rowspan from above as a row without cells.
  test("200: a table row without cells under a rowspan is stored", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    const table = {
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 2, colwidth: null },
              content: [paragraph("Tall")],
            },
          ],
        },
        { type: "tableRow" },
      ],
    };

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: { title: "", content: doc(table), version: 1 },
    });

    expect(response.status).toBe(200);
    expect((await storedRow(created.id))?.content).toEqual(doc(table));
  });

  test("422: a list in a table cell", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    const list = {
      type: "bulletList",
      content: [{ type: "listItem", content: [paragraph("x")] }],
    };

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: {
        title: "",
        content: doc({
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [{ type: "tableCell", content: [list] }],
            },
          ],
        }),
        version: 1,
      },
    });

    expect(response.status).toBe(422);
  });

  test("409: a stale version gets the stored version and writes nothing", async () => {
    const author = await signUp();
    const created = await createDocument(author);
    await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: { title: "", content: doc(paragraph("second")), version: 1 },
    });
    const before = await storedRow(created.id);

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body: { title: "", content: doc(paragraph("stale")), version: 1 },
    });

    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      message: CONFLICT_MESSAGE,
      version: 2,
    });
    expect(await storedRow(created.id)).toEqual(before);
  });

  test("two PATCHes from one version: exactly one 200 and one 409", async () => {
    const author = await signUp();
    const created = await createDocument(author);

    const responses = await Promise.all(
      ["tab A", "tab B"].map((text) =>
        request({
          method: "PATCH",
          path: `/documents/${created.id}`,
          token: author.token,
          body: { title: "", content: doc(paragraph(text)), version: 1 },
        }),
      ),
    );
    const statuses = responses.map((response) => response.status).sort();

    expect(statuses).toEqual([200, 409]);
    expect((await storedRow(created.id))?.version).toBe(2);
  });

  test("404: someone else's document is neither changed nor revealed", async () => {
    const author = await signUp();
    const stranger = await signUp();
    const created = await createDocument(author);
    const before = await storedRow(created.id);

    const responses = await Promise.all(
      // The right version and a wrong one: neither may tell a conflict apart.
      [1, 7].map((version) =>
        request({
          method: "PATCH",
          path: `/documents/${created.id}`,
          token: stranger.token,
          body: { title: "", content: doc(paragraph("mine")), version },
        }),
      ),
    );
    const missing = await request({
      method: "PATCH",
      path: `/documents/${crypto.randomUUID()}`,
      token: stranger.token,
      body: { title: "", content: doc(paragraph("mine")), version: 1 },
    });

    for (const response of [...responses, missing]) {
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual(NOT_FOUND_BODY);
    }
    expect(await storedRow(created.id)).toEqual(before);
  });

  test.each([
    [
      "an unknown node type",
      { title: "", content: doc({ type: "image" }), version: 1 },
    ],
    ["no version", { title: "", content: doc(paragraph("x")) }],
    // Past PostgreSQL's integer: must be a 422, not a query error and a 500.
    [
      "a version above int32",
      { title: "", content: doc(paragraph("x")), version: 3_000_000_000 },
    ],
    [
      "content over 1 MB",
      { title: "", content: doc(paragraph("ж".repeat(600_000))), version: 1 },
    ],
    [
      "a callout variant outside the allowed ones",
      {
        title: "",
        content: doc({
          type: "callout",
          attrs: { variant: "danger" },
          content: [paragraph("x")],
        }),
        version: 1,
      },
    ],
    [
      "a code block language outside the allowed ones",
      {
        title: "",
        content: doc({
          type: "codeBlock",
          attrs: { language: "cobol" },
          content: [{ type: "text", text: "DISPLAY 'X'." }],
        }),
        version: 1,
      },
    ],
  ])("422: %s", async (_name, body) => {
    const author = await signUp();
    const created = await createDocument(author);

    const response = await request({
      method: "PATCH",
      path: `/documents/${created.id}`,
      token: author.token,
      body,
    });

    expect(response.status).toBe(422);
    expect((await storedRow(created.id))?.version).toBe(1);
  });
});

describe("without a session", () => {
  test("401 on create, list, read and update", async () => {
    const id = crypto.randomUUID();
    const responses = await Promise.all([
      request({ method: "GET", path: "/documents" }),
      request({ method: "GET", path: "/documents?page=0" }),
      request({
        method: "POST",
        path: "/documents",
        body: { title: "", content: doc(paragraph("x")) },
      }),
      request({ method: "GET", path: `/documents/${id}` }),
      request({
        method: "PATCH",
        path: `/documents/${id}`,
        body: { title: "", content: doc(paragraph("x")), version: 1 },
      }),
      request({
        method: "GET",
        path: `/documents/${id}`,
        token: "not-a-session",
      }),
    ]);

    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(response.headers.get("www-authenticate")).toBe("Bearer");
      expect(await response.json()).toEqual(UNAUTHORIZED_BODY);
    }
  });
});
