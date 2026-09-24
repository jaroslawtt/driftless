import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { type Editor } from "@tiptap/react";
import { hydrateRoot } from "react-dom/client";
import { renderToString } from "react-dom/server";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { EDITOR_DOCUMENTS } from "../../constants/constants";
import { DocumentWorkspace } from "./document-workspace";

// jsdom не считает геометрию: у Range нет getClientRects, у document нет
// elementFromPoint, а ProseMirror зовёт их, когда прокручивает к курсору после
// команды с focus(). Нули вместо размеров ничего в проверках не меняют.
beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;
});

const [WEEKLY_PLAN] = EDITOR_DOCUMENTS;

type EditorElement = HTMLElement & { editor: Editor };

const INTRO_START = "Three things";

const renderWorkspace = async (): Promise<{
  editor: Editor;
  textbox: HTMLElement;
}> => {
  render(
    <DocumentWorkspace
      title={WEEKLY_PLAN.title}
      editedLabel={WEEKLY_PLAN.editedLabel}
      createdLabel={WEEKLY_PLAN.createdLabel}
      content={WEEKLY_PLAN.content}
    />,
  );

  // Редактор создаётся после маунта (immediatelyRender: false), поэтому поле
  // появляется не в первом кадре. Tiptap кладёт экземпляр на корень поля.
  const textbox = await screen.findByRole("textbox", {
    name: "Document text",
  });

  return { editor: (textbox as EditorElement).editor, textbox };
};

// Позиция начала текста в документе ProseMirror: jsdom не умеет выделять
// мышью внутри contenteditable, поэтому выделение ставится командой.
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

const getToolbar = (): HTMLElement => {
  return screen.getByRole("toolbar", { name: "Formatting" });
};

const getTool = (name: string | RegExp): HTMLElement => {
  return within(getToolbar()).getByRole("button", { name });
};

describe("DocumentWorkspace", () => {
  // Серверная разметка — панель без редактора и счётчик из JSON; первый
  // клиентский рендер обязан совпасть с ней, и только потом создаётся редактор.
  it("серверная разметка гидрируется без расхождений", async () => {
    const workspace = (
      <DocumentWorkspace
        title={WEEKLY_PLAN.title}
        editedLabel={WEEKLY_PLAN.editedLabel}
        createdLabel={WEEKLY_PLAN.createdLabel}
        content={WEEKLY_PLAN.content}
      />
    );
    const container = document.createElement("div");

    container.innerHTML = renderToString(workspace);
    document.body.append(container);

    expect(within(container).queryByRole("textbox")).toBeNull();
    expect(within(container).getByText("71 words")).toBeInTheDocument();
    for (const tool of within(container).getAllByRole("button")) {
      expect(tool).toHaveAttribute("aria-disabled", "true");
    }

    const consoleError = vi.spyOn(console, "error");
    const root = await act(() => hydrateRoot(container, workspace));

    expect(
      await within(container).findByRole("textbox", { name: "Document text" }),
    ).toBeInTheDocument();
    expect(consoleError).not.toHaveBeenCalled();

    act(() => {
      root.unmount();
    });
    container.remove();
    consoleError.mockRestore();
  });

  it("рисует начальное содержимое Weekly plan из JSON", async () => {
    const { textbox } = await renderWorkspace();
    const article = screen.getByRole("article", { name: "Weekly plan" });

    expect(article).toContainElement(textbox);
    expect(textbox).toHaveAttribute("contenteditable", "true");
    expect(
      within(textbox).getByRole("heading", { level: 1, name: "Weekly plan" }),
    ).toBeVisible();
    // Подпись под заголовком — не текст документа, её нельзя править.
    expect(within(textbox).getByText("Edited 2 minutes ago")).toHaveAttribute(
      "contenteditable",
      "false",
    );
    expect(
      within(textbox).getByText(/^Three things matter this week/),
    ).toBeVisible();
    expect(
      within(textbox)
        .getAllByRole("heading", { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(["Priorities", "Notes"]);

    const checkboxes = within(textbox).getAllByRole("checkbox");

    expect(
      checkboxes.map((checkbox) => checkbox.getAttribute("aria-label")),
    ).toEqual([
      "Send the revised estimate",
      "Draft the onboarding email sequence",
      "Review the pricing page copy with Maria",
    ]);
    expect(
      checkboxes.map((checkbox) => (checkbox as HTMLInputElement).checked),
    ).toEqual([true, false, false]);

    expect(
      within(textbox)
        .getByText(
          "If a task has been carried over twice, it either gets scheduled or dropped.",
        )
        .closest("blockquote"),
    ).not.toBeNull();

    const notes = textbox.querySelector("ul:not([data-type])");

    expect(notes).not.toBeNull();
    expect(
      within(notes as HTMLElement)
        .getAllByRole("listitem")
        .map((item) => item.textContent),
    ).toEqual([
      "Thursday standup moves to 11:00",
      "Ask about the new invoicing flow before the demo",
    ]);

    expect(screen.getByText("71 words")).toBeVisible();
    expect(screen.getByText("Created 14 Sep")).toBeVisible();
  });

  it("Bold оборачивает выделение в <strong> и отражает это в aria-pressed", async () => {
    const { editor, textbox } = await renderWorkspace();
    const bold = getTool("Bold");

    selectText(editor, INTRO_START);
    expect(bold).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(bold);

    await waitFor(() => {
      expect(bold).toHaveAttribute("aria-pressed", "true");
    });
    expect(
      Array.from(
        textbox.querySelectorAll("strong"),
        (node) => node.textContent,
      ),
    ).toEqual([INTRO_START]);

    fireEvent.click(bold);

    await waitFor(() => {
      expect(bold).toHaveAttribute("aria-pressed", "false");
    });
    expect(textbox.querySelector("strong")).toBeNull();
  });

  it("Italic, Underline и сочетание клавиш Mod-B", async () => {
    const { editor, textbox } = await renderWorkspace();

    selectText(editor, INTRO_START);
    fireEvent.click(getTool("Italic"));
    fireEvent.click(getTool("Underline"));

    await waitFor(() => {
      expect(getTool("Italic")).toHaveAttribute("aria-pressed", "true");
    });
    expect(getTool("Underline")).toHaveAttribute("aria-pressed", "true");
    expect(textbox.querySelector("em u, u em")?.textContent).toBe(INTRO_START);

    // В jsdom navigator.platform пуст, и ProseMirror читает Mod как Ctrl.
    fireEvent.keyDown(textbox, { key: "b", ctrlKey: true });

    await waitFor(() => {
      expect(getTool("Bold")).toHaveAttribute("aria-pressed", "true");
    });
    expect(textbox.querySelector("strong")?.textContent).toBe(INTRO_START);
  });

  it("«Paragraph» показывает тип блока и меняет абзац на Heading 2", async () => {
    const { editor, textbox } = await renderWorkspace();

    act(() => {
      editor.commands.setTextSelection(findTextPosition(editor, INTRO_START));
    });

    const trigger = getTool("Block type: Paragraph");

    // Фокус сначала на кнопку, как при переходе к ней с клавиатуры. Иначе
    // jsdom, у которого после прошлого теста фокус остался на документе,
    // шлёт окну blur, когда меню забирает фокус, и Radix закрывает меню.
    act(() => {
      trigger.focus();
    });
    fireEvent.keyDown(trigger, { key: "Enter" });

    const menu = await screen.findByRole("menu");

    expect(
      within(menu)
        .getAllByRole("menuitemradio")
        .map((item) => [item.textContent, item.getAttribute("aria-checked")]),
    ).toEqual([
      ["Paragraph", "true"],
      ["Heading 1", "false"],
      ["Heading 2", "false"],
      ["Heading 3", "false"],
    ]);

    fireEvent.click(
      within(menu).getByRole("menuitemradio", { name: "Heading 2" }),
    );

    await waitFor(() => {
      expect(
        within(textbox).getByRole("heading", {
          level: 2,
          name: /^Three things matter this week/,
        }),
      ).toBeInTheDocument();
    });
    expect(getTool("Block type: Heading 2")).toBeInTheDocument();
  });

  it("Bulleted list, Checklist и Quote переключают блок под курсором", async () => {
    const { editor, textbox } = await renderWorkspace();

    act(() => {
      editor.commands.setTextSelection(findTextPosition(editor, INTRO_START));
    });

    for (const name of ["Bulleted list", "Checklist", "Quote"]) {
      expect(getTool(name)).toHaveAttribute("aria-pressed", "false");
    }

    fireEvent.click(getTool("Quote"));

    await waitFor(() => {
      expect(getTool("Quote")).toHaveAttribute("aria-pressed", "true");
    });
    expect(
      within(textbox)
        .getByText(/^Three things/)
        .closest("blockquote"),
    ).not.toBeNull();

    fireEvent.click(getTool("Quote"));
    fireEvent.click(getTool("Bulleted list"));

    await waitFor(() => {
      expect(getTool("Bulleted list")).toHaveAttribute("aria-pressed", "true");
    });
    expect(
      within(textbox)
        .getByText(/^Three things/)
        .closest("li"),
    ).not.toBeNull();

    fireEvent.click(getTool("Checklist"));

    await waitFor(() => {
      expect(getTool("Checklist")).toHaveAttribute("aria-pressed", "true");
    });
    expect(getTool("Bulleted list")).toHaveAttribute("aria-pressed", "false");
    expect(
      within(textbox).getByRole("checkbox", { name: /^Three things/ }),
    ).not.toBeChecked();
  });

  it("пункт чек-листа отмечается кликом и сочетанием Mod-Enter", async () => {
    const { editor, textbox } = await renderWorkspace();
    const draft = within(textbox).getByRole("checkbox", {
      name: "Draft the onboarding email sequence",
    });

    fireEvent.click(draft);

    await waitFor(() => {
      expect(draft).toBeChecked();
    });
    expect(draft.closest("li")).toHaveAttribute("data-checked", "true");

    const review = within(textbox).getByRole("checkbox", {
      name: "Review the pricing page copy with Maria",
    });

    act(() => {
      editor.commands.setTextSelection(
        findTextPosition(editor, "Review the pricing"),
      );
    });
    fireEvent.keyDown(textbox, { key: "Enter", ctrlKey: true });

    await waitFor(() => {
      expect(review).toBeChecked();
    });

    fireEvent.keyDown(textbox, { key: "Enter", ctrlKey: true });

    await waitFor(() => {
      expect(review).not.toBeChecked();
    });
  });

  it("счётчик слов следует за текстом документа", async () => {
    const { editor } = await renderWorkspace();

    expect(screen.getByText("71 words")).toBeVisible();

    act(() => {
      editor.commands.insertContentAt(findTextPosition(editor, INTRO_START), {
        type: "text",
        text: "Really, truly: ",
      });
    });

    expect(await screen.findByText("73 words")).toBeVisible();

    act(() => {
      editor.commands.clearContent();
    });

    expect(await screen.findByText("0 words")).toBeVisible();
  });

  it("ссылка: javascript: отклоняется, https добавляется и снимается", async () => {
    const { editor, textbox } = await renderWorkspace();

    selectText(editor, INTRO_START);
    fireEvent.click(getTool("Link"));

    const dialog = await screen.findByRole("dialog", { name: "Link" });
    const input = within(dialog).getByRole("textbox", { name: "URL" });

    fireEvent.change(input, { target: { value: "javascript:alert(1)" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Apply" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Use a link that starts with http://, https:// or mailto:",
    );
    expect(input).toHaveAttribute("aria-invalid", "true");
    expect(textbox.querySelector("a")).toBeNull();

    // Расширение Link проверяет ту же схему: команда в обход поля тоже
    // не ставит такую ссылку.
    expect(editor.commands.setLink({ href: "javascript:alert(1)" })).toBe(
      false,
    );
    expect(textbox.querySelector("a")).toBeNull();

    fireEvent.change(input, { target: { value: "example.com/pricing" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    const link = textbox.querySelector("a");

    expect(link).toHaveAttribute("href", "https://example.com/pricing");
    expect(link).toHaveTextContent(INTRO_START);
    expect(getTool("Link")).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(getTool("Link"));

    const editDialog = await screen.findByRole("dialog", { name: "Link" });

    expect(
      within(editDialog).getByRole("textbox", { name: "URL" }),
    ).toHaveValue("https://example.com/pricing");

    fireEvent.click(
      within(editDialog).getByRole("button", { name: "Remove link" }),
    );

    await waitFor(() => {
      expect(textbox.querySelector("a")).toBeNull();
    });
    expect(getTool("Link")).toHaveAttribute("aria-pressed", "false");
  });

  it("панель — role=toolbar, фокус ходит стрелками (roving tabindex)", async () => {
    await renderWorkspace();

    const toolbar = getToolbar();
    const tools = within(toolbar).getAllByRole("button");

    expect(
      tools.map((tool) => tool.getAttribute("aria-label") ?? tool.textContent),
    ).toEqual([
      // Курсор нового редактора стоит в начале, в заголовке H1.
      "Block type: Heading 1",
      "Bold",
      "Italic",
      "Underline",
      "Bulleted list",
      "Checklist",
      "Quote",
      "Link",
    ]);

    const [first, second] = tools;

    act(() => {
      first?.focus();
    });
    fireEvent.keyDown(first as HTMLElement, { key: "ArrowRight" });

    await waitFor(() => {
      expect(second).toHaveFocus();
    });
    expect(second).toHaveAttribute("tabindex", "0");
    expect(first).toHaveAttribute("tabindex", "-1");

    fireEvent.keyDown(second as HTMLElement, { key: "End" });

    await waitFor(() => {
      expect(getTool("Link")).toHaveFocus();
    });

    fireEvent.keyDown(getTool("Link"), { key: "Home" });

    await waitFor(() => {
      expect(first).toHaveFocus();
    });
  });
});
