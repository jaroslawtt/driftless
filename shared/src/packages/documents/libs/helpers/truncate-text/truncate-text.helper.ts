type Properties = {
  // In code points.
  maxLength: number;
  value: string;
};

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

// The longest start of `value` of at most `maxLength` code points that ends
// on a grapheme boundary, so a cut never leaves half of a family emoji, a
// flag or a skin-tone emoji; `value` itself when it fits. Segmentation is
// lazy: a long value is read only up to the cut. A first grapheme longer
// than the limit alone (a letter under hundreds of combining marks) is cut
// by code points instead of leaving nothing.
const truncateText = ({ maxLength, value }: Properties): string => {
  let length = 0;
  let end = 0;

  for (const { index, segment } of graphemes.segment(value)) {
    length += Array.from(segment).length;

    if (length > maxLength) {
      return end === 0
        ? Array.from(value).slice(0, maxLength).join("")
        : value.slice(0, end);
    }

    end = index + segment.length;
  }

  return value;
};

export { truncateText };
