import { type DocumentSummaryDto } from "@shared/index";
import { describe, expect, it } from "vitest";
import { getDocumentListItems } from "./get-document-list-items.helper";

const NOW = new Date("2026-10-26T12:00:00.000Z");

const DOCUMENT = {
  id: "0b6f9f3e-3c55-4c55-9c0a-2f1f3b9a1c01",
  title: "Roadmap",
  excerpt: "Q4 goals",
  version: 3,
  createdAt: "2026-10-20T12:00:00.000Z",
  updatedAt: "2026-10-26T11:58:00.000Z",
  archivedAt: null,
  trashedAt: null,
  owner: { email: "me@example.com", fullName: "Me Myself" },
  access: "owner",
} as const satisfies DocumentSummaryDto;

describe("getDocumentListItems", () => {
  it("своя строка — sharing: null", () => {
    const [item] = getDocumentListItems([DOCUMENT], NOW);

    expect(item).toMatchObject({
      id: DOCUMENT.id,
      title: "Roadmap",
      href: `/documents/${DOCUMENT.id}`,
      editedLabel: "2 minutes ago",
      sharing: null,
      trash: null,
    });
  });

  it("чужая строка — email и имя владельца, роль пользователя", () => {
    const items = getDocumentListItems(
      [
        {
          ...DOCUMENT,
          owner: { email: "ada@example.com", fullName: "Ada Lovelace" },
          access: "editor",
        },
        {
          ...DOCUMENT,
          id: "0b6f9f3e-3c55-4c55-9c0a-2f1f3b9a1c02",
          owner: { email: "bob@example.com", fullName: "Bob Stone" },
          access: "viewer",
        },
      ],
      NOW,
    );

    expect(items.map(({ sharing }) => sharing)).toEqual([
      {
        ownerEmail: "ada@example.com",
        ownerFullName: "Ada Lovelace",
        role: "editor",
      },
      {
        ownerEmail: "bob@example.com",
        ownerFullName: "Bob Stone",
        role: "viewer",
      },
    ]);
  });
});
