import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
  DocumentMarkType,
  DocumentNodeType,
  sanitizeDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { Editor, type JSONContent } from "@tiptap/react";
import {
  prosemirrorJSONToYXmlFragment,
  yXmlFragmentToProseMirrorRootNode,
  yXmlFragmentToProsemirrorJSON,
} from "@tiptap/y-tiptap";
import { afterEach, describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addTrailingParagraph } from "../helpers/helpers";
import { getDocumentExtensions } from "./get-document-extensions";

// Схема содержимого на сервере (shared) и набор расширений редактора должны
// меняться вместе (ADR-0007, решение 4): новое расширение без правки схемы
// дало бы 422 на каждое сохранение документа, где оно встречается. Здесь
// строится настоящий редактор из getDocumentExtensions и сверяется с тем,
// что разрешает shared.

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

// Все блоки и метки, которые умеет редактор: заголовки трёх уровней, цитата
// с абзацем внутри, маркированный и нумерованный списки (с номером начала и
// стилем, с нечисловым номером и чужим стилем, с вложенным списком),
// чек-лист с отмеченным и неотмеченным пунктом, перенос строки и все метки,
// ссылка тоже; разделитель и callout обоих вариантов, со списком внутри.
const EVERY_BLOCK_AND_MARK_HTML = [
  "<h1>Title</h1>",
  "<h2>Section</h2>",
  "<h3>Subsection</h3>",
  // Выравнивание абзаца и заголовка (ADR-0009): textAlign в attrs обоих.
  `<p ${attribute("style", "text-align: center")}>Centered</p>`,
  `<h2 ${attribute("style", "text-align: center")}>Centered section</h2>`,
  "<p>",
  "<strong>bold</strong> <em>italic</em> <s>strike</s> <u>underline</u>",
  "<br>",
  `<a ${attribute("href", "https://example.com")}>link</a>`,
  `<mark ${attribute("data-color", "green")}>highlight</mark>`,
  " <code>code</code>",
  "</p>",
  // Блок кода с языком из списка (ADR-0009, решение 5): текст с переносом
  // строки и отступом.
  `<pre><code ${attribute("class", "language-typescript")}>`,
  "const a = 1;\n  return a;\n",
  "</code></pre>",
  "<blockquote><p>Quote</p></blockquote>",
  "<ul><li><p>Bullet</p><ul><li><p>Nested bullet</p></li></ul></li></ul>",
  `<ol ${attribute("start", "3")} ${attribute("type", "a")}><li><p>Third</p>`,
  "<ol><li><p>Nested number</p></li></ol></li></ol>",
  `<ol ${attribute("start", "x")} ${attribute("type", "disc")}>`,
  "<li><p>Unparsed start and style</p></li></ol>",
  `<ul ${attribute("data-type", "taskList")}>`,
  `<li ${attribute("data-type", "taskItem")} ${attribute("data-checked", "true")}><p>Done</p></li>`,
  `<li ${attribute("data-type", "taskItem")} ${attribute("data-checked", "false")}><p>To do</p></li>`,
  "</ul>",
  "<hr>",
  // Вложения (ADR-0022): картинка и файл читаются только из своих data-*.
  `<div ${attribute("data-type", "image")} ${attribute("data-attachment-id", "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10")} ${attribute("data-alt", "A chart")}></div>`,
  `<div ${attribute("data-type", "file")} ${attribute("data-attachment-id", "6d1d4c2a-3c5b-4f57-8d58-1c0c7a6e8b21")} ${attribute("data-name", "report.pdf")} ${attribute("data-size", "2048")}></div>`,
  `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", "info")}>`,
  "<p>Info</p><ul><li><p>In a callout</p></li></ul></aside>",
  `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", "warning")}>`,
  "<p>Warning</p>",
  // Абзац в callout — обычный абзац: выравнивание и выделение цветом тоже.
  `<p ${attribute("style", "text-align: center")}>`,
  `<mark ${attribute("data-color", "yellow")}>Centered in a callout</mark>`,
  "</p></aside>",
  // Таблица (ADR-0009, решение 7): строка заголовков, ширина столбца,
  // объединённая ячейка и абзац в ячейке с выравниванием и выделением.
  "<table><tbody>",
  `<tr><th ${attribute("colwidth", "120")}><p>Name</p></th><th><p>Role</p></th></tr>`,
  `<tr><td ${attribute("colspan", "2")} ${attribute("colwidth", "120,0")}>`,
  `<p ${attribute("style", "text-align: right")}>`,
  `<mark ${attribute("data-color", "blue")}>Merged</mark> <strong>cell</strong>`,
  "</p></td></tr>",
  "</tbody></table>",
].join("");

let editor: Editor | null = null;

const createEditor = (content?: string): Editor => {
  editor = new Editor({
    extensions: getDocumentExtensions(""),
    ...(content === undefined ? {} : { content }),
  });

  return editor;
};

afterEach(() => {
  editor?.destroy();
  editor = null;
});

const sorted = (values: Iterable<string>): string[] => {
  return [...values].sort();
};

// Типы узлов и меток, встреченные в JSON документа.
const collectTypes = (
  node: JSONContent,
  types = { nodes: new Set<string>(), marks: new Set<string>() },
): { nodes: Set<string>; marks: Set<string> } => {
  if (node.type !== undefined) {
    types.nodes.add(node.type);
  }

  for (const mark of node.marks ?? []) {
    types.marks.add(mark.type);
  }

  for (const child of node.content ?? []) {
    collectTypes(child, types);
  }

  return types;
};

describe("схема редактора и схема содержимого shared", () => {
  it("типы узлов редактора совпадают с разрешёнными в shared", () => {
    const { schema } = createEditor();

    expect(sorted(Object.keys(schema.nodes))).toEqual(
      sorted(Object.values(DocumentNodeType)),
    );
  });

  it("типы меток редактора совпадают с разрешёнными в shared", () => {
    const { schema } = createEditor();

    expect(sorted(Object.keys(schema.marks))).toEqual(
      sorted(Object.values(DocumentMarkType)),
    );
  });

  it("getJSON() документа со всеми блоками и метками проходит схему shared", () => {
    const json = createEditor(EVERY_BLOCK_AND_MARK_HTML).getJSON();
    const result = documentContentValidationSchema.safeParse(json);

    expect(result.error?.issues).toBeUndefined();
    expect(result.success).toBe(true);

    // Документ и правда содержит всё, что разрешено: иначе проверка выше
    // пропустила бы тип, которого в нём просто нет.
    const types = collectTypes(json);

    expect(sorted(types.nodes)).toEqual(
      sorted(Object.values(DocumentNodeType)),
    );
    expect(sorted(types.marks)).toEqual(
      sorted(Object.values(DocumentMarkType)),
    );
  });

  // Tiptap сам писал бы start: NaN и type: "disc" — и сохранение такого
  // документа получало бы 422.
  it("нумерованный список: нечисловой номер — 1, чужой стиль — null", () => {
    const json = createEditor(EVERY_BLOCK_AND_MARK_HTML).getJSON();
    const attributes = (json.content ?? [])
      .filter((block) => block.type === DocumentNodeType.ORDERED_LIST)
      .map((block) => block.attrs);

    expect(attributes).toEqual([
      { start: 3, type: "a" },
      { start: 1, type: null },
    ]);
  });

  // Правило ввода «N. » берёт номер из текста как есть: 20 девяток давали
  // start 1e20, и каждое сохранение получало 422. Номер правится на уровне
  // узла, откуда бы он ни пришёл: ввод, вставка, команда.
  const getOrderedListStarts = (json: JSONContent): unknown[] => {
    return (json.content ?? [])
      .filter((block) => block.type === DocumentNodeType.ORDERED_LIST)
      .map((block) => block.attrs?.["start"]);
  };

  it("правило ввода «99999999999999999999. » — номер в пределах int32, JSON проходит схему", () => {
    const current = createEditor("<h1>Title</h1><p></p>");

    current.commands.setTextSelection(current.state.doc.content.size - 1);
    current.commands.insertContent("99999999999999999999.");

    const { from, to } = current.state.selection;

    current.view.someProp("handleTextInput", (handleTextInput) => {
      return handleTextInput(current.view, from, to, " ", () => {
        return current.state.tr;
      });
    });

    const json = current.getJSON();

    expect(getOrderedListStarts(json)).toEqual([2_147_483_647]);
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  it.each([
    [1e20, 2_147_483_647],
    [2_147_483_648, 2_147_483_647],
    [0, 1],
    [-5, 1],
    [2.5, 1],
    [Number.NaN, 1],
    [null, 1],
    [7, 7],
  ])("список, вставленный со start %s, хранит start %s", (start, expected) => {
    const current = createEditor("<h1>Title</h1><p></p>");

    current.commands.insertContentAt(current.state.doc.content.size, {
      type: DocumentNodeType.ORDERED_LIST,
      attrs: { start },
      content: [
        {
          type: DocumentNodeType.LIST_ITEM,
          content: [{ type: DocumentNodeType.PARAGRAPH }],
        },
      ],
    });

    const json = current.getJSON();

    expect(getOrderedListStarts(json)).toEqual([expected]);
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  const getTable = (json: JSONContent): JSONContent | undefined => {
    return (json.content ?? []).find(
      (block) => block.type === DocumentNodeType.TABLE,
    );
  };

  const getCells = (json: JSONContent): JSONContent[] => {
    return (getTable(json)?.content ?? []).flatMap((row) => row.content ?? []);
  };

  it("таблица из документа «все блоки»: attrs ячеек — только colspan, rowspan, colwidth", () => {
    const cells = getCells(createEditor(EVERY_BLOCK_AND_MARK_HTML).getJSON());

    expect(cells.map(({ type, attrs }) => ({ type, attrs }))).toEqual([
      {
        type: "tableHeader",
        attrs: { colspan: 1, rowspan: 1, colwidth: [120] },
      },
      {
        type: "tableHeader",
        attrs: { colspan: 1, rowspan: 1, colwidth: null },
      },
      {
        type: "tableCell",
        attrs: { colspan: 2, rowspan: 1, colwidth: [120, 0] },
      },
    ]);
    expect(cells[2]?.content).toEqual([
      {
        type: "paragraph",
        attrs: { textAlign: "right" },
        content: [
          {
            type: "text",
            text: "Merged",
            marks: [{ type: "highlight", attrs: { color: "blue" } }],
          },
          { type: "text", text: " " },
          { type: "text", text: "cell", marks: [{ type: "bold" }] },
        ],
      },
    ]);
  });

  // Вставленная таблица из другой программы: пределы attrs и «в ячейке
  // только абзацы» (ADR-0009, решения 3 и 7) — иначе каждое следующее
  // сохранение документа получало бы 422.
  it("вставленная таблица: colspan 99 и colwidth 99999 приведены к пределам, список и заголовок в ячейке — абзацы", () => {
    const json = createEditor(
      [
        "<table><tr>",
        `<td ${attribute("colspan", "99")} ${attribute("rowspan", "x")} ${attribute("colwidth", "99999")}>`,
        "<h2>Heading</h2><ul><li>One</li><li><p>Two</p></li></ul>",
        "<table><tr><td>Nested</td></tr></table>",
        "<pre><code>code</code></pre>",
        "</td></tr>",
        "<tr><td>a</td><td>b</td><td>c</td></tr></table>",
      ].join(""),
    ).getJSON();
    const [cell] = getCells(json);

    expect(json.content?.map((block) => block.type)).toEqual([
      DocumentNodeType.TABLE,
    ]);
    // colspan 99 доходит лишь до трёх столбцов, которые у таблицы есть:
    // строки не дополняются пустыми ячейками до 50.
    expect(cell?.attrs).toEqual({
      colspan: 3,
      rowspan: 1,
      colwidth: [2000, 0, 0],
    });
    expect(
      getTable(json)?.content?.map((tableRow) => tableRow.content?.length),
    ).toEqual([1, 3]);
    expect(
      cell?.content?.map((block) => [
        block.type,
        block.content?.map((inline) => inline.text).join(""),
      ]),
    ).toEqual([
      ["paragraph", "Heading"],
      ["paragraph", "One"],
      ["paragraph", "Two"],
      ["paragraph", "Nested"],
      ["paragraph", "code"],
    ]);
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });

  it("ширина столбца из <colgroup> вставленной таблицы тоже в пределах", () => {
    const json = createEditor(
      [
        `<table><colgroup><col ${attribute("width", "5000")}></colgroup>`,
        "<tr><td>A</td></tr></table>",
      ].join(""),
    ).getJSON();

    expect(getCells(json)[0]?.attrs).toEqual({
      colspan: 1,
      rowspan: 1,
      colwidth: [2000],
    });
  });

  // Перетаскивание границы столбца кончается где угодно: между пикселями
  // или шире предела. Ширина правится на уровне ячейки после каждого
  // изменения, откуда бы она ни пришла.
  it.each([
    [[2500.7], [2000]],
    [[120.4], [120]],
    [[0.2], [1]],
    [[-3], null],
    [[100, 200], [100]],
  ])(
    "ширина %j, записанная командой, хранится как %j",
    (colwidth, expected) => {
      const current = createEditor("<table><tr><td>A</td></tr></table>");

      current.commands.setTextSelection(3);
      current.commands.setCellAttribute("colwidth", colwidth);

      const json = current.getJSON();

      expect(getCells(json)[0]?.attrs?.["colwidth"]).toEqual(expected);
      expect(documentContentValidationSchema.safeParse(json).success).toBe(
        true,
      );
    },
  );

  it("<ol start> больше int32 из HTML — тоже в пределах int32", () => {
    const json = createEditor(
      `<ol ${attribute("start", "99999999999999999999")}><li><p>Big</p></li></ol>`,
    ).getJSON();

    expect(getOrderedListStarts(json)).toEqual([2_147_483_647]);
  });
});

// Совместная правка (ADR-0010, решение 6): сервер строит Y.XmlFragment из
// JSON документа и читает JSON обратно helper'ами shared, без схемы
// ProseMirror. Здесь их сверяют с самим y-tiptap и с настоящим редактором,
// чтобы формат не разошёлся с тем, что пишет и читает Collaboration.
describe("формат Yjs: helper'ы shared против y-tiptap", () => {
  const newFragment = (): Y.XmlFragment => {
    return new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);
  };

  // JSON, который пишет yXmlFragmentToProsemirrorJSON, без attrs: {} у
  // меток — так его отдаёт yXmlFragmentToDocumentContent.
  const withoutEmptyMarkAttrs = (value: unknown): unknown => {
    if (Array.isArray(value)) {
      return value.map(withoutEmptyMarkAttrs);
    }

    if (typeof value !== "object" || value === null) {
      return value;
    }

    const entries = Object.entries(value).map(([key, child]) => {
      return [
        key,
        key === "marks" && Array.isArray(child)
          ? child.map((mark: { attrs?: object; type: string }) =>
              mark.attrs !== undefined && Object.keys(mark.attrs).length > 0
                ? mark
                : { type: mark.type },
            )
          : withoutEmptyMarkAttrs(child),
      ];
    });

    return Object.fromEntries(entries);
  };

  it("documentContentToYXmlFragment пишет то же, что y-tiptap, и редактор читает тот же документ", () => {
    const current = createEditor(EVERY_BLOCK_AND_MARK_HTML);
    const json = current.getJSON();
    const ours = newFragment();
    const theirs = prosemirrorJSONToYXmlFragment(
      current.schema,
      json,
      newFragment(),
    );

    documentContentToYXmlFragment(
      documentContentValidationSchema.parse(json),
      ours,
    );

    expect(yXmlFragmentToProsemirrorJSON(ours)).toEqual(
      yXmlFragmentToProsemirrorJSON(theirs),
    );
    // Так Collaboration строит документ редактора из Y.XmlFragment.
    expect(
      yXmlFragmentToProseMirrorRootNode(ours, current.schema).toJSON(),
    ).toEqual(json);
  });

  it("документ, сохранённый до Yjs, открывается из фрагмента тем же, что и из JSON", () => {
    // Сервер строит Y.Doc из content, который хранит backend: после
    // sanitizeDocumentContent, со ссылкой только с href, и с пустым абзацем
    // в конце, который иначе добавил бы TrailingNode каждого клиента.
    const current = createEditor(EVERY_BLOCK_AND_MARK_HTML);
    const withTrailingParagraph = addTrailingParagraph(
      sanitizeDocumentContent(
        documentContentValidationSchema.parse(current.getJSON()),
      ),
    );
    const stored = documentContentValidationSchema.parse(withTrailingParagraph);
    const fragment = newFragment();

    current.commands.setContent(withTrailingParagraph);
    documentContentToYXmlFragment(stored, fragment);

    expect(
      yXmlFragmentToProseMirrorRootNode(fragment, current.schema).toJSON(),
    ).toEqual(current.getJSON());
  });

  it("редактор с Collaboration над фрагментом сервера даёт тот же getJSON(), что редактор с setContent", () => {
    const current = createEditor(EVERY_BLOCK_AND_MARK_HTML);
    const withTrailingParagraph = addTrailingParagraph(
      sanitizeDocumentContent(
        documentContentValidationSchema.parse(current.getJSON()),
      ),
    );
    const stored = documentContentValidationSchema.parse(withTrailingParagraph);
    const doc = new Y.Doc();

    current.commands.setContent(withTrailingParagraph);
    documentContentToYXmlFragment(
      stored,
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );

    const collaborative = new Editor({
      extensions: getDocumentExtensions("", {
        isEditable: true,
        collaboration: { document: doc },
      }),
    });

    try {
      expect(collaborative.getJSON()).toEqual(current.getJSON());
    } finally {
      collaborative.destroy();
      doc.destroy();
    }
  });

  it("yXmlFragmentToDocumentContent читает фрагмент y-tiptap; JSON проходит схему shared", () => {
    const current = createEditor(EVERY_BLOCK_AND_MARK_HTML);
    const json = current.getJSON();
    const fragment = prosemirrorJSONToYXmlFragment(
      current.schema,
      json,
      newFragment(),
    );
    const result = yXmlFragmentToDocumentContent(fragment);
    const parsed = documentContentValidationSchema.safeParse(result);

    expect(parsed.error?.issues).toBeUndefined();
    expect(result).toEqual(
      withoutEmptyMarkAttrs(yXmlFragmentToProsemirrorJSON(fragment)),
    );
    // Ссылка — со всеми пятью атрибутами Tiptap.
    expect(JSON.stringify(result)).toContain(
      JSON.stringify({
        type: "link",
        attrs: {
          href: "https://example.com/",
          target: "_blank",
          rel: "noopener noreferrer nofollow",
          class: null,
          title: null,
        },
      }),
    );
    expect(
      sanitizeDocumentContent(documentContentValidationSchema.parse(result)),
    ).toEqual(
      sanitizeDocumentContent(documentContentValidationSchema.parse(json)),
    );
  });
});
