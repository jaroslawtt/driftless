import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ExportDocumentsDialog } from "./export-documents-dialog";

const toast = vi.hoisted(() =>
  Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
);

vi.mock("sonner", () => ({ toast }));

const fetchMock = vi.fn();
const onOpenChange = vi.fn();

const renderDialog = (
  request: Parameters<typeof ExportDocumentsDialog>[0]["request"] = {
    scope: "account",
  },
): void => {
  render(
    <ExportDocumentsDialog
      description="All your documents"
      isOpen
      onOpenChange={onOpenChange}
      request={request}
    />,
  );
};

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("ExportDocumentsDialog", () => {
  it("offers both formats, Markdown chosen, and says what the archive limit does", () => {
    renderDialog();

    const dialog = screen.getByRole("dialog", { name: "Export documents" });

    expect(
      within(dialog).getByRole("radio", { name: "Markdown (.md)" }),
    ).toBeChecked();
    expect(
      within(dialog).getByRole("radio", { name: "HTML (.html)" }),
    ).not.toBeChecked();
    expect(within(dialog).getByText(/export-report\.txt/)).toBeInTheDocument();
  });

  it("asks the preflight first, then clicks a download link of the same address", async () => {
    const clicked: string[] = [];
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(function (this: HTMLAnchorElement) {
        clicked.push(this.getAttribute("href") ?? "");
      });

    renderDialog({ scope: "space", spaceId: "s-1" });
    fireEvent.click(screen.getByRole("radio", { name: "HTML (.html)" }));
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith("Your download has started.");
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "/api/documents/export?scope=space&format=html&space=s-1&preflight=1",
    );
    expect(clicked).toEqual([
      "/api/documents/export?scope=space&format=html&space=s-1",
    ]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
    click.mockRestore();
  });

  it("shows a refusal's reason and keeps the dialog open", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({
          code: "export-in-progress",
          message: "You already have an export running.",
        }),
        { status: 409 },
      ),
    );
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "You already have an export running.",
      );
    });
    expect(toast.success).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("is aria-disabled while the check is out and ignores a second click", async () => {
    let resolve: (response: Response) => void = () => undefined;

    fetchMock.mockReturnValue(
      new Promise<Response>((done) => {
        resolve = done;
      }),
    );
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Download" }));

    const button = await screen.findByRole("button", { name: "Checking…" });

    expect(button).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(button);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    resolve(new Response(JSON.stringify({ message: "No." }), { status: 429 }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent("No.");
    });
  });

  it("Cancel closes it and asks nothing", () => {
    renderDialog();
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
