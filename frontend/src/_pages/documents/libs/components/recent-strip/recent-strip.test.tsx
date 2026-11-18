import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { DOCUMENT_COLORS, type DocumentColor } from "../../constants/constants";
import { getDocumentColor } from "../../helpers/helpers";
import { type DocumentListItem } from "../../types/types";
import { RecentStrip } from "./recent-strip";
import { AvatarTone } from "~/libs/enums/enums";

afterEach(cleanup);

// An id whose colour is `color`, found by counting up: the palette has eight
// keys, so a few dozen tries are enough.
const findIdOf = (color: DocumentColor): string => {
  for (let index = 0; index < 5000; index += 1) {
    const id = `00000000-0000-4000-8000-${String(index).padStart(12, "0")}`;

    if (getDocumentColor(id) === color) {
      return id;
    }
  }

  throw new Error(`no id of ${color}`);
};

const makeDocument = (id: string): DocumentListItem => ({
  id,
  title: "Plan",
  excerpt: "",
  snippet: null,
  version: 1,
  href: `/documents/${id}`,
  editedLabel: "just now",
  editedGroup: "today",
  createdLabel: "just now",
  sharing: null,
  trash: null,
  space: null,
});

const OWNER = { initials: "GH", tone: AvatarTone.DARK, avatar: null } as const;

describe("RecentStrip", () => {
  // Tailwind makes only the classes written out whole in the source; a class
  // the theme has no token for paints nothing, and the tile would be grey.
  it.each(DOCUMENT_COLORS)(
    "%s: плитка с таким id берёт полосу и знак своего цвета, и у этих классов есть токены темы",
    (key) => {
      const { container } = render(
        <RecentStrip documents={[makeDocument(findIdOf(key))]} owner={OWNER} />,
      );
      const monogram = screen.getByText("P");
      const band = container.querySelector("[data-slot=recent-tile] > div");

      expect(monogram).toHaveClass(`bg-document-${key}-tint`);
      expect(monogram).toHaveClass(`text-document-${key}`);
      expect(band).toHaveClass(`from-document-${key}-tint`);
      // Ни одного класса чужого цвета.
      for (const other of DOCUMENT_COLORS) {
        if (other !== key) {
          expect(monogram.className).not.toContain(`document-${other}`);
          expect(band?.className).not.toContain(`document-${other}`);
        }
      }
    },
  );
});
