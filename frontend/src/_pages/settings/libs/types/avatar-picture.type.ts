// A picture chosen for the avatar, read and ready for the crop dialog: the
// bitmap turned by its EXIF orientation and shrunk to the editor's limit
// (`readAvatarPicture`), and an object URL of the same pixels for the
// dialog's <img>. Whoever holds it closes the bitmap and revokes the URL.
type AvatarPicture = {
  bitmap: ImageBitmap;
  url: string;
};

export { type AvatarPicture };
