import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cropAvatar, getCenterSquare } from "./crop-avatar.helper";

type Drawn = { canvas: HTMLCanvasElement; args: unknown[] };

let drawn: Drawn[] = [];
let encoded: { type: string | undefined; quality: number | undefined }[] = [];
// What the browser's encoder gives for a type: Safari answers a WebP
// request with a PNG.
let encoderType: (requested: string) => string = (requested) => requested;
let bitmap: { width: number; height: number; close: ReturnType<typeof vi.fn> };

// A 2D context that records what is drawn on which canvas.
const getFakeContext = (canvas: HTMLCanvasElement): CanvasRenderingContext2D =>
  ({
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "low",
    drawImage: (...args: unknown[]) => {
      drawn.push({ canvas, args });
    },
  }) as unknown as CanvasRenderingContext2D;

beforeEach(() => {
  drawn = [];
  encoded = [];
  encoderType = (requested) => requested;
  bitmap = { width: 400, height: 300, close: vi.fn() };
  vi.stubGlobal(
    "createImageBitmap",
    vi.fn(() => Promise.resolve(bitmap)),
  );
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return getFakeContext(this);
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback, type, quality) => {
      encoded.push({ type, quality });
      callback(new Blob(["x"], { type: encoderType(type ?? "image/png") }));
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("getCenterSquare", () => {
  it("takes the largest centred square", () => {
    expect(getCenterSquare(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
    expect(getCenterSquare(300, 500)).toEqual({ x: 0, y: 100, side: 300 });
    expect(getCenterSquare(256, 256)).toEqual({ x: 0, y: 0, side: 256 });
  });
});

describe("cropAvatar (ADR-0024, decision 9)", () => {
  it("draws the centre square into 256 by 256 and encodes it again as WebP", async () => {
    const file = new File(["jpeg bytes with EXIF"], "me.jpg", {
      type: "image/jpeg",
    });
    const result = await cropAvatar(file);

    expect(createImageBitmap).toHaveBeenCalledWith(file);
    expect(drawn).toHaveLength(1);
    expect(drawn[0]?.canvas.width).toBe(256);
    expect(drawn[0]?.canvas.height).toBe(256);
    expect(drawn[0]?.args).toEqual([bitmap, 50, 0, 300, 300, 0, 0, 256, 256]);
    expect(encoded[0]?.type).toBe("image/webp");
    // A new file from the canvas: none of the original bytes, EXIF included.
    expect(result?.type).toBe("image/webp");
    expect(result).not.toBe(file);
    expect(bitmap.close).toHaveBeenCalled();
  });

  it("takes the PNG a browser without a WebP encoder gives", async () => {
    encoderType = () => "image/png";

    const result = await cropAvatar(new File(["x"], "me.png"));

    expect(result?.type).toBe("image/png");
  });

  it("answers null for a file the browser cannot read as a picture", async () => {
    vi.stubGlobal(
      "createImageBitmap",
      vi.fn(() => Promise.reject(new DOMException("bad", "InvalidStateError"))),
    );

    expect(await cropAvatar(new File(["not a picture"], "a.txt"))).toBeNull();
  });

  it("answers null when the encoder gives nothing or another type", async () => {
    encoderType = () => "image/bmp";

    expect(await cropAvatar(new File(["x"], "me.png"))).toBeNull();
  });
});
