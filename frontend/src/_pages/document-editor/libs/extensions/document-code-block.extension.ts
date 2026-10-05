import { CODE_BLOCK_LANGUAGES, type CodeBlockLanguage } from "@shared/index";
import { CodeBlockLowlight } from "@tiptap/extension-code-block-lowlight";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { AttrStep } from "@tiptap/pm/transform";
import { combineTransactionSteps, ReactNodeViewRenderer } from "@tiptap/react";
import { type LanguageFn } from "highlight.js";
import bash from "highlight.js/lib/languages/bash";
import css from "highlight.js/lib/languages/css";
import diff from "highlight.js/lib/languages/diff";
import go from "highlight.js/lib/languages/go";
import java from "highlight.js/lib/languages/java";
import javascript from "highlight.js/lib/languages/javascript";
import json from "highlight.js/lib/languages/json";
import markdown from "highlight.js/lib/languages/markdown";
import plaintext from "highlight.js/lib/languages/plaintext";
import python from "highlight.js/lib/languages/python";
import rust from "highlight.js/lib/languages/rust";
import sql from "highlight.js/lib/languages/sql";
import typescript from "highlight.js/lib/languages/typescript";
import xml from "highlight.js/lib/languages/xml";
import yaml from "highlight.js/lib/languages/yaml";
import { createLowlight } from "lowlight";
import { CodeBlockView } from "../components/code-block-view/code-block-view";
import { CODE_BLOCK_LANGUAGE_SHORTCUT } from "../constants/constants";
import { getCodeBlockLanguage } from "../helpers/helpers";

const DEFAULT_LANGUAGE = CODE_BLOCK_LANGUAGES[0];

const LANGUAGE_CLASS_PREFIX = "language-";

// One grammar per language the documents API accepts, and no other
// (ADR-0009, decision 5): no lowlight `common` or `all`, so no language is
// guessed and the bundle carries fifteen grammars. The satisfies clause
// fails to compile when CODE_BLOCK_LANGUAGES gains a language without a
// grammar. highlight.js has no "html" grammar: HTML is its xml one.
// "plaintext" is registered too: an unregistered language would send the
// plugin to highlightAuto, which guesses.
const lowlight = createLowlight({
  plaintext,
  bash,
  css,
  diff,
  go,
  html: xml,
  java,
  javascript,
  json,
  markdown,
  python,
  rust,
  sql,
  typescript,
  yaml,
} satisfies Record<CodeBlockLanguage, LanguageFn>);

// The language class of a pasted <pre><code class="language-…">, on the
// code element as Tiptap writes it or on the pre as some sites do.
const getLanguageClass = (element: HTMLElement): string | null => {
  const classNames = [
    ...(element.firstElementChild?.classList ?? []),
    ...element.classList,
  ];
  const className = classNames.find((name) => {
    return name.startsWith(LANGUAGE_CLASS_PREFIX);
  });

  return className === undefined
    ? null
    : className.slice(LANGUAGE_CLASS_PREFIX.length);
};

const normalizeLanguagePluginKey = new PluginKey("documentCodeBlockLanguage");

// Where the transactions changed the document, in the new document's
// positions: the range each step replaced, carried through the steps after
// it. An attribute step (setNodeAttribute) replaces nothing, so its node's
// position is taken instead.
const getChangedRanges = (
  oldDocument: Parameters<typeof combineTransactionSteps>[0],
  transactions: readonly Transaction[],
): { from: number; to: number }[] => {
  const transform = combineTransactionSteps(oldDocument, [...transactions]);
  const ranges: { from: number; to: number }[] = [];

  transform.steps.forEach((step, index) => {
    const after = transform.mapping.slice(index + 1);
    const add = (from: number, to: number): void => {
      ranges.push({ from: after.map(from, -1), to: after.map(to, 1) });
    };

    step.getMap().forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      add(newStart, newEnd);
    });

    if (step instanceof AttrStep) {
      add(step.pos, step.pos + 1);
    }
  });

  return ranges;
};

// Events inside the strip above the code (the language picker) belong to
// the picker, not to ProseMirror, which would otherwise select the block
// on a press there.
const isInCodeBlockToolbar = (target: EventTarget | null): boolean => {
  return (
    target instanceof Element &&
    target.closest("[data-code-block-toolbar]") !== null
  );
};

// Tiptap's code block with lowlight's highlighting (ADR-0009, decisions 1,
// 3 and 5), its language kept to the closed list. Tiptap keeps whatever
// language it is given: <pre><code class="language-cobol"> from a paste,
// "```cobol " typed, VS Code's own mode name on a paste from it, or
// setCodeBlock({ language }) — and the next save of that document would
// be a 422. Here parseHTML reads a language only through
// getCodeBlockLanguage, and after every change each code block the change
// touched has its language brought to the list the same way (anything else
// is plaintext), like
// DocumentOrderedList's start. The default is "plaintext", not null: the
// editor never holds a language the documents API would store differently.
//
// The node view (CodeBlockView) adds the language strip above the code;
// its text sits in a span inside <code>, which StaticDocumentContent
// reproduces. getHTML() and the clipboard keep Tiptap's own
// <pre><code class="language-…">.
const DocumentCodeBlock = CodeBlockLowlight.extend({
  addAttributes() {
    return {
      language: {
        default: DEFAULT_LANGUAGE,
        parseHTML: (element: HTMLElement): CodeBlockLanguage => {
          return getCodeBlockLanguage(getLanguageClass(element));
        },
        rendered: false,
      },
    };
  },

  addNodeView() {
    return ReactNodeViewRenderer(CodeBlockView, {
      className: "document-code-block",
      contentDOMElementTag: "span",
      stopEvent: ({ event }) => isInCodeBlockToolbar(event.target),
    });
  },

  // Alt+F10 in a code block's text moves focus to its language picker, the
  // one keyboard way there besides Tab (a picker takes Tab only while the
  // caret is in its block, see CodeBlockView). Escape or a choice brings
  // focus back to the code.
  addKeyboardShortcuts() {
    return {
      ...this.parent?.(),
      [CODE_BLOCK_LANGUAGE_SHORTCUT.key]: ({ editor }): boolean => {
        const { $from } = editor.state.selection;

        if ($from.parent.type !== this.type) {
          return false;
        }

        const block = editor.view.nodeDOM($from.before());
        const picker =
          block instanceof HTMLElement
            ? block.querySelector<HTMLElement>(
                "[data-code-block-toolbar] [role='combobox']",
              )
            : null;

        picker?.focus();

        return picker !== null;
      },
    };
  },

  addProseMirrorPlugins() {
    const parentPlugins = this.parent?.() ?? [];
    const codeBlockType = this.type;

    return [
      ...parentPlugins,
      new Plugin({
        key: normalizeLanguagePluginKey,
        appendTransaction: (
          transactions,
          oldState,
          newState,
        ): null | Transaction => {
          if (!transactions.some((transaction) => transaction.docChanged)) {
            return null;
          }

          const { tr } = newState;
          const { doc } = newState;

          // Only the code blocks the changes touched: typing in a long
          // document does not walk all of it.
          for (const { from, to } of getChangedRanges(
            oldState.doc,
            transactions,
          )) {
            doc.nodesBetween(
              Math.max(0, Math.min(from, doc.content.size)),
              Math.max(0, Math.min(to, doc.content.size)),
              (node, position) => {
                if (node.type === codeBlockType) {
                  const language: unknown = node.attrs["language"];
                  const normalized = getCodeBlockLanguage(language);

                  if (normalized !== language) {
                    tr.setNodeAttribute(position, "language", normalized);
                  }
                }

                // No block sits inside a line of text.
                return !node.isTextblock;
              },
            );
          }

          return tr.docChanged ? tr : null;
        },
      }),
    ];
  },
}).configure({
  lowlight,
  defaultLanguage: DEFAULT_LANGUAGE,
});

export { DocumentCodeBlock };
