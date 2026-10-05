import { describe, expect, it } from "vitest";
import { DocumentNodeType, DocumentValidationRule } from "./libs/enums/enums";
import {
  getDocumentExcerpt,
  getDocumentTitle,
  sanitizeDocumentContent,
} from "./libs/helpers/helpers";
import { type DocumentContent } from "./libs/types/types";
import { documentContentValidationSchema } from "./libs/validation-schemas/validation-schemas";

// Таблицы (ADR-0009, решения 1, 3, 7 и 8): схема, пересборка перед
// записью, название и excerpt документа.

const text = (value: string): Record<string, unknown> => {
  return { type: "text", text: value };
};

const paragraph = (...content: unknown[]): Record<string, unknown> => {
  return content.length > 0
    ? { type: "paragraph", content }
    : { type: "paragraph" };
};

const heading = (value: string): Record<string, unknown> => {
  return { type: "heading", attrs: { level: 1 }, content: [text(value)] };
};

const doc = (...content: unknown[]): Record<string, unknown> => {
  return { type: "doc", content };
};

type CellOptions = {
  attrs?: Record<string, unknown>;
  content?: unknown[];
  isHeader?: boolean;
};

const cell = (
  value: string,
  { attrs, content, isHeader = false }: CellOptions = {},
): Record<string, unknown> => {
  return {
    type: isHeader ? "tableHeader" : "tableCell",
    ...(attrs === undefined ? {} : { attrs }),
    content: content ?? [paragraph(text(value))],
  };
};

const row = (...cells: unknown[]): Record<string, unknown> => {
  return { type: "tableRow", content: cells };
};

const table = (...rows: unknown[]): Record<string, unknown> => {
  return { type: "table", content: rows };
};

// Таблица, как её пишет редактор: строка заголовков, attrs у каждой ячейки.
const EDITOR_ATTRS = { colspan: 1, rowspan: 1, colwidth: null };

const editorTable = table(
  row(
    cell("Name", { attrs: EDITOR_ATTRS, isHeader: true }),
    cell("Role", { attrs: EDITOR_ATTRS, isHeader: true }),
  ),
  row(
    cell("Ada", { attrs: { colspan: 1, rowspan: 1, colwidth: [120] } }),
    cell("Engineer", { attrs: EDITOR_ATTRS }),
  ),
);

const withCellAttrs = (attrs: Record<string, unknown>): unknown => {
  return doc(table(row(cell("A", { attrs }))));
};

const isAccepted = (content: unknown): boolean => {
  return documentContentValidationSchema.safeParse(content).success;
};

const sanitize = (content: unknown): DocumentContent => {
  return sanitizeDocumentContent(
    documentContentValidationSchema.parse(content),
  );
};

describe("таблицы: схема содержимого", () => {
  it("DocumentNodeType знает четыре узла таблицы", () => {
    expect(DocumentNodeType.TABLE).toBe("table");
    expect(DocumentNodeType.TABLE_ROW).toBe("tableRow");
    expect(DocumentNodeType.TABLE_HEADER).toBe("tableHeader");
    expect(DocumentNodeType.TABLE_CELL).toBe("tableCell");
  });

  it("пределы attrs ячейки — в DocumentValidationRule", () => {
    expect(DocumentValidationRule.TABLE_CELL_SPAN_MAX).toBe(50);
    expect(DocumentValidationRule.TABLE_COLUMN_WIDTH_MAX).toBe(2000);
  });

  it("принимает таблицу со строкой заголовков, colwidth null и [120]", () => {
    expect(isAccepted(doc(editorTable))).toBe(true);
  });

  it("принимает ячейку без attrs и без отдельных ключей", () => {
    expect(isAccepted(doc(table(row(cell("A")))))).toBe(true);
    expect(isAccepted(withCellAttrs({}))).toBe(true);
    expect(isAccepted(withCellAttrs({ colspan: 2 }))).toBe(true);
  });

  it("принимает объединённую ячейку: colspan, rowspan, colwidth по столбцу", () => {
    expect(
      isAccepted(
        withCellAttrs({ colspan: 2, rowspan: 3, colwidth: [100, 2000] }),
      ),
    ).toBe(true);
    expect(isAccepted(withCellAttrs({ colspan: 50, rowspan: 50 }))).toBe(true);
  });

  // prosemirror-tables пишет 0 в столбец объединённой ячейки, у которого
  // ширины ещё нет, когда меняют ширину соседнего столбца.
  it("принимает 0 как «нет ширины» у столбца объединённой ячейки", () => {
    expect(
      isAccepted(withCellAttrs({ colspan: 2, rowspan: 1, colwidth: [200, 0] })),
    ).toBe(true);
  });

  it.each([
    ["colwidth [0]", { colspan: 1, colwidth: [0] }],
    ["colwidth [0, 0]", { colspan: 2, colwidth: [0, 0] }],
    ["colwidth [3000]", { colspan: 1, colwidth: [3000] }],
    ["colwidth [1.5]", { colspan: 1, colwidth: [1.5] }],
    ["colwidth [-5]", { colspan: 1, colwidth: [-5] }],
    ["colwidth ['120']", { colspan: 1, colwidth: ["120"] }],
    ["colwidth длиннее colspan", { colspan: 1, colwidth: [100, 100] }],
    ["colwidth короче colspan", { colspan: 2, colwidth: [100] }],
    ["colwidth без colspan, но длиной 2", { colwidth: [100, 100] }],
    ["colwidth []", { colspan: 1, colwidth: [] }],
    ["colspan 0", { colspan: 0 }],
    ["colspan 51", { colspan: 51 }],
    ["rowspan 0", { rowspan: 0 }],
    ["rowspan 51", { rowspan: 51 }],
    ["colspan 1.5", { colspan: 1.5 }],
    ["лишний attribute align", { align: "center" }],
    ["лишний attribute style", { style: "width: 10px" }],
  ])("отклоняет ячейку: %s", (_name, attrs) => {
    expect(isAccepted(withCellAttrs(attrs))).toBe(false);
  });

  it.each([
    ["заголовок", heading("Title")],
    [
      "список",
      {
        type: "bulletList",
        content: [{ type: "listItem", content: [paragraph(text("A"))] }],
      },
    ],
    ["таблицу", table(row(cell("Inner")))],
    ["блок кода", { type: "codeBlock", content: [text("x")] }],
    ["разделитель", { type: "horizontalRule" }],
  ])("отклоняет %s в ячейке", (_name, block) => {
    expect(isAccepted(doc(table(row(cell("", { content: [block] })))))).toBe(
      false,
    );
  });

  it("отклоняет пустую ячейку и пустую таблицу", () => {
    expect(isAccepted(doc(table(row(cell("", { content: [] })))))).toBe(false);
    expect(isAccepted(doc(table()))).toBe(false);
  });

  // prosemirror-tables оставляет строку без ячеек, если все её столбцы
  // закрыты rowspan сверху (например, после удаления столбца её
  // единственной ячейки). Её отказ давал бы 422 на каждом сохранении.
  it("принимает строку без ячеек под rowspan: без content и с пустым content", () => {
    const covering = table(
      row(cell("A", { attrs: { colspan: 1, rowspan: 2, colwidth: null } })),
      { type: "tableRow" },
    );

    expect(isAccepted(doc(covering))).toBe(true);
    expect(isAccepted(doc(table(row(cell("A")), row())))).toBe(true);
  });

  it("sanitize хранит строку без ячеек без content, excerpt её пропускает", () => {
    const stored = sanitize(
      doc(
        table(
          row(cell("A", { attrs: { colspan: 1, rowspan: 2, colwidth: null } })),
          row(),
        ),
      ),
    );

    expect(stored.content[0]).toEqual({
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 2, colwidth: null },
              content: [paragraph(text("A"))],
            },
          ],
        },
        { type: "tableRow" },
      ],
    });
    expect(getDocumentExcerpt(stored)).toBe("A");
  });

  it("отклоняет строку вне таблицы, ячейку вне строки и чужой узел в таблице", () => {
    expect(isAccepted(doc(row(cell("A"))))).toBe(false);
    expect(isAccepted(doc(table(cell("A"))))).toBe(false);
    expect(isAccepted(doc(table(paragraph(text("A")))))).toBe(false);
    expect(isAccepted(doc(table(row(paragraph(text("A"))))))).toBe(false);
  });

  it("отклоняет attrs у таблицы и у строки", () => {
    expect(
      isAccepted(
        doc({
          type: "table",
          attrs: { style: "width: 10px" },
          content: [row(cell("A"))],
        }),
      ),
    ).toBe(false);
    expect(
      isAccepted(
        doc(table({ type: "tableRow", attrs: {}, content: [cell("A")] })),
      ),
    ).toBe(false);
  });

  it("абзац в ячейке — обычный абзац: выравнивание и метки", () => {
    const content = [
      {
        type: "paragraph",
        attrs: { textAlign: "center" },
        content: [
          {
            type: "text",
            text: "Marked",
            marks: [{ type: "highlight", attrs: { color: "yellow" } }],
          },
          { type: "text", text: " code", marks: [{ type: "code" }] },
        ],
      },
      paragraph(),
    ];

    expect(isAccepted(doc(table(row(cell("", { content })))))).toBe(true);
  });

  it("таблица внутри цитаты и пункта списка проходит (общий union блоков)", () => {
    expect(
      isAccepted(doc({ type: "blockquote", content: [editorTable] })),
    ).toBe(true);
    expect(
      isAccepted(
        doc({
          type: "bulletList",
          content: [
            { type: "listItem", content: [paragraph(text("A")), editorTable] },
          ],
        }),
      ),
    ).toBe(true);
  });

  it("таблица в callout отклоняется: там только абзацы и списки", () => {
    expect(
      isAccepted(
        doc({
          type: "callout",
          content: [paragraph(text("A")), editorTable],
        }),
      ),
    ).toBe(false);
  });

  it("таблица в пункте вложенного списка укладывается в CONTENT_MAX_DEPTH", () => {
    const deepCell = cell("", {
      attrs: { colspan: 2, rowspan: 1, colwidth: [100, 200] },
      content: [
        {
          type: "paragraph",
          attrs: { textAlign: "right" },
          content: [
            {
              type: "text",
              text: "Deep",
              marks: [{ type: "link", attrs: { href: "https://a.example" } }],
            },
          ],
        },
      ],
    });
    let block: unknown = table(row(deepCell));

    // Десять уровней вложенных списков вокруг таблицы.
    for (let level = 0; level < 10; level += 1) {
      block = {
        type: "bulletList",
        content: [{ type: "listItem", content: [paragraph(text("L")), block] }],
      };
    }

    const result = documentContentValidationSchema.safeParse(doc(block));

    expect(result.error?.issues).toBeUndefined();
  });
});

describe("таблицы: sanitizeDocumentContent", () => {
  it("attrs ячеек по умолчанию записаны явно", () => {
    const stored = sanitize(
      doc(table(row(cell("A"), cell("B", { attrs: {} })))),
    );

    expect(stored).toEqual({
      type: "doc",
      content: [
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [paragraph(text("A"))],
                },
                {
                  type: "tableCell",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [paragraph(text("B"))],
                },
              ],
            },
          ],
        },
      ],
    });
  });

  it("таблица из редактора хранится как пришла: заголовки, ширины, объединение", () => {
    const input = doc(
      table(
        row(
          cell("H", {
            attrs: { colspan: 2, rowspan: 1, colwidth: [150, 0] },
            isHeader: true,
          }),
        ),
        row(
          cell("A", { attrs: { colspan: 1, rowspan: 2, colwidth: [150] } }),
          cell("B", { attrs: EDITOR_ATTRS }),
        ),
        row(cell("C", { attrs: EDITOR_ATTRS })),
      ),
    );

    expect(sanitize(input)).toEqual(input);
  });

  it("абзацы ячейки проходят через sanitizeParagraph: center сохранён, left снят, ссылка проверена", () => {
    const stored = sanitize(
      doc(
        table(
          row(
            cell("", {
              content: [
                {
                  type: "paragraph",
                  attrs: { textAlign: "center" },
                  content: [text("Centered")],
                },
                {
                  type: "paragraph",
                  attrs: { textAlign: null },
                  content: [
                    {
                      type: "text",
                      text: "Bad link",
                      marks: [
                        {
                          type: "link",
                          attrs: {
                            href: "javascript:alert(1)",
                            target: "_blank",
                          },
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
          ),
        ),
      ),
    );
    const [storedTable] = stored.content;

    expect(storedTable).toEqual({
      type: "table",
      content: [
        {
          type: "tableRow",
          content: [
            {
              type: "tableCell",
              attrs: { colspan: 1, rowspan: 1, colwidth: null },
              content: [
                {
                  type: "paragraph",
                  attrs: { textAlign: "center" },
                  content: [text("Centered")],
                },
                paragraph(text("Bad link")),
              ],
            },
          ],
        },
      ],
    });
  });
});

describe("таблицы: название и excerpt", () => {
  const twoByTwo = table(
    row(cell("Name", { isHeader: true }), cell("Role", { isHeader: true })),
    row(
      cell("Ada"),
      cell("", { content: [paragraph(), paragraph(text("Eng"))] }),
    ),
  );

  it("excerpt: ячейки по строкам слева направо через пробел", () => {
    expect(
      getDocumentExcerpt(
        sanitize(doc(heading("Team"), paragraph(text("Before")), twoByTwo)),
      ),
    ).toBe("Before Name Role Ada Eng");
  });

  it("excerpt: первый заголовок пропускается и когда таблица идёт первой", () => {
    expect(
      getDocumentExcerpt(sanitize(doc(twoByTwo, heading("Later title")))),
    ).toBe("Name Role Ada Eng");
  });

  it("название: из первого заголовка после таблицы; в ячейке заголовков нет", () => {
    expect(
      getDocumentTitle({
        content: sanitize(doc(twoByTwo, heading("After the table"))),
        fallback: "",
      }),
    ).toBe("After the table");
    expect(
      getDocumentTitle({ content: sanitize(doc(twoByTwo)), fallback: "" }),
    ).toBe("Untitled");
  });
});
