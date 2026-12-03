import {
  COLLABORATION_FRAGMENT_NAME,
  documentContentToYXmlFragment,
  documentContentValidationSchema,
} from "@shared/index";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { Editor } from "@tiptap/react";
import {
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import * as Y from "yjs";
import { getDocumentExtensions } from "../../extensions/extensions";
import { DocumentCommentBubble } from "./document-comment-bubble";
import { useDocumentCommentsContext } from "./document-comments-provider";

// The bubble reads only the editor and startThread off the comments
// context; the rest of the provider is document-comments-panel.test.tsx's.
vi.mock("./document-comments-provider", () => ({
  useDocumentCommentsContext: vi.fn(),
}));

const CONTENT = {
  type: "doc",
  content: [
    {
      type: "heading",
      attrs: { level: 1 },
      content: [{ type: "text", text: "Title" }],
    },
    {
      type: "paragraph",
      content: [{ type: "text", text: "The quick brown fox" }],
    },
  ],
};

// Past BubbleMenu's debounce of a non-empty selection (250 ms).
const SETTLE_MS = 400;

const cleanups: (() => void)[] = [];

// jsdom measures nothing: ProseMirror (scrolling to the selection) and the
// bubble's placement ask a Range for its rectangles.
beforeAll(() => {
  const emptyRect = (): DOMRect => new DOMRect(0, 0, 0, 0);
  const emptyRects = (): DOMRectList =>
    Object.assign([], { item: () => null }) as unknown as DOMRectList;

  Range.prototype.getBoundingClientRect = emptyRect;
  Range.prototype.getClientRects = emptyRects;
  document.elementFromPoint = (): Element | null => null;
});

afterEach(() => {
  cleanup();

  for (const run of cleanups.splice(0)) {
    run();
  }

  vi.mocked(useDocumentCommentsContext).mockReset();
});

const settle = async (): Promise<void> => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, SETTLE_MS);
    });
  });
};

// A real editor over a Y.Doc, so getCommentAnchor runs as on the page.
const createEditor = async (isEditable = true): Promise<Editor> => {
  const doc = new Y.Doc();
  const element = document.createElement("div");

  documentContentToYXmlFragment(
    documentContentValidationSchema.parse(CONTENT),
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
  document.body.append(element);

  const editor = new Editor({
    element,
    editable: isEditable,
    extensions: getDocumentExtensions("", {
      isEditable,
      collaboration: { document: doc, presence: null },
    }),
    editorProps: isEditable ? {} : { attributes: { tabindex: "0" } },
  });

  cleanups.push(() => {
    editor.destroy();
    element.remove();
  });
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

  return editor;
};

const findRange = (
  editor: Editor,
  text: string,
): { from: number; to: number } => {
  let found: { from: number; to: number } | null = null;

  editor.state.doc.descendants((node, position) => {
    const index = node.isText ? (node.text?.indexOf(text) ?? -1) : -1;

    if (found === null && index >= 0) {
      found = { from: position + index, to: position + index + text.length };
    }
  });

  if (found === null) {
    throw new Error(`no ${text}`);
  }

  return found;
};

const renderBubble = (
  editor: Editor | null,
): { startThread: Mock<() => void> } => {
  const startThread = vi.fn<() => void>();

  vi.mocked(useDocumentCommentsContext).mockReturnValue(
    editor === null
      ? null
      : ({ editor, startThread } as unknown as ReturnType<
          typeof useDocumentCommentsContext
        >),
  );
  render(<DocumentCommentBubble />);

  return { startThread };
};

const select = (editor: Editor, text: string): void => {
  act(() => {
    editor.chain().focus().setTextSelection(findRange(editor, text)).run();
  });
};

const queryBubble = (): HTMLElement | null => {
  return screen.queryByRole("button", { name: "Comment" });
};

describe("DocumentCommentBubble", () => {
  it("shows no button while the selection is empty", async () => {
    const editor = await createEditor();

    renderBubble(editor);
    act(() => {
      editor.chain().focus().setTextSelection(10).run();
    });
    await settle();

    expect(queryBubble()).toBeNull();
  });

  it("shows a Comment button above a text selection, out of the tab order", async () => {
    const editor = await createEditor();

    renderBubble(editor);
    select(editor, "quick brown");

    const button = await screen.findByRole("button", { name: "Comment" });

    expect(button.tagName).toBe("BUTTON");
    expect(button).toHaveAttribute("tabindex", "-1");
    expect(button).toHaveAttribute(
      "title",
      "Comment on the selected text (Ctrl/⌘+Alt+M)",
    );
  });

  it("shows no button for a selection in the document's title", async () => {
    const editor = await createEditor();

    renderBubble(editor);
    select(editor, "Title");
    await settle();

    expect(queryBubble()).toBeNull();
  });

  it("shows the button to a viewer too", async () => {
    const editor = await createEditor(false);

    renderBubble(editor);
    // ProseMirror's focus() skips a read-only view; a reader's click
    // focuses it (tabindex 0, as on the page).
    act(() => {
      editor.view.dom.focus();
      editor.commands.setTextSelection(findRange(editor, "quick brown"));
    });

    expect(
      await screen.findByRole("button", { name: "Comment" }),
    ).toBeInTheDocument();
  });

  it("waits for the mouse button to be released before showing", async () => {
    const editor = await createEditor();

    renderBubble(editor);
    fireEvent.mouseDown(editor.view.dom, { button: 0 });
    select(editor, "quick brown");
    await settle();

    expect(queryBubble()).toBeNull();

    fireEvent.mouseUp(editor.view.dom, { button: 0 });

    expect(
      await screen.findByRole("button", { name: "Comment" }),
    ).toBeInTheDocument();
  });

  it("shows again after a drag of the selected text, which sends no mouseup", async () => {
    const editor = await createEditor();

    renderBubble(editor);
    // A press on the selected text that turns into a native drag: dragstart
    // and dragend, then no mouseup.
    fireEvent.mouseDown(editor.view.dom, { button: 0 });
    fireEvent.dragStart(editor.view.dom);
    fireEvent.dragEnd(editor.view.dom);
    await settle();
    // Then a keyboard selection (Shift+arrows), with no click between.
    select(editor, "quick brown");

    expect(
      await screen.findByRole("button", { name: "Comment" }),
    ).toBeInTheDocument();
  });

  it("goes away when focus leaves the editor after a press on the bubble with no click", async () => {
    const editor = await createEditor();
    const outside = document.createElement("input");

    document.body.append(outside);
    cleanups.push(() => {
      outside.remove();
    });
    renderBubble(editor);
    select(editor, "quick brown");

    const button = await screen.findByRole("button", { name: "Comment" });

    // The plugin skips the first blur after a press on its element.
    fireEvent.mouseDown(button);
    act(() => {
      outside.focus();
    });

    await waitFor(() => {
      expect(queryBubble()).toBeNull();
    });
  });

  it("starts a thread on click, keeping the selection, and goes away", async () => {
    const editor = await createEditor();
    const { startThread } = renderBubble(editor);

    select(editor, "quick brown");

    const button = await screen.findByRole("button", { name: "Comment" });
    const selection = editor.state.selection;

    // A cancelled mousedown: the editor keeps its focus and selection.
    expect(fireEvent.mouseDown(button)).toBe(false);

    fireEvent.click(button);

    expect(startThread).toHaveBeenCalledTimes(1);
    expect(editor.state.selection.eq(selection)).toBe(true);
    await waitFor(() => {
      expect(queryBubble()).toBeNull();
    });
  });

  it("goes away when the editor loses focus", async () => {
    const editor = await createEditor();
    const outside = document.createElement("input");

    document.body.append(outside);
    cleanups.push(() => {
      outside.remove();
    });
    renderBubble(editor);
    select(editor, "quick brown");
    await screen.findByRole("button", { name: "Comment" });

    act(() => {
      outside.focus();
    });

    await waitFor(() => {
      expect(queryBubble()).toBeNull();
    });
  });

  it("asks nothing of an editor destroyed before its debounce fired", async () => {
    const editor = await createEditor();

    renderBubble(editor);
    select(editor, "quick brown");
    // A selection's update is debounced; the page goes away first.
    editor.destroy();
    await settle();

    expect(queryBubble()).toBeNull();
  });

  it("renders nothing without the comments context", async () => {
    const editor = await createEditor();

    renderBubble(null);
    select(editor, "quick brown");
    await settle();

    expect(queryBubble()).toBeNull();
  });
});
