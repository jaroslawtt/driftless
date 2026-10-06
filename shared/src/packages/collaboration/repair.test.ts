import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  type DocumentContentPayload,
  documentContentValidationSchema,
} from "../documents/documents";
import { COLLABORATION_FRAGMENT_NAME } from "./libs/constants/constants";
import {
  applyDocumentContentRepairs,
  documentContentToYXmlFragment,
  getDocumentContentRepairs,
  repairDocumentContent,
  yXmlFragmentToDocumentContent,
} from "./libs/helpers/helpers";

// Структурные починки (ADR-0010, «Уточнение 2026-10-06»): то, что слияние
// двух допустимых правок может сломать, сервер чинит, а не отвергает.

const text = (value: string): Record<string, unknown> => {
  return { type: "text", text: value };
};

const paragraph = (value?: string): Record<string, unknown> => {
  return value === undefined
    ? { type: "paragraph" }
    : { type: "paragraph", content: [text(value)] };
};

const doc = (...content: unknown[]): Record<string, unknown> => {
  return { type: "doc", content };
};

const item = (...content: unknown[]): Record<string, unknown> => {
  return { type: "listItem", content };
};

const list = (...items: unknown[]): Record<string, unknown> => {
  return { type: "bulletList", content: items };
};

const cell = (
  attrs: Record<string, unknown>,
  ...content: unknown[]
): Record<string, unknown> => {
  return { type: "tableCell", attrs, content };
};

const table = (...cells: unknown[]): Record<string, unknown> => {
  return { type: "table", content: [{ type: "tableRow", content: cells }] };
};

const callout = (...content: unknown[]): Record<string, unknown> => {
  return { type: "callout", attrs: { variant: "info" }, content };
};

// Документы, которые даёт слияние двух допустимых правок, и то, чем их
// делает починка.
const CASES: { expected: unknown; input: unknown; name: string }[] = [
  {
    name: "список без пунктов удаляется",
    input: doc(paragraph("a"), list()),
    expected: doc(paragraph("a")),
  },
  {
    name: "цитата, где был только пустой список, удаляется вместе с ним; пустой документ получает абзац",
    input: doc({ type: "blockquote", content: [list()] }),
    expected: doc(paragraph()),
  },
  {
    name: "пустой пункт получает абзац, пункт со списком первым — абзац перед ним",
    input: doc(list(item(), item(list(item(paragraph("x")))))),
    expected: doc(
      list(item(paragraph()), item(paragraph(), list(item(paragraph("x"))))),
    ),
  },
  {
    name: "пустой callout получает абзац, callout со списком первым — абзац перед ним",
    input: doc(callout(), callout(list(item(paragraph("y"))))),
    expected: doc(
      callout(paragraph()),
      callout(paragraph(), list(item(paragraph("y")))),
    ),
  },
  {
    name: "пустая ячейка получает абзац, colwidth не по colspan снимается",
    input: doc(
      table(
        cell({ colspan: 1, rowspan: 1, colwidth: null }),
        cell({ colspan: 2, rowspan: 1, colwidth: [90] }, paragraph("z")),
      ),
    ),
    expected: doc(
      table(
        cell({ colspan: 1, rowspan: 1, colwidth: null }, paragraph()),
        cell({ colspan: 2, rowspan: 1 }, paragraph("z")),
      ),
    ),
  },
  {
    name: "таблица без строк удаляется",
    input: doc(paragraph("a"), { type: "table", content: [] }),
    expected: doc(paragraph("a")),
  },
  {
    name: "пустой документ получает абзац",
    input: doc(),
    expected: doc(paragraph()),
  },
];

const toFragment = (content: unknown): Y.XmlFragment => {
  const fragment = new Y.Doc().getXmlFragment(COLLABORATION_FRAGMENT_NAME);

  // The converter does not check; the cases are invalid on purpose.
  documentContentToYXmlFragment(content as DocumentContentPayload, fragment);

  return fragment;
};

describe("repairDocumentContent", () => {
  for (const { expected, input, name } of CASES) {
    it(name, () => {
      const repaired = repairDocumentContent(input);

      expect(documentContentValidationSchema.safeParse(input).success).toBe(
        false,
      );
      expect(repaired).toEqual(expected);
      expect(
        documentContentValidationSchema.safeParse(repaired).error?.issues,
      ).toBeUndefined();
    });
  }

  it("допустимый документ не трогает", () => {
    const valid = doc(
      paragraph("a"),
      list(item(paragraph("b"), list(item(paragraph("c"))))),
      table(cell({ colspan: 2, rowspan: 1, colwidth: [90, 0] }, paragraph())),
    );

    expect(getDocumentContentRepairs(valid)).toEqual([]);
    expect(repairDocumentContent(valid)).toEqual(valid);
  });

  it("неизвестный узел не чинится и не прячется: схема его отвергает", () => {
    const repaired = repairDocumentContent(
      doc(list({ type: "script" }), {
        type: "blockquote",
        content: [text("x")],
      }),
    );

    expect(repaired).toEqual(
      doc(list({ type: "script" }), {
        type: "blockquote",
        content: [text("x")],
      }),
    );
    expect(documentContentValidationSchema.safeParse(repaired).success).toBe(
      false,
    );
  });

  it("не меняет переданный JSON", () => {
    const input = doc(list());

    repairDocumentContent(input);

    expect(input).toEqual(doc(list()));
  });
});

describe("applyDocumentContentRepairs", () => {
  for (const { input, name } of CASES) {
    it(`на Y.XmlFragment даёт то же, что JSON: ${name}`, () => {
      const fragment = toFragment(input);
      const json = yXmlFragmentToDocumentContent(fragment);
      const repairs = getDocumentContentRepairs(json);
      const isApplied = fragment.doc?.transact(() =>
        applyDocumentContentRepairs(fragment, repairs),
      );

      expect(isApplied).toBe(true);
      expect(yXmlFragmentToDocumentContent(fragment)).toEqual(
        repairDocumentContent(json),
      );
    });
  }

  it("путь, который ведёт не к тому узлу, — false, и ничего не применено", () => {
    const fragment = toFragment(doc(paragraph("a"), list()));
    const before = yXmlFragmentToDocumentContent(fragment);

    expect(
      applyDocumentContentRepairs(fragment, [
        { nodeType: "bulletList", path: [1], type: "delete" },
        { nodeType: "bulletList", path: [0], type: "delete" },
      ]),
    ).toBe(false);
    expect(yXmlFragmentToDocumentContent(fragment)).toEqual(before);
  });
});
