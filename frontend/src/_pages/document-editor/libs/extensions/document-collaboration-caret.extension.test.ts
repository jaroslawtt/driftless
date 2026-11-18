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
  createCaretLabelHover,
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
  avatarVersion: null,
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

// PR #51 review: nothing of the caret takes the pointer, so a click or a
// drag-select on the tab or the opened name lands in the text beneath (the
// browser showed that a press on either reached no text at all). Whether
// the pointer is on a tab or an opened name is worked out from their boxes.
describe("createCaretLabelHover", () => {
  const TAB = { left: 100, right: 106, top: 50, bottom: 56 };
  const LABEL = { left: 99, right: 190, top: 50, bottom: 68 };
  const ON_TAB = { x: 103, y: 53 };
  const ON_LABEL = { x: 160, y: 60 };
  const ON_TEXT = { x: 300, y: 60 };

  const setUp = (
    placement = "line",
  ): {
    caret: HTMLElement;
    hover: ReturnType<typeof createCaretLabelHover>;
    root: HTMLElement;
  } => {
    const root = document.createElement("div");
    const caret = renderCollaborationCaret({
      name: "Grace Hopper",
      presenceColor: "teal",
    });
    const box = (rect: typeof TAB) => (): DOMRect =>
      ({
        ...rect,
        width: 0,
        height: 0,
        x: 0,
        y: 0,
        toJSON: () => rect,
      }) as DOMRect;

    caret.dataset["placement"] = placement;
    caret.querySelector<HTMLElement>(
      ".collaboration-caret__tab",
    )!.getBoundingClientRect = box(TAB);
    caret.querySelector<HTMLElement>(
      ".collaboration-caret__label",
    )!.getBoundingClientRect = box(LABEL);
    root.append(caret);
    vi.useFakeTimers();

    const hover = createCaretLabelHover(root);

    cleanups.push(() => {
      hover.destroy();
    });

    return { caret, hover, root };
  };

  it("имя открывается, только когда указатель задержался на язычке 300 ms", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    vi.advanceTimersByTime(299);
    hover.move(ON_TAB);

    expect(caret).not.toHaveAttribute("data-label-open");

    vi.advanceTimersByTime(1);

    expect(caret).toHaveAttribute("data-label-open");
  });

  it("указатель пересёк язычок по дороге в текст — имя не открывается", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    vi.advanceTimersByTime(100);
    hover.move(ON_TEXT);
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  it("открытое имя держится, пока указатель на нём; уход закрывает и снимает Escape", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    vi.advanceTimersByTime(300);
    hover.move(ON_LABEL);

    expect(caret).toHaveAttribute("data-label-open");

    caret.dataset["labelDismissed"] = "";
    hover.move(ON_TEXT);

    expect(caret).not.toHaveAttribute("data-label-open");
    expect(caret).not.toHaveAttribute("data-label-dismissed");
  });

  it("над закрытым именем указатель не держит курсор: имя без открытия не ловит наведение", () => {
    const { caret, hover } = setUp();

    hover.move(ON_LABEL);
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  it("уход указателя из редактора закрывает имя и отменяет ожидание", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    vi.advanceTimersByTime(300);
    hover.leave();

    expect(caret).not.toHaveAttribute("data-label-open");

    hover.move(ON_TAB);
    hover.leave();
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  it("курсор не на месте «line» — язычка нет, имя не открывается", () => {
    const { caret, hover } = setUp("above");

    hover.move(ON_TAB);
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  // PR #51 re-review: a press or Escape during the delay cancels it, so a
  // click on the tab does not open the name over the caret just placed.
  it("dismiss во время ожидания отменяет открытие", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    vi.advanceTimersByTime(100);
    hover.dismiss();
    vi.advanceTimersByTime(1000);
    hover.move(ON_TAB);
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  // PR #51 re-review: the name opens only for the caret still hovered,
  // still in the document and still without room above or below.
  it("курсор сменил место за время ожидания — имя не открывается", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    vi.advanceTimersByTime(100);
    caret.dataset["placement"] = "above";
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  it("курсор убран из документа за время ожидания — имя не открывается", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    vi.advanceTimersByTime(100);
    caret.remove();
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  // PR #51 re-review: an opened name lying over another caret's tab keeps
  // its own caret hovered instead of handing the hover to the other one.
  it("открытое имя над чужим язычком остаётся открытым", () => {
    const { caret, hover, root } = setUp();
    const other = renderCollaborationCaret({
      name: "Alan Turing",
      presenceColor: "red",
    });
    const otherTab = other.querySelector<HTMLElement>(
      ".collaboration-caret__tab",
    )!;

    other.dataset["placement"] = "line";
    // Under Grace's label, and first in the document.
    otherTab.getBoundingClientRect = (): DOMRect =>
      ({ left: 150, right: 156, top: 55, bottom: 61 }) as DOMRect;
    root.prepend(other);

    hover.move(ON_TAB);
    vi.advanceTimersByTime(300);
    hover.move({ x: 153, y: 58 });
    vi.advanceTimersByTime(1000);

    expect(caret).toHaveAttribute("data-label-open");
    expect(other).not.toHaveAttribute("data-label-open");
  });

  it("destroy отменяет ожидающее открытие", () => {
    const { caret, hover } = setUp();

    hover.move(ON_TAB);
    hover.destroy();
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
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
      {
        user: {
          id: "grace",
          name: "Grace Hopper",
          color: "teal",
          avatarVersion: null,
        },
      },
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
      {
        user: {
          id: "grace",
          name: "Grace Hopper",
          color: "teal",
          avatarVersion: null,
        },
      },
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

  // PR #51 review: a press closes an opened name and goes on to the text
  // untouched, so ProseMirror places the caret or starts the selection.
  it("нажатие в редакторе закрывает открытое имя и не отменяет событие", async () => {
    const setup = await createEditor();

    addRemote(
      setup,
      {
        user: {
          id: "grace",
          name: "Grace Hopper",
          color: "teal",
          avatarVersion: null,
        },
      },
      { anchor: 3, head: 3 },
    );
    await nextTask();

    const caret = setup.editor.view.dom.querySelector<HTMLElement>(
      ".collaboration-caret",
    );
    const press = new Event("pointerdown", { bubbles: true, cancelable: true });

    caret!.dataset["labelOpen"] = "";
    setup.editor.view.dom.querySelector("p")!.dispatchEvent(press);

    expect(caret).toHaveAttribute("data-label-dismissed");
    expect(press.defaultPrevented).toBe(false);
  });

  // PR #51 re-review: a press or Escape while the pointer rests on the tab
  // cancels the pending open, not only an opened name.
  const hoverTabInEditor = async (): Promise<{
    caret: HTMLElement;
    root: HTMLElement;
  }> => {
    const setup = await createEditor();

    addRemote(
      setup,
      {
        user: {
          id: "grace",
          name: "Grace Hopper",
          color: "teal",
          avatarVersion: null,
        },
      },
      { anchor: 3, head: 3 },
    );
    await nextTask();

    const root = setup.editor.view.dom;
    const caret = root.querySelector<HTMLElement>(".collaboration-caret")!;

    caret.dataset["placement"] = "line";
    caret.querySelector<HTMLElement>(
      ".collaboration-caret__tab",
    )!.getBoundingClientRect = (): DOMRect =>
      ({ left: 100, right: 106, top: 50, bottom: 56 }) as DOMRect;
    vi.useFakeTimers();
    root.dispatchEvent(
      new MouseEvent("pointermove", { clientX: 103, clientY: 53 }),
    );
    vi.advanceTimersByTime(100);

    return { caret, root };
  };

  it("нажатие во время ожидания отменяет открытие имени", async () => {
    const { caret, root } = await hoverTabInEditor();

    root
      .querySelector("p")!
      .dispatchEvent(new Event("pointerdown", { bubbles: true }));
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  it("Escape во время ожидания отменяет открытие имени", async () => {
    const { caret } = await hoverTabInEditor();

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    vi.advanceTimersByTime(1000);

    expect(caret).not.toHaveAttribute("data-label-open");
  });

  // PR #51 re-review: destroy removes the pointer listeners it added to the
  // editor, by reference.
  it("destroy снимает с редактора те самые слушатели указателя", async () => {
    const added = vi.spyOn(EventTarget.prototype, "addEventListener");
    const setup = await createEditor();
    const root = setup.editor.view.dom;
    const ours = added.mock.calls.filter(
      ([type], index) =>
        added.mock.contexts[index] === root &&
        ["pointermove", "pointerleave", "pointerdown"].includes(type),
    );
    const removed = vi.spyOn(EventTarget.prototype, "removeEventListener");

    expect(ours.map(([type]) => type).sort()).toEqual([
      "pointerdown",
      "pointerleave",
      "pointermove",
    ]);

    setup.editor.destroy();

    for (const [type, listener, options] of ours) {
      const index = removed.mock.calls.findIndex(
        ([removedType, removedListener]) =>
          removedType === type && removedListener === listener,
      );

      expect(index).toBeGreaterThanOrEqual(0);
      expect(removed.mock.contexts[index]).toBe(root);
      expect(removed.mock.calls[index]?.[2]).toEqual(options);
    }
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
