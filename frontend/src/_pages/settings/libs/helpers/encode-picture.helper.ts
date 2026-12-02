// What the encoder may give: WebP, or PNG where the browser has no WebP
// encoder (Safari answers a WebP request with a PNG). Both are avatars the
// server takes.
const ENCODED_TYPES: ReadonlySet<string> = new Set(["image/webp", "image/png"]);

const WEBP_QUALITY = 0.9;

// A canvas encoded as WebP, or PNG without a WebP encoder; null when the
// encoder gives nothing or another type.
const encodePicture = (canvas: HTMLCanvasElement): Promise<Blob | null> => {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        resolve(blob !== null && ENCODED_TYPES.has(blob.type) ? blob : null);
      },
      "image/webp",
      WEBP_QUALITY,
    );
  });
};

export { encodePicture };
