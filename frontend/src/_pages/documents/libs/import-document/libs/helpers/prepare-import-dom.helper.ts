import {
  cleanFileName,
  DocumentValidationRule,
  getLinkHref,
} from "@shared/index";
import {
  PLACEHOLDER_END,
  PLACEHOLDER_START,
} from "../constants/import-placeholder.constant";
import { type ImportAttachmentKind } from "../types/types";

// A picture or file found in the text, before its placeholder is in the
// Y.Doc. `index` is the number the placeholder's sentinel carries.
type PreparedAttachment = {
  alt: string;
  bytes: null | Uint8Array;
  contentType: null | string;
  kind: ImportAttachmentKind;
  name: string;
  path: null | string;
};

type PrepareCounts = {
  filesNotImported: number;
  headingsLeveled: number;
  imagesNotImported: number;
  unknownBlocks: number;
  unsupportedLinks: number;
  webImagesAsLinks: number;
};

type PrepareOptions = {
  // The files of the archive the text came from, by normalized path
  // (ticket 07); empty for a lone file.
  assets: ReadonlyMap<string, Uint8Array>;
  // The directory of the text inside the archive, "" for the root.
  baseDirectory: string;
};

type PrepareResult = {
  attachments: PreparedAttachment[];
  counts: PrepareCounts;
};

const IMAGE_TYPES: ReadonlySet<string> = new Set([
  "image/gif",
  "image/jpeg",
  "image/png",
  "image/webp",
]);

const SCHEME_PATTERN = /^[a-z][a-z\d+.-]*:/i;
// eslint-disable-next-line no-control-regex -- matching them is the point
const CONTROL_OR_SPACE = /[\u0000-\u0020]/g;
const DATA_URI_PATTERN = /^data:([^;,]*)((?:;[^;,]*)*),([\s\S]*)$/i;
const TASK_ITEM_BLOCK = "p, h1, h2, h3, h4, h5, h6, li, td, th, blockquote";
const ALERT_PATTERN =
  /^\s*\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\][ \t]*(?:\r?\n|$)/i;
const INERT_SELECTOR = "script, style, noscript, template, title";
const MEDIA_SELECTOR = "audio, canvas, embed, iframe, math, object, svg, video";
const KEPT_UNKNOWN_SELECTOR = "details, dl, fieldset, figure, form";

const CALLOUT_VARIANTS: Readonly<Record<string, "info" | "warning">> = {
  CAUTION: "warning",
  IMPORTANT: "info",
  NOTE: "info",
  TIP: "info",
  WARNING: "warning",
};

const safeDecode = (value: string): string => {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
};

const getBaseName = (source: string): string => {
  const [withoutQuery = ""] = source.split(/[?#]/);
  const segment = withoutQuery.split("/").pop() ?? "";

  return safeDecode(segment);
};

const getName = (candidate: string, fallback: string): string => {
  return (
    cleanFileName({
      maxBytes: DocumentValidationRule.ATTACHMENT_NAME_MAX_BYTES,
      value: candidate,
    }) ?? fallback
  );
};

// A relative reference resolved from the text's directory inside the
// archive, as a POSIX path. null: absolute, a backslash, or one that leaves
// the archive's root (the entry is then "not found", ADR-0025, decision 15).
const resolvePath = (source: string, baseDirectory: string): null | string => {
  const [withoutQuery = ""] = source.split(/[?#]/);
  const decoded = safeDecode(withoutQuery);

  if (
    decoded === "" ||
    decoded.startsWith("/") ||
    decoded.includes("\\") ||
    decoded.includes("\0")
  ) {
    return null;
  }

  const parts = baseDirectory === "" ? [] : baseDirectory.split("/");

  for (const part of decoded.split("/")) {
    if (part === "..") {
      if (parts.pop() === undefined) {
        return null;
      }
    } else if (part !== "." && part !== "") {
      parts.push(part);
    }
  }

  return parts.length === 0 ? null : parts.join("/");
};

const decodeDataUri = (
  source: string,
): null | { bytes: Uint8Array; contentType: string } => {
  const match = DATA_URI_PATTERN.exec(source.trim());

  if (match === null) {
    return null;
  }

  const [, type = "", parameters = "", payload = ""] = match;
  const contentType = type.toLowerCase();

  if (!IMAGE_TYPES.has(contentType) || !/;base64$/i.test(parameters)) {
    return null;
  }

  try {
    const binary = atob(payload.replace(/\s/g, ""));

    return {
      bytes: Uint8Array.from(binary, (character) => character.charCodeAt(0)),
      contentType,
    };
  } catch {
    return null;
  }
};

const findAsset = (
  assets: ReadonlyMap<string, Uint8Array>,
  path: null | string,
  attachmentId: null | string,
): null | { bytes: Uint8Array; path: string } => {
  if (path !== null) {
    const bytes = assets.get(path);

    if (bytes !== undefined) {
      return { bytes, path };
    }
  }

  if (attachmentId !== null && attachmentId !== "") {
    for (const [key, bytes] of assets) {
      const name = key.split("/").pop() ?? "";

      if (key.startsWith("assets/") && name.startsWith(`${attachmentId}-`)) {
        return { bytes, path: key };
      }
    }
  }

  return null;
};

const getLabel = (kind: ImportAttachmentKind, name: string): string => {
  return `${kind === "file" ? "File" : "Image"} not imported: ${name}`;
};

// The DOM pass before the editor's rules read the HTML (ADR-0025,
// decision 2). The rules do not read <img> (only the editor's own
// div[data-attachment-id] blocks), so without it every picture vanishes
// silently; a GFM checkbox, which they ignore, would lose its tick; and an
// h4–h6 would become a paragraph. Everything else is left to the rules.
// It never requests an address: a web picture becomes a link.
const prepareImportDom = (
  body: HTMLElement,
  { assets, baseDirectory }: PrepareOptions,
): PrepareResult => {
  const document = body.ownerDocument;
  const attachments: PreparedAttachment[] = [];
  const counts: PrepareCounts = {
    filesNotImported: 0,
    headingsLeveled: 0,
    imagesNotImported: 0,
    unknownBlocks: 0,
    unsupportedLinks: 0,
    webImagesAsLinks: 0,
  };
  const placements: { image: Element; stub: HTMLElement }[] = [];

  const makeParagraph = (text: string): HTMLElement => {
    const paragraph = document.createElement("p");

    paragraph.textContent = text;

    return paragraph;
  };

  const notImported = (
    kind: ImportAttachmentKind,
    name: string,
  ): HTMLElement => {
    if (kind === "file") {
      counts.filesNotImported += 1;
    } else {
      counts.imagesNotImported += 1;
    }

    return makeParagraph(getLabel(kind, name));
  };

  const addAttachment = (attachment: PreparedAttachment): HTMLElement => {
    attachments.push(attachment);

    return makeParagraph(
      `${PLACEHOLDER_START}${attachments.length - 1}${PLACEHOLDER_END}`,
    );
  };

  for (const element of body.querySelectorAll(INERT_SELECTOR)) {
    element.remove();
  }

  counts.unknownBlocks =
    body.querySelectorAll(MEDIA_SELECTOR).length +
    body.querySelectorAll(KEPT_UNKNOWN_SELECTOR).length;

  for (const element of body.querySelectorAll(MEDIA_SELECTOR)) {
    element.remove();
  }

  // Blocks of Driftless's own export (div[data-attachment-id]).
  for (const block of Array.from(
    body.querySelectorAll("div[data-attachment-id]"),
  )) {
    const kind = block.getAttribute("data-type") === "file" ? "file" : "image";
    const attachmentId = block.getAttribute("data-attachment-id") ?? "";
    const image = block.querySelector("img");
    const link = block.querySelector("a[href]");
    const reference =
      kind === "file"
        ? (link?.getAttribute("href") ?? null)
        : (image?.getAttribute("src") ?? null);
    const name = getName(
      kind === "file"
        ? (block.getAttribute("data-name") ?? "")
        : (block.getAttribute("data-alt") ?? image?.getAttribute("alt") ?? ""),
      getName(
        reference === null
          ? ""
          : getBaseName(reference).replace(`${attachmentId}-`, ""),
        kind,
      ),
    );
    const path =
      reference === null || SCHEME_PATTERN.test(reference)
        ? null
        : resolvePath(reference, baseDirectory);
    const asset = findAsset(assets, path, attachmentId);

    block.replaceWith(
      asset === null
        ? notImported(kind, name)
        : addAttachment({
            alt: kind === "image" ? name : "",
            bytes: asset.bytes,
            contentType: null,
            kind,
            name,
            path: asset.path,
          }),
    );
  }

  for (const image of Array.from(body.querySelectorAll("img"))) {
    const source = (image.getAttribute("src") ?? "").trim();
    const alt = image.getAttribute("alt") ?? "";
    const name = getName(
      alt.trim() !== ""
        ? alt
        : source.startsWith("data:")
          ? ""
          : getBaseName(source),
      "image",
    );

    if (source.startsWith("data:")) {
      const decoded = decodeDataUri(source);

      placements.push({
        image,
        stub:
          decoded === null
            ? notImported("image", name)
            : addAttachment({
                alt: name,
                bytes: decoded.bytes,
                contentType: decoded.contentType,
                kind: "image",
                name,
                path: null,
              }),
      });
    } else if (SCHEME_PATTERN.test(source) || source.startsWith("//")) {
      const href = getLinkHref(
        source.startsWith("//") ? `https:${source}` : source,
      );

      if (href === null) {
        placements.push({ image, stub: notImported("image", name) });
      } else {
        const text = alt.trim() !== "" ? alt : href;

        counts.webImagesAsLinks += 1;

        if (image.closest("a") === null) {
          const anchor = document.createElement("a");

          anchor.setAttribute("href", href);
          anchor.textContent = text;
          image.replaceWith(anchor);
        } else {
          image.replaceWith(document.createTextNode(text));
        }
      }
    } else {
      const path = source === "" ? null : resolvePath(source, baseDirectory);
      const asset = findAsset(assets, path, null);

      placements.push({
        image,
        stub:
          path === null
            ? notImported("image", name)
            : addAttachment({
                alt: name,
                bytes: asset?.bytes ?? null,
                contentType: null,
                kind: "image",
                name,
                path,
              }),
      });
    }
  }

  // A stub is a block, so it cannot stand inside a paragraph: it takes the
  // place of the paragraph when the picture was all of it, else it follows.
  const groups = new Map<
    Element,
    { images: Element[]; stubs: HTMLElement[] }
  >();

  for (const { image, stub } of placements) {
    const container = image.parentElement?.closest(TASK_ITEM_BLOCK) ?? body;
    let unit: Element = image;

    if (/^(?:P|H[1-6])$/.test(container.tagName)) {
      unit = container;
    } else {
      while (unit.parentElement !== null && unit.parentElement !== container) {
        unit = unit.parentElement;
      }
    }

    const group = groups.get(unit) ?? { images: [], stubs: [] };

    group.images.push(image);
    group.stubs.push(stub);
    groups.set(unit, group);
  }

  for (const [unit, { images, stubs }] of groups) {
    if (images.includes(unit)) {
      unit.replaceWith(...stubs);

      continue;
    }

    for (const image of images) {
      image.remove();
    }

    if (
      unit.textContent.trim() === "" &&
      unit.querySelector("img, hr, table, input") === null
    ) {
      unit.replaceWith(...stubs);
    } else {
      unit.after(...stubs);
    }
  }

  for (const heading of Array.from(body.querySelectorAll("h4, h5, h6"))) {
    const level3 = document.createElement("h3");

    level3.append(...Array.from(heading.childNodes));
    heading.replaceWith(level3);
    counts.headingsLeveled += 1;
  }

  // GFM task items: a checkbox leading the item.
  const taskLists = new Set<Element>();

  for (const input of Array.from(
    body.querySelectorAll("li input[type=checkbox]"),
  )) {
    const parent = input.parentElement;
    const item = parent?.closest("li") ?? null;
    const isLeading =
      item !== null &&
      (parent === item ||
        (parent?.tagName === "P" && parent.parentElement === item));

    if (item !== null && isLeading && item.parentElement !== null) {
      item.setAttribute("data-type", "taskItem");
      item.setAttribute(
        "data-checked",
        input.hasAttribute("checked") ? "true" : "false",
      );
      taskLists.add(item.parentElement);
    }

    input.remove();
  }

  for (const list of taskLists) {
    const target = list.tagName === "UL" ? list : document.createElement("ul");

    if (target !== list) {
      target.append(...Array.from(list.childNodes));
      list.replaceWith(target);
    }

    target.setAttribute("data-type", "taskList");

    for (const item of Array.from(target.children)) {
      if (item.tagName === "LI" && !item.hasAttribute("data-type")) {
        item.setAttribute("data-type", "taskItem");
        item.setAttribute("data-checked", "false");
      }
    }
  }

  // GitHub alerts back into callouts (ADR-0025, decision 12).
  for (const quote of Array.from(body.querySelectorAll("blockquote"))) {
    const first = quote.firstElementChild;
    const text = first?.firstChild ?? null;
    const data = text?.nodeType === 3 ? (text.textContent ?? "") : "";
    const match = first?.tagName === "P" ? ALERT_PATTERN.exec(data) : null;
    const variant = CALLOUT_VARIANTS[match?.[1]?.toUpperCase() ?? ""];

    if (first === null || match === null || text === null) {
      continue;
    }

    text.textContent = data.slice(match[0].length);

    if (text.textContent === "") {
      text.remove();
    }

    if (first.childNodes.length === 0) {
      first.remove();
    }

    const callout = document.createElement("aside");

    callout.setAttribute("data-type", "callout");
    callout.setAttribute("data-variant", variant ?? "info");
    callout.append(...Array.from(quote.childNodes));

    if (callout.childNodes.length === 0) {
      callout.append(document.createElement("p"));
    }

    quote.replaceWith(callout);
  }

  // A link keeps only an address the editor stores (getLinkHref); a
  // relative one has no page of its own to point at. Its text stays.
  for (const anchor of Array.from(body.querySelectorAll("a"))) {
    const href = anchor.getAttribute("href");
    const isSupported =
      href !== null &&
      SCHEME_PATTERN.test(href.replace(CONTROL_OR_SPACE, "")) &&
      getLinkHref(href) !== null;

    if (!isSupported) {
      if (href !== null && href.trim() !== "") {
        counts.unsupportedLinks += 1;
      }

      anchor.replaceWith(...Array.from(anchor.childNodes));
    }
  }

  return { attachments, counts };
};

export { prepareImportDom };
export type { PreparedAttachment, PrepareOptions, PrepareResult };
