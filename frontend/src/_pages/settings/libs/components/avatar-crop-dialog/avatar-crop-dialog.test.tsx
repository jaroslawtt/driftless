import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type AvatarCrop, type AvatarPicture } from "../../types/types";
import { AvatarCropDialog } from "./avatar-crop-dialog";

// A 400 by 300 picture in the dialog's 300 by 300 editor: drawn 300 by 225,
// its round crop area 225 by 225, which is 300 of the picture's pixels.
const PICTURE = {
  bitmap: { width: 400, height: 300, close: vi.fn() },
  url: "blob:editor",
} as unknown as AvatarPicture;

const CENTER: AvatarCrop = { area: { x: 50, y: 0, side: 300 }, rotation: 0 };

beforeEach(() => {
  // jsdom lays nothing out: the editor reports a 300 by 300 box and its
  // picture the natural size of the bitmap, as a browser would.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 300,
    bottom: 300,
    width: 300,
    height: 300,
    toJSON: () => ({}),
  });
  vi.spyOn(HTMLImageElement.prototype, "naturalWidth", "get").mockReturnValue(
    400,
  );
  vi.spyOn(HTMLImageElement.prototype, "naturalHeight", "get").mockReturnValue(
    300,
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

const renderDialog = () => {
  const onCancel = vi.fn();
  const onSave = vi.fn<(crop: AvatarCrop) => void>();

  render(
    <AvatarCropDialog
      picture={PICTURE}
      isSaving={false}
      onCancel={onCancel}
      onSave={onSave}
    />,
  );

  const dialog = screen.getByRole("dialog", { name: "Crop photo" });
  const editorImage = dialog.querySelector<HTMLImageElement>(
    "img[src='blob:editor']",
  );

  if (editorImage === null) {
    throw new Error("The editor's picture is missing");
  }

  // The picture has loaded: the crop area appears.
  fireEvent.load(editorImage);

  return { onCancel, onSave, dialog };
};

const save = (onSave: ReturnType<typeof renderDialog>["onSave"]) => {
  fireEvent.click(screen.getByRole("button", { name: "Save photo" }));

  return onSave.mock.calls.at(-1)?.[0];
};

describe("AvatarCropDialog", () => {
  it("is a dialog with a named, described crop area and a labelled zoom slider", () => {
    renderDialog();

    const area = screen.getByRole("application", { name: "Crop area" });

    expect(area).toHaveAttribute("tabindex", "0");
    expect(area).toHaveAccessibleDescription(/arrow keys to move it/);
    expect(screen.getByRole("slider", { name: "Zoom" })).toHaveValue("1");
  });

  it("starts on the picture's centre square", () => {
    const { onSave } = renderDialog();

    expect(save(onSave)).toEqual(CENTER);
  });

  it("moves the crop with the arrow keys", () => {
    const { onSave } = renderDialog();
    const area = screen.getByRole("application", { name: "Crop area" });

    // The picture moves right under the circle: the circle shows more of
    // its left side.
    fireEvent.keyDown(area, { key: "ArrowRight" });
    fireEvent.keyUp(area, { key: "ArrowRight" });

    const crop = save(onSave);

    expect(crop?.area.x).toBeLessThan(CENTER.area.x);
    expect(crop?.area.side).toBe(CENTER.area.side);
  });

  it("zooms with + and − and the slider follows", () => {
    const { onSave } = renderDialog();
    const area = screen.getByRole("application", { name: "Crop area" });
    const slider = screen.getByRole("slider", { name: "Zoom" });

    fireEvent.keyDown(area, { key: "+" });
    fireEvent.keyDown(area, { key: "+" });

    expect(slider).toHaveValue("1.2");
    expect(slider).toHaveAttribute("aria-valuetext", "120%");
    expect(save(onSave)?.area.side).toBe(250);

    fireEvent.keyDown(area, { key: "-" });

    expect(slider).toHaveValue("1.1");
  });

  it("keeps a small zoom step of the wheel or a pinch as it is", () => {
    const { onSave, dialog } = renderDialog();
    const container = dialog.querySelector(".reactEasyCrop_Container");

    if (container === null) {
      throw new Error("The cropper's container is missing");
    }

    // A trackpad's small scroll: 8 px is a zoom of 1.04, under the slider's
    // 0.1 step.
    fireEvent.wheel(container, { deltaY: -8, clientX: 150, clientY: 150 });

    expect(screen.getByRole("slider", { name: "Zoom" })).toHaveAttribute(
      "aria-valuetext",
      "104%",
    );
    expect(save(onSave)?.area.side).toBe(Math.round(300 / 1.04));
  });

  it("zooms with the slider, never past its ends", () => {
    renderDialog();

    const slider = screen.getByRole("slider", { name: "Zoom" });

    fireEvent.change(slider, { target: { value: "2.5" } });
    expect(slider).toHaveValue("2.5");

    const area = screen.getByRole("application", { name: "Crop area" });

    for (let index = 0; index < 10; index += 1) {
      fireEvent.keyDown(area, { key: "+" });
    }

    expect(slider).toHaveValue("3");
  });

  it("turns by 90° and Reset brings back the centre square", () => {
    const { onSave } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Rotate 90°" }));
    // Turned, the 400 by 300 picture is a 300 by 400 box: its centre square
    // starts 50 px down.
    expect(save(onSave)).toEqual({
      area: { x: 0, y: 50, side: 300 },
      rotation: 90,
    });

    fireEvent.keyDown(screen.getByRole("application", { name: "Crop area" }), {
      key: "+",
    });
    fireEvent.click(screen.getByRole("button", { name: "Reset" }));

    expect(screen.getByRole("slider", { name: "Zoom" })).toHaveValue("1");
    expect(save(onSave)).toEqual(CENTER);
  });

  it("shows a preview at the avatar's sizes", () => {
    const { dialog } = renderDialog();
    const previews = [
      ...dialog.querySelectorAll<HTMLElement>("[aria-hidden='true'] > div"),
    ].filter((element) =>
      element.style.backgroundImage.includes("blob:editor"),
    );

    expect(previews).toHaveLength(2);
    // The 300 px centre square in a 48 px circle: the 400 px picture is
    // 64 px wide and starts 8 px left of it.
    expect(previews[0]?.style.width).toBe("64px");
    expect(previews[0]?.style.left).toBe("-8px");
  });

  it("Cancel and Esc close without saving", () => {
    const { onCancel, onSave } = renderDialog();

    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(onCancel).toHaveBeenCalledTimes(2);
    expect(onSave).not.toHaveBeenCalled();
  });

  it("ignores Cancel, Esc and a second Save while the crop is being sent", () => {
    const onCancel = vi.fn();
    const onSave = vi.fn();

    render(
      <AvatarCropDialog
        picture={PICTURE}
        isSaving
        onCancel={onCancel}
        onSave={onSave}
      />,
    );

    const saveButton = screen.getByRole("button", { name: "Save photo" });

    expect(saveButton).toHaveAttribute("aria-disabled", "true");
    fireEvent.click(saveButton);
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    expect(onCancel).not.toHaveBeenCalled();
    expect(onSave).not.toHaveBeenCalled();
  });
});
