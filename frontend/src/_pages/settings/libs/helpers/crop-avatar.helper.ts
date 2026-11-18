import { AccountRule } from "@shared/index";

// What the encoder may give: WebP, or PNG where the browser has no WebP
// encoder (Safari answers a WebP request with a PNG). Both are avatars the
// server takes.
const ENCODED_TYPES: ReadonlySet<string> = new Set(["image/webp", "image/png"]);

const WEBP_QUALITY = 0.9;

// The largest square in the middle of a picture.
const getCenterSquare = (
  width: number,
  height: number,
): { x: number; y: number; side: number } => {
  const side = Math.min(width, height);

  return {
    x: Math.floor((width - side) / 2),
    y: Math.floor((height - side) / 2),
    side,
  };
};

const encode = (canvas: HTMLCanvasElement): Promise<Blob | null> => {
  return new Promise((resolve) => {
    canvas.toBlob(resolve, "image/webp", WEBP_QUALITY);
  });
};

/**
 * The avatar a picture makes (ADR-0024, decision 9): its centre square drawn
 * into AccountRule.AVATAR_SIZE pixels a side and encoded again, as WebP, or
 * PNG without a WebP encoder. A new file from the canvas carries none of the
 * original's bytes, EXIF (a place, a device) included; `createImageBitmap`
 * turns a photo by its EXIF orientation first. Null for a file the browser
 * cannot read as a picture, an encoder that gives nothing or another type,
 * and a result past the server's size limit.
 */
const cropAvatar = async (file: Blob): Promise<Blob | null> => {
  let bitmap: ImageBitmap;

  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }

  try {
    const size = AccountRule.AVATAR_SIZE;
    const canvas = document.createElement("canvas");

    canvas.width = size;
    canvas.height = size;

    const context = canvas.getContext("2d");

    if (context === null) {
      return null;
    }

    const { x, y, side } = getCenterSquare(bitmap.width, bitmap.height);

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(bitmap, x, y, side, side, 0, 0, size, size);

    const blob = await encode(canvas);

    return blob !== null &&
      ENCODED_TYPES.has(blob.type) &&
      blob.size <= AccountRule.AVATAR_MAX_BYTES
      ? blob
      : null;
  } finally {
    bitmap.close();
  }
};

export { cropAvatar, getCenterSquare };
