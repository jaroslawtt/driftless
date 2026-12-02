import { type AvatarCrop } from "../types/types";

type Options = {
  // The picture's own size, before the turn.
  width: number;
  height: number;
  crop: AvatarCrop;
  // The side of the square that shows the crop, in pixels.
  size: number;
};

type AvatarCropLayout = {
  // The picture's centre in the square.
  centerX: number;
  centerY: number;
  // The picture's size in the square, before the turn.
  width: number;
  height: number;
  rotation: number;
};

// Where a picture lies in a square of `size` pixels that shows `crop.area`:
// scaled so the area fills the square, then turned around its centre. The
// avatar's canvas (`cropAvatar`) and the dialog's live preview draw from the
// same numbers, so the preview is the picture that is sent.
const getAvatarCropLayout = ({
  width,
  height,
  crop,
  size,
}: Options): AvatarCropLayout => {
  const scale = size / crop.area.side;
  const isTurned = crop.rotation % 180 !== 0;
  const boxWidth = isTurned ? height : width;
  const boxHeight = isTurned ? width : height;

  return {
    centerX: (boxWidth / 2 - crop.area.x) * scale,
    centerY: (boxHeight / 2 - crop.area.y) * scale,
    width: width * scale,
    height: height * scale,
    rotation: crop.rotation,
  };
};

export { type AvatarCropLayout, getAvatarCropLayout };
