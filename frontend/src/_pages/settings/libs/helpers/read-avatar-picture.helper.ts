import { type AvatarPicture } from "../types/types";
import { encodePicture } from "./encode-picture.helper";

// The longest side the crop dialog edits. A camera's 6000 px photo is shrunk
// to it once, so dragging and zooming move a picture of a few megapixels; at
// the dialog's largest zoom its 2048 px still give the 256 px avatar more
// than twice its pixels.
const EDITOR_MAX_SIDE = 2048;

const getEditorSize = (
  width: number,
  height: number,
): { width: number; height: number } => {
  const scale = Math.min(1, EDITOR_MAX_SIDE / Math.max(width, height));

  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
};

/**
 * Reads a chosen file for the crop dialog: decoded off the main thread by
 * `createImageBitmap`, turned by its EXIF orientation, shrunk to
 * EDITOR_MAX_SIDE, and encoded again for the dialog's <img>, so the dialog
 * shows exactly the pixels the avatar is cut from. Null for a file the
 * browser cannot read as a picture: the dialog does not open.
 */
const readAvatarPicture = async (file: Blob): Promise<AvatarPicture | null> => {
  let decoded: ImageBitmap;

  try {
    decoded = await createImageBitmap(file, { imageOrientation: "from-image" });
  } catch {
    return null;
  }

  try {
    const size = getEditorSize(decoded.width, decoded.height);
    const canvas = document.createElement("canvas");

    canvas.width = size.width;
    canvas.height = size.height;

    const context = canvas.getContext("2d");

    if (context === null) {
      return null;
    }

    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = "high";
    context.drawImage(decoded, 0, 0, size.width, size.height);

    const [bitmap, blob] = await Promise.all([
      createImageBitmap(canvas),
      encodePicture(canvas),
    ]);

    if (blob === null) {
      bitmap.close();

      return null;
    }

    return { bitmap, url: URL.createObjectURL(blob) };
  } catch {
    return null;
  } finally {
    decoded.close();
  }
};

export { getEditorSize, readAvatarPicture };
