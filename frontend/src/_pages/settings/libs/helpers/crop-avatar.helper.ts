import { AccountRule } from "@shared/index";
import { type AvatarCrop } from "../types/types";
import { encodePicture } from "./encode-picture.helper";
import { getAvatarCropLayout } from "./get-avatar-crop-layout.helper";

type Options = {
  bitmap: ImageBitmap;
  crop: AvatarCrop;
};

// The largest square in the middle of a picture: the crop dialog's area
// before the user moves anything.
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

/**
 * The avatar a crop makes (ADR-0024, decision 9): the square the user chose
 * in the crop dialog, turned as they turned it, drawn into
 * AccountRule.AVATAR_SIZE pixels a side and encoded again, as WebP, or PNG
 * without a WebP encoder. A new file from the canvas carries none of the
 * original's bytes, EXIF (a place, a device) included. Null when the browser
 * has no 2D canvas, the encoder gives nothing or another type, and for a
 * result past the server's size limit. The bitmap stays open: its holder
 * closes it.
 */
const cropAvatar = async ({ bitmap, crop }: Options): Promise<Blob | null> => {
  const size = AccountRule.AVATAR_SIZE;
  const canvas = document.createElement("canvas");

  canvas.width = size;
  canvas.height = size;

  const context = canvas.getContext("2d");

  if (context === null) {
    return null;
  }

  const layout = getAvatarCropLayout({
    width: bitmap.width,
    height: bitmap.height,
    crop,
    size,
  });

  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.translate(layout.centerX, layout.centerY);
  context.rotate((layout.rotation * Math.PI) / 180);
  context.drawImage(
    bitmap,
    -layout.width / 2,
    -layout.height / 2,
    layout.width,
    layout.height,
  );

  const blob = await encodePicture(canvas);

  return blob !== null && blob.size <= AccountRule.AVATAR_MAX_BYTES
    ? blob
    : null;
};

export { cropAvatar, getCenterSquare };
