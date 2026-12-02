import { type FC } from "react";
import { getAvatarCropLayout } from "../../helpers/helpers";
import { type AvatarCrop } from "../../types/types";

type Properties = {
  // The editor's picture and its size in pixels, before the turn.
  url: string;
  width: number;
  height: number;
  crop: AvatarCrop;
  // The side of the round preview, in CSS pixels.
  size: number;
};

// The avatar the crop dialog would send, drawn at one of the sizes the app
// shows it: the editor's picture placed by the same numbers as the canvas of
// `cropAvatar` (`getAvatarCropLayout`) as a background (a blob: URL that
// next/image cannot take), clipped to a circle. Decorative: the
// dialog's crop area and zoom slider carry what a screen reader needs.
const AvatarCropPreview: FC<Properties> = ({
  url,
  width,
  height,
  crop,
  size,
}) => {
  const layout = getAvatarCropLayout({ width, height, crop, size });

  return (
    <div
      aria-hidden="true"
      className="relative shrink-0 overflow-hidden rounded-full bg-muted ring-1 ring-border"
      style={{ width: size, height: size }}
    >
      <div
        className="absolute bg-size-[100%_100%] bg-no-repeat"
        style={{
          left: layout.centerX - layout.width / 2,
          top: layout.centerY - layout.height / 2,
          width: layout.width,
          height: layout.height,
          backgroundImage: `url("${url}")`,
          transform: `rotate(${String(layout.rotation)}deg)`,
        }}
      />
    </div>
  );
};

export { AvatarCropPreview };
