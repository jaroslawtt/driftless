import { afterEach, describe, expect, test } from "bun:test";
import { eq, inArray, sql } from "drizzle-orm";
import { database } from "~/libs/packages/database/database";
import { serverApp } from "~/libs/packages/server-application/server-application";
import { documentModel } from "~/packages/documents/document.model";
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
    });
    expect(Object.keys(body)).not.toContain("ownerId");

    const row = await storedRow(body.id);
    expect(row?.ownerId).toBe(author.id);
    expect(row?.version).toBe(1);
    expect(row?.content).toEqual(content);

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

  test.each([
    [
      "an unknown node type",
      { title: "", content: doc({ type: "codeBlock" }) },
    ],
    [
      "an unknown mark",
      { title: "", content: doc(paragraph("x", [{ type: "code" }])) },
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
    });
    expect(Date.parse(body.updatedAt)).toBeGreaterThanOrEqual(
      Date.parse(created.updatedAt),
    );

    const row = await storedRow(created.id);
    expect(row?.version).toBe(2);
    expect(row?.content).toEqual(content);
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
  test("401 on create, read and update", async () => {
    const id = crypto.randomUUID();
    const responses = await Promise.all([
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
