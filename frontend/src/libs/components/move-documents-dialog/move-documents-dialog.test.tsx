import { type SpaceDto } from "@shared/index";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MoveDocumentsDialog } from "./move-documents-dialog";
import { spaceSharingGetAction } from "~/packages/spaces/spaces";

vi.mock("~/packages/spaces/spaces", () => ({ spaceSharingGetAction: vi.fn() }));

const NOW = "2026-11-15T10:00:00.000Z";
const space = (
  id: string,
  name: string,
  access: SpaceDto["access"] = "owner",
): SpaceDto => ({
  id,
  name,
  createdAt: NOW,
  updatedAt: NOW,
  access,
  owner: { fullName: "Ada Lovelace" },
  folders: [],
});

const PLANS = space("11111111-1111-4111-8111-111111111111", "Plans");
const NOTES = space("22222222-1111-4111-8111-111111111111", "Notes");
const INVITED = space(
  "33333333-1111-4111-8111-111111111111",
  "Invited",
  "editor",
);
const SPACES = [PLANS, NOTES, INVITED];

const inPlans = {
  id: "d1",
  title: "Roadmap",
  space: { id: PLANS.id, name: PLANS.name, folder: null },
};
const outside = { id: "d2", title: "Loose", space: null };

const renderDialog = (documents: (typeof inPlans | typeof outside)[]): void => {
  render(
    <MoveDocumentsDialog
      isOpen
      onOpenChange={vi.fn()}
      documents={documents}
      spaces={SPACES}
      isPending={false}
      onConfirm={vi.fn()}
      onCloseAutoFocus={vi.fn()}
    />,
  );
};

const members = (count: number) =>
  Array.from({ length: count }, (_, index) => ({
    userId: `u${String(index)}`,
    email: `u${String(index)}@example.com`,
    role: "viewer" as const,
    joinedAt: NOW,
  }));

const choose = (name: string): void => {
  fireEvent.click(screen.getByRole("radio", { name }));
};

beforeEach(() => {
  vi.mocked(spaceSharingGetAction).mockResolvedValue({
    status: "success",
    data: { link: null, members: members(3) },
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("MoveDocumentsDialog", () => {
  it("does not offer a space the user was invited to", () => {
    renderDialog([outside]);

    expect(screen.getByRole("radio", { name: "Plans" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Invited" })).toBeNull();
  });

  it("warns, before the request, that members of the source space lose access when the document goes out or to another space", async () => {
    renderDialog([inPlans]);

    await waitFor(() => {
      expect(spaceSharingGetAction).toHaveBeenCalledWith(PLANS.id);
    });

    choose("No space");

    expect(
      await screen.findByText(
        "3 people have access to “Plans” and will lose access to the moved documents, except those shared with them separately.",
      ),
    ).toBeInTheDocument();

    choose("Notes");

    expect(screen.getByText(/3 people have access/)).toBeInTheDocument();
  });

  it("does not warn for a move inside the same space or when the source has no members", async () => {
    renderDialog([inPlans]);
    await waitFor(() => {
      expect(spaceSharingGetAction).toHaveBeenCalledOnce();
    });

    fireEvent.click(screen.getByRole("radio", { name: /^Plans/ }));
    await Promise.resolve();

    expect(screen.queryByText(/will lose access/)).toBeNull();

    cleanup();
    vi.mocked(spaceSharingGetAction).mockResolvedValue({
      status: "success",
      data: { link: null, members: [] },
    });
    renderDialog([inPlans]);
    await waitFor(() => {
      expect(spaceSharingGetAction).toHaveBeenCalledTimes(2);
    });
    choose("No space");
    await Promise.resolve();

    expect(screen.queryByText(/will lose access/)).toBeNull();
  });

  it("a document outside every space asks nothing and warns nothing", () => {
    renderDialog([outside]);
    choose("Notes");

    expect(spaceSharingGetAction).not.toHaveBeenCalled();
    expect(screen.queryByText(/lose access/)).toBeNull();
  });

  it("a read that fails gives a cautious warning, not silence", async () => {
    vi.mocked(spaceSharingGetAction).mockResolvedValue({
      status: "error",
      reason: "error",
      message: "Boom",
    });
    renderDialog([inPlans]);
    choose("No space");

    expect(
      await screen.findByText(/Couldn't check who has access to “Plans”/),
    ).toBeInTheDocument();
  });
});
