import {
  type HighlightColor,
  TEXT_ALIGNMENTS,
  type TextAlignment,
} from "@shared/index";
import { type Editor, useEditorState } from "@tiptap/react";
import { Toolbar } from "radix-ui";
import { type FC, type ReactNode } from "react";
import { BLOCK_TYPES, TOOLBAR_TOOL_CLASS } from "../../constants/constants";
import { isHighlightColor, isInDocumentTitle } from "../../helpers/helpers";
import { type BlockType } from "../../types/types";
import { BlockTypeMenu } from "../block-type-menu/block-type-menu";
import { HighlightMenu } from "../highlight-menu/highlight-menu";
import { InsertMenu } from "../insert-menu/insert-menu";
import { LinkPopover } from "../link-popover/link-popover";
import { Icon } from "~/libs/components/components";
import { Button } from "~/libs/components/ui/ui";
import { cn } from "~/libs/helpers/helpers";

type Properties = {
  // The editor the controls act on, or null while there is none to act on:
  // until the editor mounts on the client (immediatelyRender: false), and
  // while a new document is still blank (DocumentWorkspace).
  editor: Editor | null;
  // A blank new document: the toolbar is drawn grey, as in the design,
  // until there is text to format. WCAG sets no contrast minimum for an
  // inactive control, and aria-disabled says it is one. Not set before
  // mount, so an existing document's toolbar does not flash grey.
  isInert: boolean;
};

type ToolbarState = {
  blockType: BlockType;
  // Names of the marks and nodes under the caret. An array, not a Set: the
  // selector result is compared by deep equality, which sees no entries in a
  // Set and would never re-render.
  active: string[];
  linkHref: string | null;
  // The caret is in the document's title, where no block is inserted.
  isInTitle: boolean;
  highlightColor: HighlightColor | null;
  // The alignment of the blocks under the selection; null when they differ.
  textAlign: TextAlignment | null;
};

const LETTER_TOOL_CLASS = cn(TOOLBAR_TOOL_CLASS, "w-[30px] px-0 text-[13px]");
const ICON_TOOL_CLASS = cn(TOOLBAR_TOOL_CLASS, "w-[30px] px-0");

// Each toggle names the Tiptap mark or node it reflects, so aria-pressed is
// read off the editor rather than kept in React state.
const MARK_TOOLS = [
  {
    label: "Bold",
    name: "bold",
    letter: "B",
    className: "font-bold",
    toggle: (editor: Editor): boolean =>
      editor.chain().focus().toggleBold().run(),
  },
  {
    label: "Italic",
    name: "italic",
    letter: "I",
    className: "font-normal italic",
    toggle: (editor: Editor): boolean =>
      editor.chain().focus().toggleItalic().run(),
  },
  {
    label: "Underline",
    name: "underline",
    letter: "U",
    className: "font-normal underline",
    toggle: (editor: Editor): boolean =>
      editor.chain().focus().toggleUnderline().run(),
  },
] as const;

const BLOCK_TOOLS = [
  {
    label: "Bulleted list",
    name: "bulletList",
    icon: "bulletedList",
    hint: null,
    toggle: (editor: Editor): boolean =>
      editor.chain().focus().toggleBulletList().run(),
  },
  {
    label: "Checklist",
    name: "taskList",
    icon: "checklist",
    // The one shortcut the toolbar cannot show by itself (ChecklistItem).
    hint: "Ctrl+Enter (⌘+Enter on a Mac) ticks the checklist item under the caret",
    toggle: (editor: Editor): boolean =>
      editor.chain().focus().toggleTaskList().run(),
  },
  {
    label: "Quote",
    name: "blockquote",
    icon: "quote",
    hint: null,
    toggle: (editor: Editor): boolean =>
      editor.chain().focus().toggleBlockquote().run(),
  },
] as const;

// Left is the default alignment: it removes textAlign rather than writing
// "left", so the editor holds what the documents API stores (ADR-0009).
const ALIGN_TOOLS = [
  {
    label: "Align left",
    value: "left",
    icon: "alignLeft",
    apply: (editor: Editor): boolean =>
      editor.chain().focus().unsetTextAlign().run(),
  },
  {
    label: "Align center",
    value: "center",
    icon: "alignCenter",
    apply: (editor: Editor): boolean =>
      editor.chain().focus().setTextAlign("center").run(),
  },
  {
    label: "Align right",
    value: "right",
    icon: "alignRight",
    apply: (editor: Editor): boolean =>
      editor.chain().focus().setTextAlign("right").run(),
  },
] as const satisfies readonly {
  label: string;
  value: TextAlignment;
  icon: string;
  apply: (editor: Editor) => boolean;
}[];

const TOGGLE_NAMES = [
  ...MARK_TOOLS.map(({ name }) => name),
  ...BLOCK_TOOLS.map(({ name }) => name),
  "link",
  "highlight",
];

// A block with no textAlign (null, as TextAlign writes the default) is
// aligned left, like one that says "left".
const getTextAlign = (editor: Editor): TextAlignment | null => {
  const current = TEXT_ALIGNMENTS.find((value) => {
    return value === "left"
      ? editor.isActive({ textAlign: "left" }) ||
          editor.isActive({ textAlign: null })
      : editor.isActive({ textAlign: value });
  });

  return current ?? null;
};

const getBlockType = (editor: Editor): BlockType => {
  const current = BLOCK_TYPES.find(({ level }) => {
    return level === null
      ? editor.isActive("paragraph")
      : editor.isActive("heading", { level });
  });

  return current?.value ?? "paragraph";
};

const getToolbarState = (editor: Editor): ToolbarState => {
  const href: unknown = editor.getAttributes("link")["href"];
  const active = TOGGLE_NAMES.filter((name) => editor.isActive(name));
  const color: unknown = editor.getAttributes("highlight")["color"];

  return {
    blockType: getBlockType(editor),
    active,
    linkHref: typeof href === "string" ? href : null,
    isInTitle: isInDocumentTitle(editor.state.doc, editor.state.selection.from),
    highlightColor:
      active.includes("highlight") && isHighlightColor(color) ? color : null,
    textAlign: getTextAlign(editor),
  };
};

type ToggleProperties = {
  label: string;
  // A tooltip, and so the button's accessible description; null for none.
  hint: string | null;
  isPressed: boolean;
  isDisabled: boolean;
  className: string;
  onPress: () => void;
  children: ReactNode;
};

const ToolbarToggle: FC<ToggleProperties> = ({
  label,
  hint,
  isPressed,
  isDisabled,
  className,
  onPress,
  children,
}) => {
  return (
    <Toolbar.Button asChild>
      <Button
        type="button"
        variant="ghost"
        aria-label={label}
        title={hint ?? undefined}
        aria-pressed={isPressed}
        aria-disabled={isDisabled ? "true" : undefined}
        className={className}
        onClick={isDisabled ? undefined : onPress}
      >
        {children}
      </Button>
    </Toolbar.Button>
  );
};

const ToolbarDivider: FC = () => {
  return <span aria-hidden="true" className="mx-1.5 h-[18px] w-px bg-border" />;
};

// The formatting controls over the document. Each toggle's aria-pressed
// follows the formatting under the caret. One toolbar tab stop: arrow keys,
// Home and End move between the controls (Radix Toolbar's roving tabindex).
// Without an editor the controls are drawn but marked unavailable.
const FormattingToolbar: FC<Properties> = ({ editor, isInert }) => {
  // The selector reads the `editor` prop, not the snapshot's: when the editor
  // appears after mount, Tiptap's snapshot still holds null until the first
  // transaction, and the toolbar would show defaults (Paragraph, nothing
  // pressed) over a caret in the title. The inline selector is re-run on
  // every render and on every transaction.
  const state = useEditorState({
    editor,
    selector: () => {
      return editor === null ? null : getToolbarState(editor);
    },
  });
  const isDisabled = editor === null;
  const isActive = (name: string): boolean =>
    state?.active.includes(name) ?? false;

  return (
    <Toolbar.Root
      aria-label="Formatting"
      className={cn(
        "flex h-11 shrink-0 items-center gap-0.5 border-b border-muted px-5",
        isInert && "[&_button]:text-foreground-400",
      )}
    >
      <BlockTypeMenu
        editor={editor}
        blockType={state?.blockType ?? "paragraph"}
      />
      <ToolbarDivider />
      {MARK_TOOLS.map(({ label, name, letter, className, toggle }) => (
        <ToolbarToggle
          key={name}
          label={label}
          hint={null}
          isPressed={isActive(name)}
          isDisabled={isDisabled}
          className={cn(LETTER_TOOL_CLASS, className)}
          onPress={() => {
            if (editor !== null) {
              toggle(editor);
            }
          }}
        >
          {letter}
        </ToolbarToggle>
      ))}
      <HighlightMenu
        editor={editor}
        color={state?.highlightColor ?? null}
        className={ICON_TOOL_CLASS}
      />
      <ToolbarDivider />
      {BLOCK_TOOLS.map(({ label, name, icon, hint, toggle }) => (
        <ToolbarToggle
          key={name}
          label={label}
          hint={hint}
          isPressed={isActive(name)}
          isDisabled={isDisabled}
          className={ICON_TOOL_CLASS}
          onPress={() => {
            if (editor !== null) {
              toggle(editor);
            }
          }}
        >
          <Icon name={icon} className="size-[15px]" />
        </ToolbarToggle>
      ))}
      <LinkPopover
        editor={editor}
        href={state?.linkHref ?? null}
        isActive={isActive("link")}
        className={ICON_TOOL_CLASS}
      />
      <ToolbarDivider />
      {ALIGN_TOOLS.map(({ label, value, icon, apply }) => (
        <ToolbarToggle
          key={value}
          label={label}
          hint={null}
          isPressed={state?.textAlign === value}
          isDisabled={isDisabled}
          className={ICON_TOOL_CLASS}
          onPress={() => {
            if (editor !== null) {
              apply(editor);
            }
          }}
        >
          <Icon name={icon} className="size-[15px]" />
        </ToolbarToggle>
      ))}
      <ToolbarDivider />
      <InsertMenu editor={editor} isInTitle={state?.isInTitle ?? false} />
    </Toolbar.Root>
  );
};

export { FormattingToolbar };
