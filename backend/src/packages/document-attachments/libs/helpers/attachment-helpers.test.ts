import { describe, expect, test } from "bun:test";
import { getContentDisposition, sanitizeAttachmentName } from "./helpers";
import {
  detectAttachmentType,
  readImageDimensions,
} from "~/libs/packages/attachment-storage/attachment-storage";

const text = (value: string): number[] =>
  [...value].map((character) => character.charCodeAt(0));

const png = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(33);
  const view = new DataView(bytes.buffer);

  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  view.setUint32(8, 13);
  bytes.set(text("IHDR"), 12);
  view.setUint32(16, width);
  view.setUint32(20, height);

  return bytes;
};

const gif = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(13);

  bytes.set(text("GIF89a"));
  new DataView(bytes.buffer).setUint16(6, width, true);
  new DataView(bytes.buffer).setUint16(8, height, true);

  return bytes;
};

// SOI, an APP0 segment to skip, then a baseline frame header.
const jpeg = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(2 + 2 + 2 + 14 + 2 + 2 + 15);
  const view = new DataView(bytes.buffer);

  bytes.set([0xff, 0xd8, 0xff, 0xe0]);
  view.setUint16(4, 16);
  bytes.set([0xff, 0xc0], 20);
  view.setUint16(22, 17);
  view.setUint8(24, 8);
  view.setUint16(25, height);
  view.setUint16(27, width);

  return bytes;
};

const webpLossy = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(30);
  const view = new DataView(bytes.buffer);

  bytes.set(text("RIFF"));
  bytes.set(text("WEBP"), 8);
  bytes.set(text("VP8 "), 12);
  bytes.set([0x9d, 0x01, 0x2a], 23);
  view.setUint16(26, width, true);
  view.setUint16(28, height, true);

  return bytes;
};

const webpExtended = (width: number, height: number): Uint8Array => {
  const bytes = new Uint8Array(30);

  bytes.set(text("RIFF"));
  bytes.set(text("WEBP"), 8);
  bytes.set(text("VP8X"), 12);
  bytes.set(
    [(width - 1) & 255, ((width - 1) >> 8) & 255, (width - 1) >> 16],
    24,
  );
  bytes.set(
    [(height - 1) & 255, ((height - 1) >> 8) & 255, (height - 1) >> 16],
    27,
  );

  return bytes;
};

describe("detectAttachmentType", () => {
  test("finds the four pictures by their first bytes", () => {
    expect(detectAttachmentType(png(1, 1)).contentType).toBe("image/png");
    expect(detectAttachmentType(jpeg(1, 1)).contentType).toBe("image/jpeg");
    expect(detectAttachmentType(gif(1, 1)).contentType).toBe("image/gif");
    expect(detectAttachmentType(webpLossy(1, 1)).contentType).toBe(
      "image/webp",
    );
  });

  test("everything else is a file, SVG and HTML included", () => {
    for (const body of [
      "<svg><rect/></svg>",
      "<!doctype html><script>alert(1)</script>",
      "%PDF-1.7",
      "",
    ]) {
      expect(detectAttachmentType(new TextEncoder().encode(body))).toEqual({
        contentType: "application/octet-stream",
        kind: "file",
      });
    }
  });
});

describe("readImageDimensions", () => {
  test("reads the header of each type", () => {
    expect(readImageDimensions("image/png", png(640, 480))).toEqual({
      width: 640,
      height: 480,
    });
    expect(readImageDimensions("image/gif", gif(30, 20))).toEqual({
      width: 30,
      height: 20,
    });
    expect(readImageDimensions("image/jpeg", jpeg(800, 600))).toEqual({
      width: 800,
      height: 600,
    });
    expect(readImageDimensions("image/webp", webpLossy(120, 90))).toEqual({
      width: 120,
      height: 90,
    });
    expect(readImageDimensions("image/webp", webpExtended(5000, 3000))).toEqual(
      { width: 5000, height: 3000 },
    );
  });

  test("a truncated or empty header is null", () => {
    expect(readImageDimensions("image/png", png(1, 1).subarray(0, 20))).toBe(
      null,
    );
    expect(readImageDimensions("image/jpeg", jpeg(1, 1).subarray(0, 12))).toBe(
      null,
    );
    expect(readImageDimensions("image/png", png(0, 10))).toBe(null);
  });
});

describe("sanitizeAttachmentName", () => {
  test("decodes the header and keeps a plain name", () => {
    expect(sanitizeAttachmentName("report.pdf")).toBe("report.pdf");
    expect(sanitizeAttachmentName(encodeURIComponent("Звіт №1.pdf"))).toBe(
      "Звіт №1.pdf",
    );
  });

  test("path separators, NUL and controls cannot make a path", () => {
    expect(sanitizeAttachmentName("..%2F..%2Fx")).toBe("_.._x");
    expect(sanitizeAttachmentName("a%2Fb")).toBe("a_b");
    expect(sanitizeAttachmentName("a%5Cb")).toBe("a_b");
    expect(sanitizeAttachmentName("a%00b%0A.txt")).toBe("ab.txt");
    expect(sanitizeAttachmentName("%E2%80%AEgpj.exe")).toBe("gpj.exe");
  });

  test("dots and spaces at the edges go, NFC is applied", () => {
    expect(sanitizeAttachmentName("%20.%20name.%20.")).toBe("name");
    expect(sanitizeAttachmentName("e%CC%81")).toBe("é");
  });

  test("refuses an empty, missing or undecodable name", () => {
    expect(sanitizeAttachmentName(null)).toBe(null);
    expect(sanitizeAttachmentName(undefined)).toBe(null);
    expect(sanitizeAttachmentName("")).toBe(null);
    expect(sanitizeAttachmentName("%2E%2E")).toBe(null);
    expect(sanitizeAttachmentName("%00%01")).toBe(null);
    expect(sanitizeAttachmentName("%E0%A4%A")).toBe(null);
    expect(sanitizeAttachmentName("%ED%A0%80")).toBe(null);
  });

  test("a long name is cut to 255 bytes on a code point", () => {
    const name = sanitizeAttachmentName(`${"я".repeat(300)}.txt`);

    expect(name).not.toBe(null);
    expect(new TextEncoder().encode(name ?? "").byteLength).toBeLessThanOrEqual(
      255,
    );
    expect(name?.isWellFormed()).toBe(true);
  });
});

describe("getContentDisposition", () => {
  test("only the encoded filename* form leaves", () => {
    expect(
      getContentDisposition({ isInline: false, name: "a b'(x).pdf" }),
    ).toBe("attachment; filename*=UTF-8''a%20b%27%28x%29.pdf");
    expect(getContentDisposition({ isInline: true, name: "Звіт.png" })).toBe(
      "inline; filename*=UTF-8''%D0%97%D0%B2%D1%96%D1%82.png",
    );
  });
});
