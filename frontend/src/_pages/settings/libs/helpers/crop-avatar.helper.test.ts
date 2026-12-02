import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cropAvatar, getCenterSquare } from "./crop-avatar.helper";

type Call = { canvas: HTMLCanvasElement; name: string; args: unknown[] };

let calls: Call[] = [];
let encoded: { type: string | undefined; quality: number | undefined }[] = [];
// What the browser's encoder gives for a type: Safari answers a WebP
// request with a PNG.
let encoderType: (requested: string) => string = (requested) => requested;
let encodedSize = 1;
const bitmap = { width: 400, height: 300, close: vi.fn() };

// A 2D context that records what is done on which canvas.
const getFakeContext = (canvas: HTMLCanvasElement): CanvasRenderingContext2D =>
  ({
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "low",
    translate: (...args: unknown[]) => {
      calls.push({ canvas, name: "translate", args });
    },
    rotate: (...args: unknown[]) => {
      calls.push({ canvas, name: "rotate", args });
    },
    drawImage: (...args: unknown[]) => {
      calls.push({ canvas, name: "drawImage", args });
    },
  }) as unknown as CanvasRenderingContext2D;

beforeEach(() => {
  calls = [];
  encoded = [];
  encoderType = (requested) => requested;
  encodedSize = 1;
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockImplementation(
    function (this: HTMLCanvasElement) {
      return getFakeContext(this);
    },
  );
  vi.spyOn(HTMLCanvasElement.prototype, "toBlob").mockImplementation(
    (callback, type, quality) => {
      encoded.push({ type, quality });
      callback(
        new Blob([new Uint8Array(encodedSize)], {
          type: encoderType(type ?? "image/png"),
        }),
      );
    },
  );
});

afterEach(() => {
  vi.restoreAllMocks();
});

const withCrop = (
  area: { x: number; y: number; side: number },
  rotation = 0,
): Parameters<typeof cropAvatar>[0] => ({
  bitmap: bitmap as unknown as ImageBitmap,
  crop: { area, rotation },
});

describe("getCenterSquare", () => {
  it("takes the largest centred square", () => {
    expect(getCenterSquare(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
    expect(getCenterSquare(300, 500)).toEqual({ x: 0, y: 100, side: 300 });
    expect(getCenterSquare(256, 256)).toEqual({ x: 0, y: 0, side: 256 });
  });
});

describe("cropAvatar (ADR-0024, decision 9)", () => {
  it("draws the chosen square into a 256 by 256 canvas and encodes it again as WebP", async () => {
    const result = await cropAvatar(withCrop({ x: 100, y: 0, side: 300 }));
    const [translate, rotate, draw] = calls;
    const scale = 256 / 300;

    expect(draw?.canvas.width).toBe(256);
    expect(draw?.canvas.height).toBe(256);
    // The picture's centre (200, 150) less the area's corner, scaled.
    expect(translate?.args[0]).toBeCloseTo(100 * scale);
    expect(translate?.args[1]).toBeCloseTo(150 * scale);
    expect(rotate?.args).toEqual([0]);
    expect(draw?.args[0]).toBe(bitmap);
    expect(draw?.args[3]).toBeCloseTo(400 * scale);
    expect(draw?.args[4]).toBeCloseTo(300 * scale);
    expect(encoded[0]?.type).toBe("image/webp");
    expect(result?.type).toBe("image/webp");
    // The holder closes the bitmap, not the crop.
    expect(bitmap.close).not.toHaveBeenCalled();
  });

  it("turns the picture around its centre by the crop's rotation", async () => {
    // Turned by 90°, the 400 by 300 picture's box is 300 by 400.
    await cropAvatar(withCrop({ x: 0, y: 50, side: 300 }, 90));

    const scale = 256 / 300;

    expect(calls[0]?.args[0]).toBeCloseTo(150 * scale);
    expect(calls[0]?.args[1]).toBeCloseTo(150 * scale);
    expect(calls[1]?.args[0]).toBeCloseTo(Math.PI / 2);
  });

  it("takes the PNG a browser without a WebP encoder gives", async () => {
    encoderType = () => "image/png";

    const result = await cropAvatar(withCrop({ x: 0, y: 0, side: 300 }));

    expect(result?.type).toBe("image/png");
  });

  it("answers null when the encoder gives another type", async () => {
    encoderType = () => "image/bmp";

    expect(await cropAvatar(withCrop({ x: 0, y: 0, side: 300 }))).toBeNull();
  });

  it("answers null for a result past the server's 512 KiB", async () => {
    encodedSize = 512 * 1024 + 1;

    expect(await cropAvatar(withCrop({ x: 0, y: 0, side: 300 }))).toBeNull();
  });
});
