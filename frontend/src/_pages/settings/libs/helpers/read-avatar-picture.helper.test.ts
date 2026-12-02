import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getEditorSize, readAvatarPicture } from "./read-avatar-picture.helper";

type FakeBitmap = {
  width: number;
  height: number;
  close: ReturnType<typeof vi.fn>;
};

let drawn: { canvas: HTMLCanvasElement; args: unknown[] }[] = [];
let encoderType = "image/webp";
let decoded: FakeBitmap;
let shrunk: FakeBitmap;

beforeEach(() => {
  drawn = [];
  encoderType = "image/webp";
  decoded = { width: 6000, height: 4000, close: vi.fn() };
  shrunk = { width: 2048, height: 1365, close: vi.fn() };
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn((source: unknown) =>
      Promise.resolve(source instanceof HTMLCanvasElement ? shrunk : decoded),
    ),
  );
  vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:editor");
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return {
        drawImage: (...args: unknown[]) => {
          drawn.push({ canvas: this, args });
        },
      } as unknown as CanvasRenderingContext2D;
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback) => {
      callback(new Blob(["x"], { type: encoderType }));
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("getEditorSize", () => {
  it("shrinks the longest side to 2048 and keeps a smaller picture", () => {
    expect(getEditorSize(6000, 4000)).toEqual({ width: 2048, height: 1365 });
    expect(getEditorSize(3000, 9000)).toEqual({ width: 683, height: 2048 });
    expect(getEditorSize(640, 480)).toEqual({ width: 640, height: 480 });
  });
});

describe("readAvatarPicture", () => {
  it("decodes by the EXIF orientation, shrinks a large photo and gives a URL of its pixels", async () => {
    const file = new File(["jpeg"], "me.jpg", { type: "image/jpeg" });
    const picture = await readAvatarPicture(file);

    expect(createImageBitmap).toHaveBeenCalledWith(file, {
      imageOrientation: "from-image",
    });
    expect(drawn[0]?.canvas.width).toBe(2048);
    expect(drawn[0]?.canvas.height).toBe(1365);
    expect(drawn[0]?.args).toEqual([decoded, 0, 0, 2048, 1365]);
    expect(picture).toEqual({ bitmap: shrunk, url: "blob:editor" });
    expect(decoded.close).toHaveBeenCalled();
    expect(shrunk.close).not.toHaveBeenCalled();
  });

  it("answers null for a file the browser cannot read as a picture", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(() => Promise.reject(new DOMException("bad", "InvalidStateError"))),
    );

    expect(await readAvatarPicture(new File(["no"], "a.txt"))).toBeNull();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });

  it("answers null and closes what it made when the encoder fails", async () => {
    encoderType = "image/bmp";

    expect(await readAvatarPicture(new File(["x"], "me.png"))).toBeNull();
    expect(shrunk.close).toHaveBeenCalled();
    expect(decoded.close).toHaveBeenCalled();
    expect(URL.createObjectURL).not.toHaveBeenCalled();
  });
});
