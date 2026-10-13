import {
  COLLABORATION_FRAGMENT_NAME,
  type CollaborationUser,
  documentContentToYXmlFragment,
} from "@shared/index";
import { Editor } from "@tiptap/react";
import {
  absolutePositionToRelativePosition,
  ySyncPluginKey,
} from "@tiptap/y-tiptap";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
} from "y-protocols/awareness";
import * as Y from "yjs";
import {
  dismissOpenCaretLabels,
  getCaretLabelPlacement,
  getScrollContentBox,
  getCollaborationSelectionAttributes,
  renderCollaborationCaret,
  writeCaretLabelPlacement,
} from "./document-collaboration-caret.extension";
import { getDocumentExtensions } from "./get-document-extensions";

// Курсоры других (тикет collaboration/04, ADR-0010, решение 14): имя и
// ключ цвета из присутствия, цвет — токены темы, не inline hex.

const SELF: CollaborationUser = {
  id: "self",
  name: "Ada Lovelace",
  color: "blue",
};

const cleanups: (() => void)[] = [];

// y-tiptap binds the Y.Doc a task after the view exists and redraws carets
// a task after presence changes (it batches bursts).
const nextTask = async (): Promise<void> => {
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
};

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup();
  }

  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("renderCollaborationCaret", () => {
  it("элемент с именем человека и классом по ключу цвета, без inline-цвета", () => {
    const caret = renderCollaborationCaret({
      id: "grace",
      name: "Grace Hopper",
      color: "#000000",
      presenceColor: "teal",
    });

    expect(caret.className).toBe("collaboration-caret");
    expect(caret.dataset["color"]).toBe("teal");
    expect(caret.getAttribute("style")).toBeNull();
    expect(caret).toHaveTextContent("Grace Hopper");
    // Inside the text box a named caret would be read into the text and
    // split words; who is here is the avatar list's job.
    expect(caret).toHaveAttribute("aria-hidden", "true");
    expect(caret).not.toHaveAttribute("role");
    expect(caret).not.toHaveAttribute("aria-label");
  });

  // collaboration-debt/03: where neither above nor below the line has room
  // (a one-line code block, a one-row table), a coloured tab stands in for
  // the label, and the name opens over the line only after the pointer has
  // rested on the tab, so it no longer covers the code or the cell for good.
  const renderTealCaret = (): {
    caret: HTMLElement;
    tab: HTMLElement;
    label: HTMLElement;
  } => {
    const caret = renderCollaborationCaret({
      name: "Grace Hopper",
      color: "#000000",
      presenceColor: "teal",
    });

    return {
      caret,
      tab: caret.querySelector<HTMLElement>(".collaboration-caret__tab")!,
      label: caret.querySelector<HTMLElement>(".collaboration-caret__label")!,
    };
  };

  it("язычок без текста рядом с подписью", () => {
    const { caret, tab } = renderTealCaret();

    expect(tab).toHaveTextContent("");
    expect(caret).toHaveTextContent("Grace Hopper");
    expect(caret).not.toHaveAttribute("data-label-open");
  });

  // PR #51 review: a pointer only crossing the 6px tab on its way into the
  // code must not open the name over the text.
  it("имя открывается, только когда указатель задержался на язычке 300 ms", () => {
    vi.useFakeTimers();
    const { caret, tab } = renderTealCaret();

    tab.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(299);

    expect(caret).not.toHaveAttribute("data-label-open");

    vi.advanceTimersByTime(1);

    expect(caret).toHaveAttribute("data-label-open");
  });

  it("указатель ушёл раньше 300 ms — имя не открывается", () => {
    vi.useFakeTimers();
    const { caret, tab } = renderTealCaret();

    tab.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(200);
    caret.dispatchEvent(new Event("pointerleave"));
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  it("уход с курсора закрывает имя и снимает закрытие по Escape", () => {
    vi.useFakeTimers();
    const { caret, tab } = renderTealCaret();

    tab.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(300);
    caret.dataset["labelDismissed"] = "";
    caret.dispatchEvent(new Event("pointerleave"));

    expect(caret).not.toHaveAttribute("data-label-open");
    // Dismissed with Escape, it opens again on the next hover.
    expect(caret).not.toHaveAttribute("data-label-dismissed");
  });

  // PR #51 review: a press on the opened name closes it before ProseMirror
  // reads the point under the pointer, so the click and a drag-select land
  // in the text beneath, not on the widget.
  it("нажатие на открытое имя закрывает его и не отменяет событие", () => {
    vi.useFakeTimers();
    const { caret, tab, label } = renderTealCaret();

    tab.dispatchEvent(new Event("pointerenter"));
    vi.advanceTimersByTime(300);

    const press = new Event("pointerdown", { bubbles: true, cancelable: true });

    label.dispatchEvent(press);

    expect(caret).toHaveAttribute("data-label-dismissed");
    expect(press.defaultPrevented).toBe(false);
  });

  it("dismissOpenCaretLabels закрывает только открытые подписи", () => {
    const root = document.createElement("div");
    const open = renderCollaborationCaret({
      name: "Grace Hopper",
      presenceColor: "teal",
    });
    const closed = renderCollaborationCaret({
      name: "Alan Turing",
      presenceColor: "red",
    });

    root.append(open, closed);
    open.dataset["labelOpen"] = "";
    dismissOpenCaretLabels(root);

    expect(open).toHaveAttribute("data-label-dismissed");
    expect(closed).not.toHaveAttribute("data-label-dismissed");
  });

  it("без ключа палитры — пустая скрытая метка, без имени", () => {
    const caret = renderCollaborationCaret({ name: "Grace", color: "red" });

    expect(caret).toHaveTextContent("");
    expect(caret).toHaveAttribute("aria-hidden", "true");
    expect(caret.dataset["color"]).toBeUndefined();
  });

  it("выделение — класс и ключ цвета", () => {
    expect(
      getCollaborationSelectionAttributes({
        name: "Grace",
        presenceColor: "pink",
      }),
    ).toEqual({
      nodeName: "span",
      class: "collaboration-selection",
      "data-color": "pink",
    });
    expect(getCollaborationSelectionAttributes({ name: "Grace" })).toEqual({});
  });
});

describe("DocumentCollaborationCaret в редакторе", () => {
  const createEditor = async (): Promise<{
    awareness: Awareness;
    editor: Editor;
  }> => {
    const doc = new Y.Doc();
    const awareness = new Awareness(doc);
    const element = document.createElement("div");

    documentContentToYXmlFragment(
      {
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "Hello world" }],
          },
        ],
      },
      doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
    );
    document.body.append(element);

    const editor = new Editor({
      element,
      extensions: getDocumentExtensions("", {
        isEditable: true,
        collaboration: { document: doc, presence: { awareness, user: SELF } },
      }),
    });

    cleanups.push(() => {
      editor.destroy();
      awareness.destroy();
      element.remove();
    });

    await nextTask();

    return { awareness, editor };
  };

  // Состояние другого человека, как его раздаёт комната: `user` от сервера,
  // курсор — относительные позиции Yjs.
  const addRemote = (
    { awareness, editor }: { awareness: Awareness; editor: Editor },
    state: Record<string, unknown>,
    { anchor, head }: { anchor: number; head: number },
  ): void => {
    const sync = ySyncPluginKey.getState(editor.state) as {
      binding: { mapping: Map<never, never> };
      type: Y.XmlFragment;
    };
    const remote = new Awareness(new Y.Doc());

    remote.setLocalState({
      ...state,
      cursor: {
        anchor: absolutePositionToRelativePosition(
          anchor,
          sync.type,
          sync.binding.mapping,
        ),
        head: absolutePositionToRelativePosition(
          head,
          sync.type,
          sync.binding.mapping,
        ),
      },
    });
    applyAwarenessUpdate(
      awareness,
      encodeAwarenessUpdate(remote, [remote.clientID]),
      "room",
    );
    remote.destroy();
  };

  it("курсор и выделение другого — с его именем и цветом; y-tiptap не предупреждает", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const setup = await createEditor();

    addRemote(
      setup,
      { user: { id: "grace", name: "Grace Hopper", color: "teal" } },
      { anchor: 1, head: 6 },
    );
    await nextTask();

    const root = setup.editor.view.dom;
    const caret = root.querySelector(".collaboration-caret");
    const selection = root.querySelector(".collaboration-selection");

    expect(caret).toHaveAttribute("data-color", "teal");
    expect(caret).toHaveTextContent("Grace Hopper");
    expect(selection).toHaveAttribute("data-color", "teal");
    expect(selection).toHaveTextContent("Hello");
    // Текст документа не изменился: курсор — декорация.
    expect(setup.editor.getText()).toBe("Hello world");
    expect(warn).not.toHaveBeenCalled();
  });

  // WCAG 1.4.13: a name that opened over the text on hover closes with
  // Escape without moving the pointer; the editor need not have focus.
  it("Escape на document закрывает открытое имя, другие клавиши — нет", async () => {
    const setup = await createEditor();

    addRemote(
      setup,
      { user: { id: "grace", name: "Grace Hopper", color: "teal" } },
      { anchor: 3, head: 3 },
    );
    await nextTask();

    const caret = setup.editor.view.dom.querySelector<HTMLElement>(
      ".collaboration-caret",
    );

    caret!.dataset["labelOpen"] = "";
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" }));

    expect(caret).not.toHaveAttribute("data-label-dismissed");

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));

    expect(caret).toHaveAttribute("data-label-dismissed");
  });

  // PR #51 review: destroy removes the very listener the editor added.
  it("destroy снимает тот самый слушатель Escape, который добавил редактор", async () => {
    const added = vi.spyOn(document, "addEventListener");
    const setup = await createEditor();
    const listener = added.mock.calls.find(
      ([type, , options]) => type === "keydown" && options === true,
    )?.[1];
    const removed = vi.spyOn(document, "removeEventListener");

    expect(listener).toBeTypeOf("function");

    setup.editor.destroy();

    expect(removed).toHaveBeenCalledWith("keydown", listener, true);
  });

  it("состояние без `user` от комнаты курсора не рисует; своё имя уходит в присутствие", async () => {
    const setup = await createEditor();

    addRemote(setup, { user: { name: "Someone" } }, { anchor: 1, head: 1 });
    await nextTask();

    expect(
      setup.editor.view.dom.querySelector(".collaboration-caret"),
    ).toBeNull();
    expect(setup.awareness.getLocalState()).toMatchObject({ user: SELF });
  });
});

// PR #44 review: the name label must not be cut off by a scroll container
// (a table's wrapper, a code block, the page) nor widen it.
describe("getCaretLabelPlacement", () => {
  const CONTAINER = { top: 100, bottom: 300, left: 0, right: 500 };
  const LABEL = { width: 80, height: 18 };
  const caretAt = (
    top: number,
    left: number,
  ): { top: number; bottom: number; left: number; right: number } => {
    return { top, bottom: top + 24, left, right: left + 2 };
  };

  it("над строкой, когда сверху есть место", () => {
    expect(
      getCaretLabelPlacement({
        caret: caretAt(200, 50),
        label: LABEL,
        container: CONTAINER,
      }),
    ).toEqual({ placement: "above", align: "start" });
  });

  it("под строкой на первой строке контейнера", () => {
    expect(
      getCaretLabelPlacement({
        caret: caretAt(105, 50),
        label: LABEL,
        container: CONTAINER,
      }).placement,
    ).toBe("below");
  });

  it("на самой строке, когда нет места ни сверху, ни снизу", () => {
    expect(
      getCaretLabelPlacement({
        caret: caretAt(105, 50),
        label: LABEL,
        container: { ...CONTAINER, bottom: 135 },
      }).placement,
    ).toBe("line");
  });

  it("у правого края подпись уходит влево от курсора", () => {
    expect(
      getCaretLabelPlacement({
        caret: caretAt(200, 460),
        label: LABEL,
        container: CONTAINER,
      }).align,
    ).toBe("end");
  });
});

// PR #44 re-review: placement is measured against the scroll content, so a
// scroll cannot change it, and an unchanged placement writes nothing.
describe("getScrollContentBox", () => {
  const container = (scrollTop: number, scrollLeft: number): HTMLElement => {
    return {
      getBoundingClientRect: () => ({
        top: 100,
        left: 50,
        bottom: 400,
        right: 690,
      }),
      clientTop: 0,
      clientLeft: 0,
      clientWidth: 640,
      clientHeight: 300,
      scrollTop,
      scrollLeft,
      firstElementChild: {
        getBoundingClientRect: () => ({ width: 900, height: 1200 }),
      },
    } as unknown as HTMLElement;
  };

  it("одна и та же коробка содержимого при любой прокрутке", () => {
    // The caret moves on screen with the scroll; the content box with it.
    const still = getScrollContentBox(container(0, 0));
    const scrolled = getScrollContentBox(container(200, 120));

    expect(still).toEqual({ top: 100, left: 50, bottom: 1300, right: 950 });
    expect(scrolled).toEqual({
      top: -100,
      left: -70,
      bottom: 1100,
      right: 830,
    });
  });
});

describe("writeCaretLabelPlacement", () => {
  it("пишет атрибуты только когда место изменилось", () => {
    const caret = document.createElement("span");
    const observer = new MutationObserver(() => undefined);

    observer.observe(caret, { attributes: true });
    writeCaretLabelPlacement(caret, { placement: "below", align: "end" });

    expect(observer.takeRecords()).toHaveLength(2);

    writeCaretLabelPlacement(caret, { placement: "below", align: "end" });

    expect(observer.takeRecords()).toHaveLength(0);

    writeCaretLabelPlacement(caret, { placement: "above", align: "end" });

    expect(observer.takeRecords()).toHaveLength(1);
    expect(caret.dataset["placement"]).toBe("above");
    observer.disconnect();
  });
});
