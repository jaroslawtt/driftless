import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type Editor, type JSONContent } from "@tiptap/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { DocumentWorkspace } from "../document-workspace/document-workspace";

// Выделение цветом и выравнивание в панели (ADR-0009, решения 3 и 4).

// jsdom не считает геометрию, а ProseMirror зовёт её, когда прокручивает к
// курсору после команды с focus().
beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;
});

vi.mock("~/packages/documents/documents", () => ({
  // Первая правка нового документа создаёт его сразу (ADR-0010); здесь
  // создание не проверяется, и ответ не приходит.
  documentCreateAction: vi.fn(() => new Promise(() => undefined)),
}));

afterEach(() => {
  vi.restoreAllMocks();
});

const CONTENT: JSONContent = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Plan" }],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "First line of text" }],
    },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Item text" }],
            },
          ],
        },
        {
          type: "listItem",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: "Second item" }],
            },
          ],
        },
      ],
    },
  ],
};

type EditorElement = HTMLElement & { editor: Editor };

const renderWorkspace = async (): Promise<{
  editor: Editor;
  textbox: HTMLElement;
}> => {
  render(
    <DocumentWorkspace
      title="Plan"
      editedLabel=""
      createdLabel="Created 14 Sep"
      content={CONTENT}
    />,
  );

  const textbox = await screen.findByRole("textbox", {
    name: "Document text",
  });

  return { editor: (textbox as EditorElement).editor, textbox };
};

const findTextPosition = (editor: Editor, text: string): number => {
  let position = -1;

  editor.state.doc.descendants((node, nodePosition) => {
    if (position === -1 && node.isText && node.text?.includes(text)) {
      position = nodePosition + node.text.indexOf(text);
    }
  });

  if (position === -1) {
    throw new Error(`"${text}" is not in the document`);
  }

  return position;
};

const selectText = (editor: Editor, text: string): void => {
  const from = findTextPosition(editor, text);

  act(() => {
    editor.commands.setTextSelection({ from, to: from + text.length });
  });
};

const getTool = (name: string | RegExp): HTMLElement => {
  return within(screen.getByRole("toolbar", { name: "Formatting" })).getByRole(
    "button",
    { name },
  );
};

const openHighlightMenu = async (): Promise<HTMLElement> => {
  const trigger = getTool(/^Highlight/);

  // Фокус сначала на кнопку: иначе jsdom шлёт окну blur, когда меню
  // забирает фокус, и Radix закрывает меню.
  act(() => {
    trigger.focus();
  });
  fireEvent.keyDown(trigger, { key: "Enter" });

  return screen.findByRole("menu");
};

describe("FormattingToolbar: выделение цветом", () => {
  it("палитра ставит цвет, меняет его и снимает выделение", async () => {
    const { editor, textbox } = await renderWorkspace();

    selectText(editor, "line");
    expect(getTool(/^Highlight/)).toHaveAttribute("aria-pressed", "false");

    let menu = await openHighlightMenu();

    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((item) => [item.textContent, item.getAttribute("aria-checked")]),
    ).toEqual([
      ["Yellow", "false"],
      ["Green", "false"],
      ["Blue", "false"],
      ["Red", "false"],
      ["Purple", "false"],
    ]);
    expect(
      within(menu).getByRole("menuitem", { name: "Remove highlight" }),
    ).toHaveAttribute("aria-disabled", "true");

    fireEvent.click(within(menu).getByRole("menuitemradio", { name: "Green" }));

    await waitFor(() => {
      expect(getTool(/^Highlight/)).toHaveAttribute("aria-pressed", "true");
    });
    // Имя кнопки называет цвет, как «Block type: Heading 1» — тип блока.
    expect(getTool(/^Highlight/)).toHaveAccessibleName("Highlight: Green");
    expect(
      Array.from(textbox.querySelectorAll("mark"), (mark) => [
        mark.textContent,
        mark.getAttribute("data-color"),
        mark.getAttribute("style"),
      ]),
    ).toEqual([["line", "green", null]]);

    selectText(editor, "line");
    menu = await openHighlightMenu();
    expect(
      within(menu).getByRole("menuitemradio", { name: "Green" }),
    ).toHaveAttribute("aria-checked", "true");
    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Purple" }),
    );

    await waitFor(() => {
      expect(textbox.querySelector("mark")?.getAttribute("data-color")).toBe(
        "purple",
      );
    });

    selectText(editor, "line");
    menu = await openHighlightMenu();
    fireEvent.click(
      within(menu).getByRole("menuitem", { name: "Remove highlight" }),
    );

    await waitFor(() => {
      expect(getTool(/^Highlight/)).toHaveAttribute("aria-pressed", "false");
    });
    expect(textbox.querySelector("mark")).toBeNull();
  });
});

describe("FormattingToolbar: выравнивание", () => {
  it("кнопки выравнивают абзац под курсором и отражают это в aria-pressed", async () => {
    const { editor, textbox } = await renderWorkspace();

    act(() => {
      editor.commands.setTextSelection(findTextPosition(editor, "First"));
    });

    const pressed = (): string[] => {
      return ["Align left", "Align center", "Align right"].filter(
        (name) => getTool(name).getAttribute("aria-pressed") === "true",
      );
    };

    expect(pressed()).toEqual(["Align left"]);

    fireEvent.click(getTool("Align center"));

    await waitFor(() => {
      expect(pressed()).toEqual(["Align center"]);
    });
    expect(
      within(textbox).getByText("First line of text").style.textAlign,
    ).toBe("center");

    fireEvent.click(getTool("Align right"));

    await waitFor(() => {
      expect(pressed()).toEqual(["Align right"]);
    });

    // Влево — значение по умолчанию: атрибут снимается, а не пишется "left".
    fireEvent.click(getTool("Align left"));

    await waitFor(() => {
      expect(pressed()).toEqual(["Align left"]);
    });
    expect(editor.getJSON().content?.[1]?.attrs).toEqual({ textAlign: null });

    // Абзац в пункте списка выравнивается так же.
    act(() => {
      editor.commands.setTextSelection(findTextPosition(editor, "Item"));
    });
    fireEvent.click(getTool("Align right"));

    await waitFor(() => {
      expect(pressed()).toEqual(["Align right"]);
    });
    expect(within(textbox).getByText("Item text").style.textAlign).toBe(
      "right",
    );
  });
});

const getPressedAlignments = (): string[] => {
  return ["Align left", "Align center", "Align right"].filter(
    (name) => getTool(name).getAttribute("aria-pressed") === "true",
  );
};

// Выделение от начала одного текста до конца другого.
const selectBetween = (editor: Editor, first: string, last: string): void => {
  const from = findTextPosition(editor, first);
  const to = findTextPosition(editor, last) + last.length;

  act(() => {
    editor.commands.setTextSelection({ from, to });
  });
};

describe("FormattingToolbar: выравнивание выделения через несколько блоков", () => {
  // editor.isActive({ textAlign }) считал и пункты списка вокруг текста, у
  // которых нет textAlign, и через два выровненных пункта не видел ничего.
  it("два пункта списка по центру — нажата Align center", async () => {
    const { editor } = await renderWorkspace();

    selectBetween(editor, "Item text", "Second item");
    fireEvent.click(getTool("Align center"));

    await waitFor(() => {
      expect(getPressedAlignments()).toEqual(["Align center"]);
    });

    // Каретка в одном из них — тоже центр.
    act(() => {
      editor.commands.setTextSelection(findTextPosition(editor, "Second"));
    });

    await waitFor(() => {
      expect(getPressedAlignments()).toEqual(["Align center"]);
    });
  });

  it("разное выравнивание в выделении — не нажата ни одна кнопка", async () => {
    const { editor } = await renderWorkspace();

    act(() => {
      editor.commands.setTextSelection(findTextPosition(editor, "Second"));
    });
    fireEvent.click(getTool("Align right"));

    await waitFor(() => {
      expect(getPressedAlignments()).toEqual(["Align right"]);
    });

    selectBetween(editor, "Item text", "Second item");

    await waitFor(() => {
      expect(getPressedAlignments()).toEqual([]);
    });

    // Абзац без выравнивания и пункт списка без него — оба по левому краю.
    selectBetween(editor, "First line of text", "Item text");

    await waitFor(() => {
      expect(getPressedAlignments()).toEqual(["Align left"]);
    });
  });
});

describe("FormattingToolbar: снятие частичного выделения цветом", () => {
  it("Remove highlight доступна и снимает цвет, если выделена лишь часть текста", async () => {
    const { editor, textbox } = await renderWorkspace();

    act(() => {
      const from = findTextPosition(editor, "line");

      editor
        .chain()
        .setTextSelection({ from, to: from + "line".length })
        .setHighlight({ color: "red" })
        .run();
    });

    // «First line of» — цветом выделена только «line».
    selectBetween(editor, "First ", " of");
    expect(getTool(/^Highlight/)).toHaveAttribute("aria-pressed", "false");

    const menu = await openHighlightMenu();
    const remove = within(menu).getByRole("menuitem", {
      name: "Remove highlight",
    });

    expect(remove).not.toHaveAttribute("aria-disabled");

    fireEvent.click(remove);

    await waitFor(() => {
      expect(textbox.querySelector("mark")).toBeNull();
    });
  });
});
