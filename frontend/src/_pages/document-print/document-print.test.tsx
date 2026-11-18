import { type DocumentResponseDto } from "@shared/index";
import { act, cleanup, render, screen } from "@testing-library/react";
import { notFound } from "next/navigation";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocumentPrintPage } from "./document-print";
import { getDocument } from "~/packages/documents/api/api";

// Страница печати документа (ADR-0025, решение 3; тикет export-import/03).

vi.mock("next/navigation", () => ({
  notFound: vi.fn(() => {
    throw new Error("NEXT_NOT_FOUND");
  }),
}));
vi.mock("~/packages/documents/api/api", () => ({ getDocument: vi.fn() }));

const DOCUMENT_ID = "0b8f2c1e-5d4a-4f3b-9c2d-1e0f9a8b7c6d";
const IMAGE_ID = "0b3a5c1e-8f0e-4c1a-9a53-2f6f3a9d4e10";

const getDocumentResponse = (
  patch: Partial<DocumentResponseDto> = {},
): DocumentResponseDto => {
  return {
    id: DOCUMENT_ID,
    title: "Plan",
    content: {
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 1 },
          content: [{ type: "text", text: "Plan" }],
        },
        { type: "image", attrs: { attachmentId: IMAGE_ID, alt: "A chart" } },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableHeader",
                  attrs: { colspan: 1, rowspan: 1, colwidth: null },
                  content: [{ type: "paragraph" }],
                },
              ],
            },
          ],
        },
      ],
    },
    version: 1,
    createdAt: "2026-11-18T10:00:00.000Z",
    updatedAt: "2026-11-18T10:00:00.000Z",
    archivedAt: null,
    trashedAt: null,
    access: "viewer",
    space: null,
    ...patch,
  } as DocumentResponseDto;
};

const renderPage = async (): Promise<void> => {
  render(
    await DocumentPrintPage({ params: Promise.resolve({ id: DOCUMENT_ID }) }),
  );
};

describe("DocumentPrintPage", () => {
  const print = vi.fn();

  beforeEach(() => {
    window.print = print;
    // Картинки jsdom не грузит: complete=false до события.
    Object.defineProperty(HTMLImageElement.prototype, "complete", {
      configurable: true,
      get: () => false,
    });
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
    vi.useRealTimers();
    Reflect.deleteProperty(HTMLImageElement.prototype, "complete");
  });

  it("рисует текст без редактора, картинки без loading=lazy и кнопку Print", async () => {
    vi.mocked(getDocument).mockResolvedValue(getDocumentResponse());

    await renderPage();

    expect(screen.getByRole("article", { name: "Plan" })).toBeVisible();
    expect(
      screen.getByRole("heading", { name: "Plan", level: 1 }),
    ).toBeVisible();
    expect(screen.queryByRole("textbox")).toBeNull();

    const image = screen.getByRole("img", { name: "A chart" });

    expect(image).toHaveAttribute(
      "src",
      `/api/documents/${DOCUMENT_ID}/attachments/${IMAGE_ID}`,
    );
    expect(image).not.toHaveAttribute("loading", "lazy");
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Print" })).toBeVisible();
  });

  it("зовёт window.print после загрузки всех картинок и не раньше", async () => {
    vi.mocked(getDocument).mockResolvedValue(getDocumentResponse());

    await renderPage();
    await act(async () => {
      await Promise.resolve();
    });

    expect(print).not.toHaveBeenCalled();

    const image = screen.getByRole("img", { name: "A chart" });

    await act(async () => {
      image.dispatchEvent(new Event("load"));
      await Promise.resolve();
    });

    expect(print).toHaveBeenCalledOnce();
  });

  it("печатает и после ошибки картинки", async () => {
    vi.mocked(getDocument).mockResolvedValue(getDocumentResponse());

    await renderPage();

    await act(async () => {
      screen
        .getByRole("img", { name: "A chart" })
        .dispatchEvent(new Event("error"));
      await Promise.resolve();
    });

    expect(print).toHaveBeenCalledOnce();
  });

  it("печатает по потолку в 15 с, если картинка не ответила", async () => {
    vi.useFakeTimers();
    vi.mocked(getDocument).mockResolvedValue(getDocumentResponse());

    await renderPage();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(14_999);
    });
    expect(print).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });
    expect(print).toHaveBeenCalledOnce();
  });

  it("печатает сразу, если картинки уже загружены", async () => {
    vi.mocked(getDocument).mockResolvedValue(getDocumentResponse());
    Object.defineProperty(HTMLImageElement.prototype, "complete", {
      configurable: true,
      get: () => true,
    });

    await renderPage();
    await act(async () => {
      await Promise.resolve();
    });

    expect(print).toHaveBeenCalledOnce();
  });

  it("кнопка Print зовёт печать ещё раз", async () => {
    vi.mocked(getDocument).mockResolvedValue(getDocumentResponse());

    await renderPage();
    await act(async () => {
      screen
        .getByRole("img", { name: "A chart" })
        .dispatchEvent(new Event("load"));
      await Promise.resolve();
    });
    screen.getByRole("button", { name: "Print" }).click();

    expect(print).toHaveBeenCalledTimes(2);
  });

  it("чужой, отсутствующий документ — 404", async () => {
    vi.mocked(getDocument).mockResolvedValue(null);

    await expect(renderPage()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(notFound).toHaveBeenCalledOnce();
  });

  it("документ владельца в корзине не печатается", async () => {
    vi.mocked(getDocument).mockResolvedValue(
      getDocumentResponse({ trashedAt: "2026-11-18T10:00:00.000Z" }),
    );

    await renderPage();

    expect(screen.getByText("This document is in Trash")).toBeVisible();
    expect(screen.queryByRole("button", { name: "Print" })).toBeNull();
    expect(print).not.toHaveBeenCalled();
  });
});
