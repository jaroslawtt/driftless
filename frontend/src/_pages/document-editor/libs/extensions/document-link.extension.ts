import { Link } from "@tiptap/extension-link";
import { getLinkHref } from "../helpers/helpers";

const LINK_TARGET = "_blank";
const LINK_REL = "noopener noreferrer nofollow";

// Tiptap's link, locked down for text that arrives as HTML (paste, content
// from elsewhere) as much as for the toolbar's field.
//
// - An href must pass both Tiptap's own check (which strips whitespace and
//   control characters before reading the scheme) and ours (http, https and
//   mailto only). A link that fails is not created: its text stays, plain.
// - The stored href is the parsed URL from getLinkHref, not the raw
//   attribute, so what is saved is what a browser would open.
// - target and rel are always ours. Pasted HTML cannot set rel="opener" or
//   drop noopener, which would let the opened page reach back into this tab.
// - class and title are dropped, from HTML and from JSON alike.
// - A click does not follow the link: clicking is how the caret gets in.
const DocumentLink = Link.extend({
  addAttributes() {
    const parentAttributes = this.parent?.() ?? {};

    return {
      ...parentAttributes,
      href: {
        default: null,
        parseHTML: (element: HTMLElement): string | null => {
          return getLinkHref(element.getAttribute("href") ?? "");
        },
      },
      target: {
        default: LINK_TARGET,
        parseHTML: (): string => LINK_TARGET,
        renderHTML: (): Record<string, string> => ({ target: LINK_TARGET }),
      },
      rel: {
        default: LINK_REL,
        parseHTML: (): string => LINK_REL,
        renderHTML: (): Record<string, string> => ({ rel: LINK_REL }),
      },
      // Neither is read from HTML nor written out: a pasted class such as
      // "fixed inset-0 opacity-0" would stretch an invisible link over the
      // whole page, and a title is text the author never sees.
      class: {
        default: null,
        parseHTML: (): null => null,
        renderHTML: (): Record<string, never> => ({}),
      },
      title: {
        default: null,
        parseHTML: (): null => null,
        renderHTML: (): Record<string, never> => ({}),
      },
    };
  },
}).configure({
  openOnClick: false,
  defaultProtocol: "https",
  HTMLAttributes: { target: LINK_TARGET, rel: LINK_REL },
  isAllowedUri: (url, context) => {
    return context.defaultValidate(url) && getLinkHref(url) !== null;
  },
});

export { DocumentLink };
