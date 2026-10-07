import {
  documentContentValidationSchema,
  sanitizeDocumentContent,
} from "@shared/index";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { Editor, type JSONContent } from "@tiptap/react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentWorkspace } from "../components/document-workspace/document-workspace";
import { StaticDocumentContent } from "../components/static-document-content/static-document-content";
import { DOCUMENT_INSERT_ITEMS } from "../constants/constants";
import { canInsertItem, runInsertItem } from "../helpers/helpers";
import { type DocumentInsertItem } from "../types/types";
import { getDocumentExtensions } from "./get-document-extensions";

// Код в строке и блок кода в редакторе (ADR-0009, решения 1, 3, 5 и 9):
// язык только из закрытого списка, откуда бы он ни пришёл, элемент выбора
// языка, подсветка, статичный рендер до маунта и режим чтения.

beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;
  // jsdom не знает pointer capture и прокрутки, которые зовёт Radix Select.
  Element.prototype.hasPointerCapture = (): boolean => false;
  Element.prototype.releasePointerCapture = (): void => undefined;
  Element.prototype.scrollIntoView = (): void => undefined;
});

vi.mock("~/packages/documents/documents", () => ({
  // Первая правка нового документа создаёт его сразу (ADR-0010); здесь
  // создание не проверяется, и ответ не приходит.
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
}));

// name="value": строки с двойными кавычками внутри линтер и Prettier
// переписывают друг другу по кругу, поэтому они собираются здесь.
const attribute = (name: string, value: string): string => {
  return `${name}="${value}"`;
};

let editor: Editor | null = null;

const createEditor = (content?: JSONContent | string): Editor => {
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

const text = (value: string): JSONContent => {
  return { type: "text", text: value };
};

// Вставка из буфера так, как её разбирает ProseMirror. В jsdom нет
// ClipboardEvent, который pasteHTML создаёт сам, поэтому событие передаётся.
const paste = (current: Editor, html: string): void => {
  current.view.pasteHTML(html, new Event("paste") as ClipboardEvent);
};

// Ввод текста так, как его получает ProseMirror: сначала правила ввода
// (handleTextInput), и только если ни одно не сработало — сам символ.
const typeText = (current: Editor, value: string): void => {
  for (const character of value) {
    const { from, to } = current.state.selection;
    const handled = current.view.someProp("handleTextInput", (handler) => {
      return handler(current.view, from, to, character, () => {
        return current.state.tr.insertText(character, from, to);
      });
    });

    if (handled !== true) {
      current.view.dispatch(current.state.tr.insertText(character, from, to));
    }
  }
};

// Языки всех блоков кода документа по порядку.
const getLanguages = (current: Editor): unknown[] => {
  const languages: unknown[] = [];

  current.state.doc.descendants((node) => {
    if (node.type.name === "codeBlock") {
      languages.push(node.attrs["language"]);
    }
  });

  return languages;
};

const pre = (className: null | string, code: string): string => {
  return className === null
    ? `<pre><code>${code}</code></pre>`
    : `<pre><code ${attribute("class", className)}>${code}</code></pre>`;
};

describe("блок кода: язык только из списка", () => {
  it.each([
    ["язык вне списка", pre("language-cobol", "x"), "plaintext"],
    ["без класса языка", pre(null, "x"), "plaintext"],
    ["язык из списка", pre("language-rust", "x"), "rust"],
    ["другой регистр", pre("language-TypeScript", "x"), "typescript"],
    ["короткое имя", pre("language-ts", "x"), "typescript"],
    ["класс с языком после других", pre("hljs language-go", "x"), "go"],
    [
      "класс языка на pre",
      `<pre ${attribute("class", "language-python")}><code>x</code></pre>`,
      "python",
    ],
  ])("вставка: %s", (_name, html, language) => {
    const current = createEditor("<p></p>");

    paste(current, html);

    expect(getLanguages(current)).toEqual([language]);
    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
  });

  // Содержимое из HTML при создании редактора приходит без транзакции:
  // язык приводит только parseHTML.
  it("HTML при создании редактора: язык вне списка — plaintext, из списка — как есть", () => {
    const current = createEditor(
      pre("language-cobol", "x") + pre("language-yaml", "a: 1"),
    );

    expect(getLanguages(current)).toEqual(["plaintext", "yaml"]);
  });

  it("вставка: текст блока кода с отступами и пустыми строками остаётся как есть", () => {
    const current = createEditor("<p></p>");
    const source = "  if (x) {\n\n    return 1;\n  }";

    paste(current, pre("language-javascript", source));

    const json = current.getJSON();
    const block = json.content?.find(({ type }) => type === "codeBlock");

    expect(block?.content).toEqual([text(source)]);
    expect(
      sanitizeDocumentContent(documentContentValidationSchema.parse(json))
        .content,
    ).toContainEqual({
      type: "codeBlock",
      attrs: { language: "javascript" },
      content: [text(source)],
    });
  });

  it.each([
    ["```", "plaintext"],
    ["```ts", "typescript"],
    ["```sql", "sql"],
    ["```cobol", "plaintext"],
  ])("ввод %s и пробела создаёт блок кода, язык %s", (typed, language) => {
    const current = createEditor("<p></p>");

    current.commands.setTextSelection(1);
    typeText(current, `${typed} `);

    expect(current.state.doc.child(0).type.name).toBe("codeBlock");
    expect(current.state.doc.child(0).textContent).toBe("");
    expect(getLanguages(current)).toEqual([language]);
  });

  it("команда с языком вне списка и null дают plaintext", () => {
    const current = createEditor("<p>a</p><p>b</p>");

    current
      .chain()
      .setTextSelection(1)
      .setCodeBlock({ language: "cobol" })
      .setTextSelection(4)
      .setCodeBlock()
      .run();

    expect(getLanguages(current)).toEqual(["plaintext", "plaintext"]);

    current.commands.command(({ tr }) => {
      tr.setNodeAttribute(0, "language", null);

      return true;
    });

    expect(getLanguages(current)).toEqual(["plaintext", "plaintext"]);
  });
});

describe("пункт «Code block»", () => {
  const getCodeBlockItem = (): DocumentInsertItem => {
    const item = DOCUMENT_INSERT_ITEMS.find(({ id }) => id === "code-block");

    if (item === undefined) {
      throw new Error("No Code block entry");
    }

    return item;
  };

  // Позиция начала текста первого текстового блока, в тексте которого
  // есть value.
  const findText = (current: Editor, value: string): number => {
    let found = -1;

    current.state.doc.descendants((node, position) => {
      if (found === -1 && node.isTextblock && node.textContent === value) {
        found = position + 1;
      }
    });

    return found;
  };

  it("применяется в абзаце; не применяется в блоке кода, в callout, в пункте чек-листа и в первой строке пункта списка", () => {
    const current = createEditor(
      [
        "<p>Plain</p>",
        pre("language-go", "Code"),
        `<aside ${attribute("data-type", "callout")} ${attribute("data-variant", "info")}><p>Note</p></aside>`,
        `<ul ${attribute("data-type", "taskList")}><li ${attribute("data-type", "taskItem")} ${attribute("data-checked", "false")}><p>Task</p></li></ul>`,
        "<ul><li><p>Bullet</p></li></ul>",
      ].join(""),
    );
    const item = getCodeBlockItem();
    const canInsertAt = (value: string): boolean => {
      current.commands.setTextSelection(findText(current, value));

      return canInsertItem(current, item);
    };

    expect(canInsertAt("Plain")).toBe(true);
    // Уже блок кода: пункт не применяется и язык блока не сбрасывает.
    expect(canInsertAt("Code")).toBe(false);
    expect(canInsertAt("Note")).toBe(false);
    expect(canInsertAt("Task")).toBe(false);
    expect(canInsertAt("Bullet")).toBe(false);

    current.commands.setTextSelection(findText(current, "Plain"));
    runInsertItem(current, item);

    expect(current.state.doc.child(0).type.name).toBe("codeBlock");
    expect(current.state.doc.child(0).attrs["language"]).toBe("plaintext");
    expect(current.state.doc.child(0).textContent).toBe("Plain");
  });
});

describe("код в строке", () => {
  it("`текст` в обратных кавычках становится кодом, getJSON() проходит схему", () => {
    const current = createEditor("<p></p>");

    current.commands.setTextSelection(1);
    typeText(current, "run `pnpm test` now");

    const json = current.getJSON();

    expect(json.content?.[0]?.content).toEqual([
      text("run "),
      { type: "text", text: "pnpm test", marks: [{ type: "code" }] },
      text(" now"),
    ]);
    expect(documentContentValidationSchema.safeParse(json).success).toBe(true);
  });
});

const TYPESCRIPT_SOURCE = "const answer = 42;\nreturn answer;\n";

const CONTENT = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [text("Snippets")] },
    {
      type: "paragraph",
      content: [
        text("Run "),
        { type: "text", text: "pnpm test", marks: [{ type: "code" }] },
      ],
    },
    {
      type: "codeBlock",
      attrs: { language: "typescript" },
      content: [text(TYPESCRIPT_SOURCE)],
    },
    { type: "codeBlock", attrs: { language: "plaintext" } },
    {
      type: "codeBlock",
      attrs: { language: "bash" },
      content: [text("  echo  $HOME")],
    },
  ],
} satisfies JSONContent;

type EditorElement = HTMLElement & { editor: Editor };

const renderWorkspace = async (
  isEditable: boolean,
): Promise<{ current: Editor; textbox: HTMLElement }> => {
  render(
    <DocumentWorkspace
      title="Snippets"
      editedLabel=""
      createdLabel="Created 14 Sep"
      content={CONTENT}
      isEditable={isEditable}
    />,
  );

  const textbox = await screen.findByRole("textbox", {
    name: "Document text",
  });

  // Узлы блоков кода — React NodeView: они рисуются после создания
  // редактора.
  await waitFor(() => {
    expect(textbox.querySelectorAll(".document-code-block pre")).toHaveLength(
      3,
    );
  });

  return { current: (textbox as EditorElement).editor, textbox };
};

type Tree = { tag: string; classes: string[]; children: (string | Tree)[] };

// Структура блока кода без того, что не влияет на раскладку: span без
// своего класса (обёртка содержимого NodeView, span'ы подсветки lowlight)
// раскрывается в свои дети, соседние куски текста склеиваются, из классов
// остаются document-* и language-*.
const describeTree = (element: Element): Tree => {
  const children: (string | Tree)[] = [];

  const add = (node: ChildNode): void => {
    if (node instanceof Element) {
      const isPlainSpan =
        node.tagName === "SPAN" &&
        !node.classList.contains("document-code-block-language");

      if (isPlainSpan) {
        node.childNodes.forEach(add);
      } else {
        children.push(describeTree(node));
      }

      return;
    }

    const value = node.textContent ?? "";
    const last = children.at(-1);

    if (typeof last === "string") {
      children[children.length - 1] = last + value;
    } else if (value !== "") {
      children.push(value);
    }
  };

  element.childNodes.forEach(add);

  return {
    tag: element.tagName.toLowerCase(),
    classes: [...element.classList]
      .filter((name) => /^(document-|language-)/.test(name))
      .sort(),
    children,
  };
};

const renderStatic = (): HTMLElement => {
  const container = document.createElement("div");

  container.innerHTML = renderToStaticMarkup(
    <StaticDocumentContent
      content={CONTENT}
      extensions={getDocumentExtensions("")}
      editedLabel=""
      hasPlaceholders={false}
    />,
  );

  return container;
};

describe("блок кода в редакторе и до маунта", () => {
  it("статичный рендер совпадает с узлами редактора по структуре и тексту; цвет — только у редактора", async () => {
    const staticBlocks = [
      ...renderStatic().querySelectorAll(".document-code-block"),
    ];
    const { textbox } = await renderWorkspace(false);

    await waitFor(() => {
      expect(textbox.querySelector(".hljs-keyword")).not.toBeNull();
    });

    const editorBlocks = [...textbox.querySelectorAll(".document-code-block")];

    expect(staticBlocks).toHaveLength(3);
    expect(editorBlocks.map(describeTree)).toEqual(
      staticBlocks.map(describeTree),
    );
    expect(staticBlocks[0]?.querySelector("pre")?.textContent).toBe(
      TYPESCRIPT_SOURCE,
    );
    expect(staticBlocks[2]?.querySelector("pre")?.textContent).toBe(
      "  echo  $HOME",
    );
    // Пустой блок и блок с переводом строки в конце держат последнюю
    // строку тем же <br>, что ставит ProseMirror.
    expect(
      editorBlocks.map((block) => block.querySelectorAll("pre br").length),
    ).toEqual([1, 1, 0]);
    // До маунта подсветки нет: только текст, те же размеры.
    expect(
      staticBlocks.some((block) => block.querySelector("[class^='hljs']")),
    ).toBe(false);
    expect(
      editorBlocks[0]
        ?.querySelector("code")
        ?.classList.contains("language-typescript"),
    ).toBe(true);
  });

  it("у редактора в полосе над кодом — выбор языка, в остальном блок тот же", async () => {
    const staticBlocks = [
      ...renderStatic().querySelectorAll(".document-code-block"),
    ];
    const { textbox } = await renderWorkspace(true);
    const withoutToolbar = (block: Element): Tree => {
      const tree = describeTree(block);
      const [wrapper] = tree.children;

      if (typeof wrapper === "string" || wrapper === undefined) {
        throw new Error("нет обёртки узла");
      }

      return {
        ...tree,
        children: [{ ...wrapper, children: wrapper.children.slice(1) }],
      };
    };

    expect(
      [...textbox.querySelectorAll(".document-code-block")].map(withoutToolbar),
    ).toEqual(staticBlocks.map(withoutToolbar));
    expect(
      within(textbox)
        .getAllByRole("combobox")
        .map((picker) => picker.getAttribute("aria-label")),
    ).toEqual([
      "Code language: TypeScript",
      "Code language: Plain text",
      "Code language: Bash",
    ]);
  });

  it("смена языка в элементе выбора меняет attribute, фокус возвращается в код", async () => {
    const { current, textbox } = await renderWorkspace(true);
    const trigger = within(textbox).getByRole("combobox", {
      name: "Code language: Plain text",
    });

    fireEvent.keyDown(trigger, { key: "Enter" });

    const options = await screen.findAllByRole("option");

    expect(options.map((option) => option.textContent)).toEqual([
      "Plain text",
      "Bash",
      "CSS",
      "Diff",
      "Go",
      "HTML",
      "Java",
      "JavaScript",
      "JSON",
      "Markdown",
      "Python",
      "Rust",
      "SQL",
      "TypeScript",
      "YAML",
    ]);

    fireEvent.keyDown(screen.getByRole("option", { name: "Python" }), {
      key: "Enter",
    });

    await waitFor(() => {
      expect(getLanguages(current)).toEqual(["typescript", "python", "bash"]);
    });
    expect(
      within(textbox).getByRole("combobox", { name: "Code language: Python" }),
    ).toBeInTheDocument();
    expect(
      documentContentValidationSchema.safeParse(current.getJSON()).success,
    ).toBe(true);
    // Курсор был вне блока: после выбора он в конце текста этого блока, а
    // фокус — в тексте документа, не на странице.
    await waitFor(() => {
      expect(textbox).toHaveFocus();
    });
    expect(current.state.selection.$from.parent.attrs["language"]).toBe(
      "python",
    );
  });

  it("viewer: элемента выбора нет, над кодом — название языка", async () => {
    const { current, textbox } = await renderWorkspace(false);

    expect(current.isEditable).toBe(false);
    expect(within(textbox).queryByRole("combobox")).toBeNull();
    expect(
      [...textbox.querySelectorAll(".document-code-block-language")].map(
        (label) => label.textContent,
      ),
    ).toEqual(["TypeScript", "Plain text", "Bash"]);
  });

  it("кнопка Code в toolbar ставит и снимает код в строке", async () => {
    const { current } = await renderWorkspace(true);
    const toolbar = screen.getByRole("toolbar", { name: "Formatting" });
    const button = within(toolbar).getByRole("button", { name: "Code" });

    // «Run» в абзаце под названием.
    act(() => {
      current.commands.setTextSelection({ from: 11, to: 14 });
    });
    fireEvent.click(button);

    expect(
      current.state.doc
        .child(1)
        .child(0)
        .marks.map((m) => m.type.name),
    ).toEqual(["code"]);
    await waitFor(() => {
      expect(button).toHaveAttribute("aria-pressed", "true");
    });

    fireEvent.click(button);

    expect(current.state.doc.child(1).child(0).marks).toEqual([]);
  });
});

// Начало текста блока верхнего уровня с номером index.
const startOfBlock = (current: Editor, index: number): number => {
  let position = 0;

  for (let child = 0; child < index; child += 1) {
    position += current.state.doc.child(child).nodeSize;
  }

  return position + 1;
};

const TS_BLOCK = 2;
const EMPTY_BLOCK = 3;
const BASH_BLOCK = 4;

describe("блок кода: клавиатура", () => {
  // Каждый блок кода добавлял бы в порядок Tab свой элемент выбора: в
  // порядке Tab только элемент блока, где стоит курсор.
  it("в порядке Tab только элемент выбора блока с курсором", async () => {
    const { current, textbox } = await renderWorkspace(true);
    const tabIndexes = (): (null | string)[] =>
      within(textbox)
        .getAllByRole("combobox")
        .map((picker) => picker.getAttribute("tabindex"));

    act(() => {
      current.commands.setTextSelection(startOfBlock(current, 0));
    });
    await waitFor(() => {
      expect(tabIndexes()).toEqual(["-1", "-1", "-1"]);
    });

    act(() => {
      current.commands.setTextSelection(startOfBlock(current, BASH_BLOCK) + 2);
    });
    await waitFor(() => {
      expect(tabIndexes()).toEqual(["-1", "-1", "0"]);
    });

    act(() => {
      current.commands.setTextSelection(startOfBlock(current, EMPTY_BLOCK));
    });
    await waitFor(() => {
      expect(tabIndexes()).toEqual(["-1", "0", "-1"]);
    });
    // Прокручиваемый <pre> редактора — не отдельная остановка Tab.
    expect(
      [...textbox.querySelectorAll("pre")].map((pre) =>
        pre.getAttribute("tabindex"),
      ),
    ).toEqual(["-1", "-1", "-1"]);
  });

  it("Alt+F10 в коде переводит фокус на элемент выбора этого блока, Escape возвращает в код", async () => {
    const { current, textbox } = await renderWorkspace(true);

    act(() => {
      current.commands.setTextSelection(startOfBlock(current, TS_BLOCK) + 3);
    });
    fireEvent.keyDown(textbox, { key: "F10", altKey: true });

    const picker = within(textbox).getByRole("combobox", {
      name: "Code language: TypeScript",
    });

    expect(picker).toHaveFocus();
    expect(picker).toHaveAttribute(
      "title",
      "Change the language (Alt+F10 from the code)",
    );

    fireEvent.keyDown(picker, { key: "Enter" });
    fireEvent.keyDown(await screen.findByRole("listbox"), { key: "Escape" });

    await waitFor(() => {
      expect(textbox).toHaveFocus();
    });
    expect(current.state.selection.from).toBe(
      startOfBlock(current, TS_BLOCK) + 3,
    );

    // Вне блока кода клавиша не занята.
    act(() => {
      current.commands.setTextSelection(startOfBlock(current, 0));
    });
    fireEvent.keyDown(textbox, { key: "F10", altKey: true });
    expect(textbox).toHaveFocus();
  });

  it("viewer: <pre> — именованная область в порядке Tab, без проверки орфографии и перевода", async () => {
    const { textbox } = await renderWorkspace(false);
    const regions = within(textbox).getAllByRole("region");

    expect(regions.map((region) => region.getAttribute("aria-label"))).toEqual([
      "Code, TypeScript",
      "Code, Plain text",
      "Code, Bash",
    ]);
    for (const region of regions) {
      expect(region.tagName).toBe("PRE");
      expect(region).toHaveAttribute("tabindex", "0");
      expect(region).toHaveAttribute("spellcheck", "false");
      expect(region).toHaveAttribute("translate", "no");
    }
  });

  it("статичный рендер: те же атрибуты <pre>, код в строке — translate=no", () => {
    const container = renderStatic();
    const pres = [...container.querySelectorAll("pre")];

    expect(pres.map((pre) => pre.getAttribute("aria-label"))).toEqual([
      "Code, TypeScript",
      "Code, Plain text",
      "Code, Bash",
    ]);
    for (const pre of pres) {
      expect(pre).toHaveAttribute("role", "region");
      expect(pre).toHaveAttribute("tabindex", "0");
      expect(pre).toHaveAttribute("spellcheck", "false");
      expect(pre).toHaveAttribute("translate", "no");
    }
    expect(container.querySelector("p code")).toHaveAttribute(
      "translate",
      "no",
    );
  });
});

describe("toolbar в блоке кода", () => {
  it("метки неактивны, меню типа блока называет блок кода", async () => {
    const { current } = await renderWorkspace(true);
    const toolbar = screen.getByRole("toolbar", { name: "Formatting" });
    const marks = ["Bold", "Italic", "Underline", "Code", "Highlight", "Link"];
    const disabledMarks = (): (null | string)[] =>
      marks.map((name) =>
        within(toolbar)
          .getByRole("button", { name: new RegExp(`^${name}`) })
          .getAttribute("aria-disabled"),
      );

    act(() => {
      current.commands.setTextSelection(startOfBlock(current, TS_BLOCK) + 1);
    });

    await waitFor(() => {
      expect(disabledMarks()).toEqual(marks.map(() => "true"));
    });
    expect(
      within(toolbar).getByRole("button", { name: "Block type: Code block" }),
    ).toBeInTheDocument();

    fireEvent.click(within(toolbar).getByRole("button", { name: "Bold" }));
    expect(current.state.doc.child(TS_BLOCK).textContent).toBe(
      TYPESCRIPT_SOURCE,
    );

    act(() => {
      current.commands.setTextSelection(startOfBlock(current, 1) + 1);
    });

    await waitFor(() => {
      expect(disabledMarks()).toEqual(marks.map(() => null));
    });
  });
});

describe("блок кода: вставка из VS Code и область проверки языка", () => {
  // Обработчик вставки CodeBlock берёт язык из vscode-editor-data.mode.
  it.each([
    ["typescriptreact", "typescript"],
    ["shellscript", "bash"],
    ["jsonc", "json"],
    ["xml", "html"],
    ["cobol", "plaintext"],
  ])("mode %s → %s", (mode, language) => {
    const current = createEditor("<p></p>");
    const data: Record<string, string> = {
      "text/plain": "x = 1",
      "vscode-editor-data": JSON.stringify({ mode }),
    };
    const event = {
      clipboardData: { getData: (type: string): string => data[type] ?? "" },
    } as unknown as ClipboardEvent;

    current.commands.setTextSelection(1);

    const handled = current.view.someProp("handlePaste", (handler) => {
      return handler(current.view, event, current.state.doc.slice(0, 0));
    });

    expect(handled).toBe(true);
    expect(getLanguages(current)).toEqual([language]);
  });

  // Язык проверяется только у блоков, которых коснулось изменение: ввод в
  // другом месте документа не обходит весь документ.
  it("правка вне блока его не трогает, правка в блоке приводит язык", () => {
    const current = createEditor({
      type: "doc",
      content: [
        { type: "paragraph", content: [text("Intro")] },
        {
          type: "codeBlock",
          attrs: { language: "cobol" },
          content: [text("x")],
        },
      ],
    });

    current.chain().setTextSelection(2).insertContent("!").run();

    expect(getLanguages(current)).toEqual(["cobol"]);

    // Конец текста блока кода: абзац «Intro!» — позиции 0–8, блок с 8.
    current.chain().setTextSelection(10).insertContent("y").run();

    expect(current.state.doc.child(1).textContent).toBe("xy");
    expect(getLanguages(current)).toEqual(["plaintext"]);
  });
});
