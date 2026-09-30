// The alignments a paragraph or heading may have (ADR-0009, decision 3).
// "left" is the default, and sanitizeDocumentContent stores it as no
// alignment at all; "justify" is not offered.
const TEXT_ALIGNMENTS = ["left", "center", "right"] as const;

type TextAlignment = (typeof TEXT_ALIGNMENTS)[number];

export { TEXT_ALIGNMENTS, type TextAlignment };
