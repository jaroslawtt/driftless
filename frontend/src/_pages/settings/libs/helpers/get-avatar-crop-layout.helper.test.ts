import { describe, expect, it } from "vitest";
import { getAvatarCropLayout } from "./get-avatar-crop-layout.helper";

describe("getAvatarCropLayout", () => {
  it("scales the picture so the area fills the square", () => {
    expect(
      getAvatarCropLayout({
        width: 400,
        height: 300,
        crop: { area: { x: 50, y: 0, side: 300 }, rotation: 0 },
        size: 30,
      }),
    ).toEqual({
      centerX: 15,
      centerY: 15,
      width: 40,
      height: 30,
      rotation: 0,
    });
  });

  it("places an area off the centre by its corner", () => {
    const layout = getAvatarCropLayout({
      width: 400,
      height: 300,
      crop: { area: { x: 100, y: 0, side: 300 }, rotation: 0 },
      size: 300,
    });

    // The picture's left edge lies 100 px left of the square.
    expect(layout.centerX - layout.width / 2).toBe(-100);
    expect(layout.centerY - layout.height / 2).toBe(0);
  });

  it("measures the area in the turned picture's box", () => {
    // 400 by 300 turned by 90° or 270° is a 300 by 400 box.
    for (const rotation of [90, 270]) {
      const layout = getAvatarCropLayout({
        width: 400,
        height: 300,
        crop: { area: { x: 0, y: 100, side: 300 }, rotation },
        size: 300,
      });

      expect(layout).toEqual({
        centerX: 150,
        centerY: 100,
        width: 400,
        height: 300,
        rotation,
      });
    }
  });
});
