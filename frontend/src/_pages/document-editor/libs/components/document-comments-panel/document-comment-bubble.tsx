"use client";
import { type Editor } from "@tiptap/react";
import { BubbleMenu, type BubbleMenuProps } from "@tiptap/react/menus";
import { type FC, useCallback, useEffect, useMemo, useRef } from "react";
import { getCommentAnchor } from "../../helpers/get-comment-anchor.helper";
import { useDocumentCommentsContext } from "./document-comments-provider";
import { Icon } from "~/libs/components/components";

// What ends a press that started in the text. A drag of the selected text
// (dragstart, then drop or dragend), a cancelled pointer and the macOS
// Ctrl+click menu send no mouseup.
const RELEASE_EVENTS = [
  "mouseup",
  "dragend",
  "drop",
  "pointercancel",
  "contextmenu",
] as const;

// The meta key the bubble's plugin listens on ("show", "hide",
// "updatePosition").
const PLUGIN_KEY = "documentCommentBubble";

// Above the selection, below it when there is no room above, never over
// the selected text; kept inside the scroll area's edges, and placed again
// when that area scrolls (`scrollTarget`, window when there is none).
const FLOATING_OPTIONS = {
  placement: "top",
  offset: 8,
  flip: { fallbackPlacements: ["bottom"], padding: 8 },
  shift: { padding: 8 },
} satisfies BubbleMenuProps["options"];

type ShouldShow = NonNullable<BubbleMenuProps["shouldShow"]>;

type Properties = {
  // The workspace's scroll area, which the text scrolls in.
  scrollTarget?: HTMLElement | null;
};

// Whether the bubble belongs on screen: the editor (or the bubble itself)
// holds focus and the selection can carry a thread, the same predicate the
// top bar's Comment button reads. Nothing once the editor's view is gone:
// the plugin's debounce timer can still fire after an unmount.
const isShowable = (editor: Editor, element: HTMLElement): boolean => {
  if (editor.isDestroyed) {
    return false;
  }

  const hasFocus =
    editor.view.hasFocus() || element.contains(document.activeElement);

  return hasFocus && getCommentAnchor(editor) !== null;
};

const setBubble = (
  editor: Editor,
  state: "hide" | "show" | "updatePosition",
): void => {
  if (!editor.isDestroyed) {
    editor.view.dispatch(editor.state.tr.setMeta(PLUGIN_KEY, state));
  }
};

/**
 * A floating "Comment" button over a selection that can carry a thread: a
 * click starts the thread at once, as the top bar's Comment button and
 * Ctrl/Cmd-Alt-M do. For every role, a viewer included; nothing where the
 * comments context is null (a draft, Trash, a connection that ended for
 * good). It waits for the mouse button to be released, so a selection being
 * dragged does not flicker it, and goes away when the editor loses focus.
 * Keyboard users have the shortcut, so it stays out of the tab order.
 */
const DocumentCommentBubble: FC<Properties> = ({ scrollTarget = null }) => {
  const comments = useDocumentCommentsContext();
  const editor = comments?.editor ?? null;
  const isSelectingRef = useRef(false);
  const elementRef = useRef<HTMLDivElement>(null);

  // Stable: BubbleMenu sends its options to the plugin again whenever
  // `shouldShow` changes identity.
  const shouldShow = useCallback<ShouldShow>(({ editor: current, element }) => {
    return !isSelectingRef.current && isShowable(current, element);
  }, []);
  // Stable for the same reason.
  const options = useMemo(() => {
    return scrollTarget === null
      ? FLOATING_OPTIONS
      : { ...FLOATING_OPTIONS, scrollTarget };
  }, [scrollTarget]);

  useEffect(() => {
    if (editor === null) {
      return;
    }

    const recheck = (): void => {
      const element = elementRef.current;

      if (editor.isDestroyed || element === null) {
        return;
      }

      if (!isSelectingRef.current && isShowable(editor, element)) {
        // "show" places nothing while hidden, so the position follows it.
        setBubble(editor, "show");
        setBubble(editor, "updatePosition");
      } else {
        setBubble(editor, "hide");
      }
    };
    const onMouseDown = (event: MouseEvent): void => {
      if (
        !editor.isDestroyed &&
        event.button === 0 &&
        event.target instanceof Node &&
        editor.view.dom.contains(event.target)
      ) {
        isSelectingRef.current = true;
      }
    };
    // ProseMirror settles a pointer selection on mouseup; read it after.
    const onRelease = (): void => {
      if (isSelectingRef.current) {
        isSelectingRef.current = false;
        setTimeout(recheck, 0);
      }
    };
    // The plugin's own blur handling skips the first blur after a press on
    // the bubble; this one reads where focus went.
    const onBlur = (): void => {
      setTimeout(recheck, 0);
    };

    document.addEventListener("mousedown", onMouseDown, true);
    for (const name of RELEASE_EVENTS) {
      document.addEventListener(name, onRelease, true);
    }
    editor.on("blur", onBlur);

    return (): void => {
      document.removeEventListener("mousedown", onMouseDown, true);
      for (const name of RELEASE_EVENTS) {
        document.removeEventListener(name, onRelease, true);
      }
      editor.off("blur", onBlur);
    };
  }, [editor]);

  if (comments === null || editor === null) {
    return null;
  }

  return (
    <BubbleMenu
      ref={elementRef}
      editor={editor}
      pluginKey={PLUGIN_KEY}
      shouldShow={shouldShow}
      options={options}
      className="z-10"
    >
      <button
        type="button"
        tabIndex={-1}
        title="Comment on the selected text (Ctrl/⌘+Alt+M)"
        className="flex h-[30px] items-center gap-1.5 rounded-full border border-border bg-popover px-3 text-[13px] font-medium text-popover-foreground shadow-md transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
        onMouseDown={(event) => {
          // The selection is what the thread is made on: keep it.
          event.preventDefault();
        }}
        onClick={() => {
          comments.startThread();
          // Focus goes to the new thread's field, which the plugin's blur
          // handling would skip after this press.
          setBubble(editor, "hide");
        }}
      >
        <Icon name="message" className="size-[15px] text-foreground-600" />
        Comment
      </button>
    </BubbleMenu>
  );
};

export { DocumentCommentBubble };
