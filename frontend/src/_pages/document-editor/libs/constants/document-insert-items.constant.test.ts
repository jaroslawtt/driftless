import { describe, expect, it, vi } from "vitest";

// Страница редактора — серверный компонент и импортирует barrel констант. На
// сервере @tiptap/react ("use client") отдаёт вместо значений client
// references, поэтому код, который при загрузке модуля зовёт Node.create или
// другое значение оттуда, роняет страницу. Здесь у @tiptap/react нет ни
// одного значения: обращение к любому из них при импорте — ошибка.
vi.mock("@tiptap/react", () => ({}));

describe("DOCUMENT_INSERT_ITEMS на сервере", () => {
  it("barrel констант загружается без значений из @tiptap/react", async () => {
    const { DOCUMENT_INSERT_ITEMS } = await import("./constants");

    expect(DOCUMENT_INSERT_ITEMS.map((item) => item.id)).toEqual([
      "paragraph",
      "heading-1",
      "heading-2",
      "heading-3",
      "bullet-list",
      "ordered-list",
      "task-list",
      "blockquote",
      "code-block",
      "table",
      "image",
      "file",
      "horizontal-rule",
      "info-callout",
      "warning-callout",
    ]);
  });
});
