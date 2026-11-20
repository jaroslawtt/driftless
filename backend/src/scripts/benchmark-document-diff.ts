import {
  type DocumentBlockNode,
  type DocumentContent,
  type DocumentDiff,
  diffDocumentContent,
} from "@shared/index";

// Cost of diffDocumentContent (ADR-0027, decision 4; ticket version-diff/02).
// Not part of `bun test`, and it needs no database:
// `pnpm --filter @driftless/backend bench:document-diff`. Two documents of
// about 955 KB of JSON, the generator of benchmark-document-history.ts
// ("bench": 7300 paragraphs) and a mixed one (headings, lists, checklists,
// tables, code, quotes, callouts, bold text), and the ADR's scenarios on
// each. Every figure is milliseconds per call: median and p95 over the runs;
// each run diffs fresh copies, and the hashing is inside the time.

const PARAGRAPH =
  "The quick brown fox jumps over the lazy dog while the editor keeps ";
const TARGET_BYTES = 955_000;
const RUNS = 15;
const SLOW_RUNS = 5;
const SLOW_MS = 1000;

const text = (value: string) => ({ type: "text" as const, text: value });

const paragraph = (value: string): DocumentBlockNode => ({
  type: "paragraph",
  content: [text(value)],
});

const buildBench = (paragraphs: number): DocumentContent => ({
  type: "doc",
  content: Array.from({ length: paragraphs }, (_, index) =>
    paragraph(`${PARAGRAPH}${index}`),
  ),
});

const buildMixed = (): DocumentContent => {
  const content: DocumentBlockNode[] = [];
  let section = 0;

  while (JSON.stringify({ type: "doc", content }).length < TARGET_BYTES) {
    const label = `section ${section}`;
    const item = (value: string) => ({
      type: "listItem" as const,
      content: [paragraph(`${value} ${PARAGRAPH}`)] as [
        ReturnType<typeof paragraph> & { type: "paragraph" },
      ],
    });
    const cell = (value: string) => ({
      type: "tableCell" as const,
      attrs: { colspan: 1, rowspan: 1, colwidth: null },
      content: [paragraph(value) as { type: "paragraph" }],
    });

    content.push(
      {
        type: "heading",
        attrs: { level: 2 },
        content: [text(`Heading of ${label}`)],
      },
      paragraph(`${PARAGRAPH} first of ${label}`),
      {
        type: "paragraph",
        content: [
          text(`${PARAGRAPH} second of ${label}, `),
          { ...text("bold part"), marks: [{ type: "bold" }] },
          text(` and the rest of it ${section}`),
        ],
      },
      {
        type: "bulletList",
        content: [item("one"), item("two"), item("three"), item("four")],
      },
      {
        type: "table",
        content: Array.from({ length: 4 }, (_, row) => ({
          type: "tableRow" as const,
          content: [
            cell(`r${row} c0 ${label}`),
            cell(`r${row} c1 ${PARAGRAPH}`),
            cell(`r${row} c2 ${section}`),
          ],
        })),
      },
      {
        type: "codeBlock",
        attrs: { language: "typescript" },
        content: [
          {
            type: "text",
            text: Array.from(
              { length: 10 },
              (_, line) => `const value${line} = compute(${line}, ${section});`,
            ).join("\n"),
          },
        ],
      },
      {
        type: "blockquote",
        content: [paragraph(`Quote ${PARAGRAPH}${label}`)],
      },
      {
        type: "taskList",
        content: [
          {
            type: "taskItem",
            attrs: { checked: section % 2 === 0 },
            content: [
              paragraph(`Task ${PARAGRAPH}${label}`) as { type: "paragraph" },
            ],
          },
        ],
      },
      {
        type: "callout",
        attrs: { variant: "info" },
        content: [
          paragraph(`Callout ${PARAGRAPH}${label}`) as { type: "paragraph" },
        ],
      },
    );
    section += 1;
  }

  return { type: "doc", content };
};

type Mapper = (value: string) => string;

const mapText = (node: unknown, map: Mapper): void => {
  if (Array.isArray(node)) {
    for (const item of node) {
      mapText(item, map);
    }
  } else if (typeof node === "object" && node !== null) {
    const record = node as { text?: unknown; content?: unknown };

    if (typeof record.text === "string") {
      record.text = map(record.text);
    }

    mapText(record.content, map);
  }
};

const rewrite: Mapper = (value) => {
  return value
    .split(" ")
    .map((word, index) => (index % 2 === 0 ? `${word}${index}` : word))
    .join(" ");
};

const changeOneWord: Mapper = (value) => value.replace("fox", "cat");

const clone = (content: DocumentContent): DocumentContent =>
  structuredClone(content);

type Scenario = {
  name: string;
  edit: (content: DocumentContent) => DocumentContent;
};

const everyNth = (content: DocumentContent, step: number, map: Mapper) => {
  content.content.forEach((block, index) => {
    if (index % step === 0) {
      mapText(block, map);
    }
  });

  return content;
};

const scenarios: Scenario[] = [
  {
    name: "one word edit",
    edit: (content) => {
      const middle = content.content
        .slice(Math.floor(content.content.length / 2))
        .find((block) => block.type === "paragraph");

      mapText(middle, changeOneWord);

      return content;
    },
  },
  {
    name: "10 % of blocks",
    edit: (content) => everyNth(content, 10, rewrite),
  },
  {
    name: "almost all changed",
    edit: (content) => {
      mapText(content.content, rewrite);

      return content;
    },
  },
  {
    name: "sections reordered",
    edit: (content) => {
      const cut = Math.floor(content.content.length * 0.3);

      return {
        type: "doc",
        content: [
          ...content.content.slice(cut),
          ...content.content.slice(0, cut),
        ],
      };
    },
  },
];

const percentile = (values: number[], fraction: number): number => {
  const sorted = values.toSorted((a, b) => a - b);

  return (
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * fraction))] ??
    0
  );
};

const measure = (
  label: string,
  before: DocumentContent,
  makeAfter: () => DocumentContent,
): void => {
  const samples: number[] = [];
  let last: DocumentDiff | null = null;
  let runs = RUNS;

  for (let index = 0; index < runs; index += 1) {
    const first = clone(before);
    const second = makeAfter();
    const started = performance.now();

    last = diffDocumentContent(first, second);
    samples.push(performance.now() - started);

    if (index === 0 && samples[0] !== undefined && samples[0] > SLOW_MS) {
      runs = SLOW_RUNS;
    }
  }

  const summary = last?.summary;
  const replaced = countReplaced(last?.blocks ?? []);

  console.log(
    `${label.padEnd(58)} median ${percentile(samples, 0.5).toFixed(1).padStart(7)} / p95 ${percentile(samples, 0.95).toFixed(1).padStart(7)} ms (n=${runs}; +${summary?.insertions} -${summary?.deletions} fmt ${summary?.formatting}; limited=${last?.limited}; replaced=${replaced})`,
  );
};

const countReplaced = (blocks: DocumentDiff["blocks"]): number => {
  let count = 0;

  for (const block of blocks) {
    if (block.kind === "modify") {
      if (block.body.type === "replaced") {
        count += 1;
      } else if (block.body.type === "children") {
        count += countReplaced(block.body.children);
      }
    }
  }

  return count;
};

const documents: { name: string; content: DocumentContent }[] = [
  { name: "bench", content: buildBench(7300) },
  { name: "mixed", content: buildMixed() },
];

console.log(
  `diffDocumentContent, ${process.versions["bun"] ? `Bun ${process.versions["bun"]}` : `Node ${process.version}`}`,
);

for (const { name, content } of documents) {
  console.log(`${name}: ${JSON.stringify(content).length} bytes of JSON`);

  for (const scenario of scenarios) {
    measure(`${name}, ${scenario.name}`, content, () =>
      scenario.edit(clone(content)),
    );
  }
}

const longParagraphs = (count: number, bytes: number): DocumentContent => ({
  type: "doc",
  content: Array.from({ length: count }, (_, index) =>
    paragraph(`p${index} ${PARAGRAPH}`.repeat(Math.ceil(bytes / 70))),
  ),
});

for (const [count, bytes] of [
  [100, 9500],
  [1, 20_000],
  [1, 150_000],
] as const) {
  const content = longParagraphs(count, bytes);

  measure(
    `${count} paragraph(s) of ${bytes} bytes, all rewritten`,
    content,
    () => {
      const copy = clone(content);

      mapText(copy.content, rewrite);

      return copy;
    },
  );
}
