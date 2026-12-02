// What the crop dialog keeps of a picture: the square `area` in pixels of the
// picture turned by `rotation` (its bounding box, origin at the top left),
// and the turn itself in degrees clockwise, a multiple of 90.
type AvatarCrop = {
  area: { x: number; y: number; side: number };
  rotation: number;
};

export { type AvatarCrop };
