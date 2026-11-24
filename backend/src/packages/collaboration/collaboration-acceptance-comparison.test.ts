import {
  applyDocumentContentRepairs,
  checkYjsDocument,
  COLLABORATION_FRAGMENT_NAME,
  CollaborationCloseCode,
  CollaborationYjsMessageType,
  type DocumentContent,
  documentContentToYXmlFragment,
  repairDocumentContent,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { type ICollaborationConnection } from "./libs/interfaces/interfaces";
import {
  type YjsRoomLimits,
  YjsRoom,
} from "./libs/packages/yjs-protocol/yjs-protocol";

// Comparison of four ways a room can accept concurrent changes, on the same
// concurrent-edit scenarios (the "before / after" of ADR-0010, «Уточнение
// 2026-10-06»). Every outcome below is measured on Y.Docs, not assumed:
//
// 1. standard binding: the room relays; each client, like the stock
//    @tiptap/y-tiptap binding, deletes from its Y.Doc an element
//    ProseMirror cannot build;
// 2. rejection: the room checks each change on a trial copy and refuses
//    one whose result breaks the schema (its author is closed); no repair;
// 3. repair on every client: the room relays; every client that sees a
//    schema violation writes the repair into the shared Y.Doc itself;
// 4. this system: the real YjsRoom (trial copy, check, add-only repair by
//    the room alone, broadcast); clients write nothing back.
//
// Delivery is fixed: every participant edits its own copy of the same base,
// the room gets the changes in the order A, B, C and sends each on at once;
// then the clients, in turn, apply one received update each (reacting as
// their strategy says, which goes to the room the same way) until nothing
// is left to deliver.

const DOCUMENT_ID = "00000000-0000-4000-8000-000000000003";

const LIMITS: YjsRoomLimits = {
  awarenessRate: { capacity: 10, rate: 20 },
  keepAliveInterval: 60_000,
  maxAwarenessBytes: 1024,
  maxCommentNoticeBytes: 64,
  maxQueuedBytes: 64 * 1024,
  maxStateBytes: 256 * 1024,
  queryAwarenessInterval: 5000,
  syncRate: { capacity: 1000, rate: 100 },
};

// Nodes a fill (a repair, the trailing paragraph) adds: counted when they
// hold no text.
const FILL_TYPES: ReadonlySet<string> = new Set([
  "listItem",
  "paragraph",
  "tableRow",
  "taskItem",
]);

const MAX_DELIVERY_ROUNDS = 100;

type Change = (fragment: Y.XmlFragment) => void;

type Outcome = {
  // Every client's copy, a closed one's included, reads as the room's.
  isConverged: boolean;
  // The room's document passes the schema with nothing to repair.
  isValid: boolean;
  // Text-free fill nodes (an empty paragraph, list item, row) beyond those
  // of the minimal valid result; 0 when there are fewer.
  extraNodes: number;
  // Characters of the minimal valid result's paragraphs missing from the
  // room's document (whole paragraphs compared).
  lostChars: number;
  // Updates the room refused (their authors closed).
  refusals: number;
  // Characters participants deleted that are back in the room's document.
  restoredChars: number;
};

type StrategyId =
  | "1 standard binding"
  | "2 rejection"
  | "3 repair on every client"
  | "4 room repair (this system)";

type ScenarioId =
  | "S1 list emptied, third adds item"
  | "S2 table cell emptied, third types"
  | "S3 callout emptied, third adds list"
  | "S4 divider at end, two first edits";

interface IScenario {
  content: DocumentContent;
  // Each participant's edit, in the order the room gets them.
  edits: Change[];
}

interface IRoomUnderTest {
  destroy(): void;
  getState(): Uint8Array;
  join(participant: Participant): void;
  receive(participant: Participant, update: Uint8Array): void;
}

interface IStrategy {
  createRoom(content: DocumentContent): IRoomUnderTest;
  // What the client writes into its own Y.Doc after it applied a received
  // update; called inside one transaction of that client.
  react(doc: Y.Doc): void;
}

// A client: its Y.Doc and the Y updates the room sent it, not applied yet.
class Participant implements ICollaborationConnection {
  public readonly accessReadAt = 0;

  public readonly closes: number[] = [];

  public readonly doc = new Y.Doc();

  public readonly inbox: Uint8Array[] = [];

  public readonly role = "editor";

  public readonly sessionTokenHash = "session";

  public readonly userId: string;

  public readonly userName: string;

  public constructor(clientId: number) {
    this.doc.clientID = clientId;
    this.userId = `user-${String(clientId)}`;
    this.userName = `Participant ${String(clientId)}`;
  }

  public get isClosed(): boolean {
    return this.closes.length > 0;
  }

  public close(code: number): void {
    this.closes.push(code);
  }

  // A closed connection gets nothing more. Only document updates are kept:
  // acks and presence change no document.
  public send(message: Uint8Array): void {
    if (this.isClosed) {
      return;
    }

    const decoder = decoding.createDecoder(message);

    if (decoding.readVarUint(decoder) !== CollaborationYjsMessageType.SYNC) {
      return;
    }

    const type = decoding.readVarUint(decoder);

    if (
      type === syncProtocol.messageYjsUpdate ||
      type === syncProtocol.messageYjsSyncStep2
    ) {
      this.inbox.push(decoding.readVarUint8Array(decoder));
    }
  }
}

const fragmentOf = (doc: Y.Doc): Y.XmlFragment => {
  return doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME);
};

const contentOf = (doc: Y.Doc): unknown => {
  return yXmlFragmentToDocumentContent(fragmentOf(doc));
};

const docFromState = (state: Uint8Array): Y.Doc => {
  const doc = new Y.Doc();

  Y.applyUpdate(doc, state);

  return doc;
};

// The update a transaction of `doc` made; null when it changed nothing.
const captureUpdate = (doc: Y.Doc, change: () => void): null | Uint8Array => {
  const updates: Uint8Array[] = [];
  const collect = (update: Uint8Array): void => {
    updates.push(update);
  };

  doc.on("update", collect);
  doc.transact(change);
  doc.off("update", collect);

  return updates.length === 0 ? null : Y.mergeUpdates(updates);
};

const elementAt = (
  fragment: Y.XmlFragment,
  path: readonly number[],
): Y.XmlElement | Y.XmlFragment => {
  let node: Y.XmlElement | Y.XmlFragment = fragment;

  for (const index of path) {
    const child: unknown = node.get(index);

    if (!(child instanceof Y.XmlElement)) {
      throw new Error(`No element at ${path.join(".")}`);
    }

    node = child;
  }

  return node;
};

const paragraphElement = (value: string): Y.XmlElement => {
  const element = new Y.XmlElement("paragraph");

  element.insert(0, [new Y.XmlText(value)]);

  return element;
};

const listItemElement = (value: string): Y.XmlElement => {
  const element = new Y.XmlElement("listItem");

  element.insert(0, [paragraphElement(value)]);

  return element;
};

// The editor's trailing-paragraph rule (StarterKit's TrailingNode, ours
// CollaborationTrailingNode): a local edit to a document that does not end
// with a paragraph also appends an empty one.
const needsTrailingParagraph = (fragment: Y.XmlFragment): boolean => {
  const last: unknown = fragment.get(fragment.length - 1);

  return !(last instanceof Y.XmlElement) || last.nodeName !== "paragraph";
};

// Strategy 1. The stock @tiptap/y-tiptap binding, in createNodeFromYElement's
// catch, runs `el._item.delete(transaction)` on an element ProseMirror
// cannot build; patches/@tiptap__y-tiptap@3.0.9.patch removes exactly that
// line from this system's client. Here the same action is done directly:
// the elements the shared check says need a child (an empty list, cell or
// callout; a list item or callout not opening with a paragraph) are the
// ones ProseMirror cannot build, and each is deleted, deepest first, until
// none is left. The document itself is never deleted.
const dropUnbuildable = (doc: Y.Doc): void => {
  const fragment = fragmentOf(doc);

  for (let round = 0; round < MAX_DELIVERY_ROUNDS; round += 1) {
    const unbuildable = checkYjsDocument(doc)?.repairs.find((repair) => {
      return repair.type === "insert" && repair.path.length > 0;
    });

    if (unbuildable === undefined) {
      return;
    }

    const index = unbuildable.path.at(-1) ?? 0;

    elementAt(fragment, unbuildable.path.slice(0, -1)).delete(index, 1);
  }
};

// Strategy 3: the room's own add-only repair helpers, run by every client.
const repairOnClient = (doc: Y.Doc): void => {
  const checked = checkYjsDocument(doc);

  if (checked !== null && checked.repairs.length > 0) {
    applyDocumentContentRepairs(fragmentOf(doc), checked.repairs);
  }
};

// Strategies 1 and 3: a room that applies every update and sends it on.
// Strategy 2: one that first checks the result on a trial copy and refuses
// an update that leaves the document invalid, repairable or not.
class RelayRoom implements IRoomUnderTest {
  private readonly doc = new Y.Doc();

  private readonly isRejecting: boolean;

  private readonly participants: Participant[] = [];

  public constructor(content: DocumentContent, isRejecting: boolean) {
    this.isRejecting = isRejecting;
    // The document as stored: no trailing paragraph added.
    documentContentToYXmlFragment(content, fragmentOf(this.doc));
  }

  public destroy(): void {
    this.doc.destroy();
  }

  public getState(): Uint8Array {
    return Y.encodeStateAsUpdate(this.doc);
  }

  public join(participant: Participant): void {
    this.participants.push(participant);
    Y.applyUpdate(participant.doc, this.getState());
  }

  public receive(participant: Participant, update: Uint8Array): void {
    if (this.isRejecting && !this.isAcceptable(update)) {
      participant.close(CollaborationCloseCode.INVALID_CHANGE);

      return;
    }

    Y.applyUpdate(this.doc, update);

    for (const other of this.participants) {
      if (other !== participant && !other.isClosed) {
        other.inbox.push(update);
      }
    }
  }

  private isAcceptable(update: Uint8Array): boolean {
    const trial = docFromState(this.getState());

    Y.applyUpdate(trial, update);

    const checked = checkYjsDocument(trial);

    trial.destroy();

    return checked !== null && checked.repairs.length === 0;
  }
}

const syncMessage = (write: (encoder: encoding.Encoder) => void) => {
  const encoder = encoding.createEncoder();

  encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
  write(encoder);

  return encoding.toUint8Array(encoder);
};

// Strategy 4: the production room, driven by y-websocket messages.
class RealRoom implements IRoomUnderTest {
  private readonly room: YjsRoom;

  public constructor(content: DocumentContent) {
    this.room = new YjsRoom(
      {
        content,
        documentId: DOCUMENT_ID,
        onChange: () => {
          return;
        },
        state: null,
        version: 1,
      },
      LIMITS,
    );
  }

  public destroy(): void {
    this.room.destroy();
  }

  public getState(): Uint8Array {
    return this.room.getState();
  }

  // Joined, given the room's document, and its (empty) sync step 2 sent.
  public join(participant: Participant): void {
    this.room.join(participant);
    Y.applyUpdate(participant.doc, this.room.getState());
    this.room.message(
      participant,
      syncMessage((encoder) => {
        encoding.writeVarUint(encoder, syncProtocol.messageYjsSyncStep2);
        encoding.writeVarUint8Array(
          encoder,
          Y.encodeStateAsUpdate(new Y.Doc()),
        );
      }),
    );
    participant.inbox.splice(0);
  }

  public receive(participant: Participant, update: Uint8Array): void {
    this.room.message(
      participant,
      syncMessage((encoder) => {
        syncProtocol.writeUpdate(encoder, update);
      }),
    );
  }
}

const STRATEGIES: Record<StrategyId, IStrategy> = {
  "1 standard binding": {
    createRoom: (content) => new RelayRoom(content, false),
    react: dropUnbuildable,
  },
  "2 rejection": {
    createRoom: (content) => new RelayRoom(content, true),
    react: () => {
      return;
    },
  },
  "3 repair on every client": {
    createRoom: (content) => new RelayRoom(content, false),
    react: repairOnClient,
  },
  // The patched binding writes nothing back; the room repairs.
  "4 room repair (this system)": {
    createRoom: (content) => new RealRoom(content),
    react: () => {
      return;
    },
  },
};

const text = (value: string) => {
  return { type: "text" as const, text: value };
};

const paragraph = (value: string) => {
  return { type: "paragraph" as const, content: [text(value)] };
};

const CELL_ATTRS = { colspan: 1, colwidth: null, rowspan: 1 };

// The second child of the document: the list, table or callout every
// scenario edits.
const target = (fragment: Y.XmlFragment): Y.XmlElement => {
  return fragment.get(1) as Y.XmlElement;
};

const firstCell = (fragment: Y.XmlFragment): Y.XmlElement => {
  return elementAt(fragment, [1, 0, 0]) as Y.XmlElement;
};

const firstText = (fragment: Y.XmlFragment): Y.XmlText => {
  return (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;
};

const SCENARIOS: Record<ScenarioId, IScenario> = {
  // A deletes item 1, B item 2, C appends a third item with text.
  "S1 list emptied, third adds item": {
    content: {
      type: "doc",
      content: [
        paragraph("Above"),
        {
          type: "bulletList",
          content: [
            { type: "listItem", content: [paragraph("one")] },
            { type: "listItem", content: [paragraph("two")] },
          ],
        },
        paragraph("Below"),
      ],
    },
    edits: [
      (fragment) => {
        target(fragment).delete(0, 1);
      },
      (fragment) => {
        target(fragment).delete(1, 1);
      },
      (fragment) => {
        target(fragment).insert(2, [listItemElement("C item")]);
      },
    ],
  },
  // A cell of two paragraphs: A and B delete one each, C types a new
  // paragraph into the same cell.
  "S2 table cell emptied, third types": {
    content: {
      type: "doc",
      content: [
        paragraph("Above"),
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                {
                  type: "tableCell",
                  attrs: CELL_ATTRS,
                  content: [paragraph("one"), paragraph("two")],
                },
                {
                  type: "tableCell",
                  attrs: CELL_ATTRS,
                  content: [paragraph("next")],
                },
              ],
            },
          ],
        },
        paragraph("Below"),
      ],
    },
    edits: [
      (fragment) => {
        firstCell(fragment).delete(0, 1);
      },
      (fragment) => {
        firstCell(fragment).delete(1, 1);
      },
      (fragment) => {
        firstCell(fragment).insert(2, [paragraphElement("C cell")]);
      },
    ],
  },
  // A callout of two paragraphs: A and B delete one each, C appends a list
  // to it. Merged, the callout opens with the list, which the schema
  // refuses ("paragraph block*"), so even the minimal result has a fill.
  "S3 callout emptied, third adds list": {
    content: {
      type: "doc",
      content: [
        paragraph("Above"),
        {
          type: "callout",
          attrs: { variant: "info" },
          content: [paragraph("one"), paragraph("two")],
        },
        paragraph("Below"),
      ],
    },
    edits: [
      (fragment) => {
        target(fragment).delete(0, 1);
      },
      (fragment) => {
        target(fragment).delete(1, 1);
      },
      (fragment) => {
        const list = new Y.XmlElement("bulletList");

        list.insert(0, [listItemElement("C note")]);
        target(fragment).insert(2, [list]);
      },
    ],
  },
  // A document stored ending with a divider (see "a document that ends
  // with a divider gets an empty paragraph after it" in
  // collaboration.test.ts). A and B make their first edit at once; each
  // editor's trailing-paragraph rule appends a paragraph unless the room
  // already has one.
  "S4 divider at end, two first edits": {
    content: {
      type: "doc",
      content: [paragraph("Body"), { type: "horizontalRule" }],
    },
    edits: [
      (fragment) => {
        firstText(fragment).insert(0, "A");
      },
      (fragment) => {
        firstText(fragment).insert(0, "B");
      },
    ],
  },
};

// The merge of every participant's edit, as intended, with the shared
// repair applied once and the trailing-paragraph rule: the smallest valid
// document that loses nothing.
const getMinimalResult = (base: Uint8Array, intents: Uint8Array[]) => {
  const doc = docFromState(Y.mergeUpdates([base, ...intents]));
  const repaired = repairDocumentContent(contentOf(doc)) as DocumentContent;

  doc.destroy();

  const last = repaired.content.at(-1);

  return last?.type === "paragraph"
    ? repaired
    : { ...repaired, content: [...repaired.content, { type: "paragraph" }] };
};

const isJsonObject = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

const textOf = (node: unknown): string => {
  if (!isJsonObject(node)) {
    return "";
  }

  const own = typeof node["text"] === "string" ? node["text"] : "";
  const children = Array.isArray(node["content"]) ? node["content"] : [];

  return own + children.map(textOf).join("");
};

// Top-most fill nodes that hold no text (an empty list item counts once,
// not with its paragraph).
const countEmptyFills = (node: unknown): number => {
  if (!isJsonObject(node)) {
    return 0;
  }

  if (
    typeof node["type"] === "string" &&
    FILL_TYPES.has(node["type"]) &&
    textOf(node) === ""
  ) {
    return 1;
  }

  const children = Array.isArray(node["content"]) ? node["content"] : [];

  return children.reduce<number>((sum, child) => {
    return sum + countEmptyFills(child);
  }, 0);
};

// The text of every paragraph, in document order; empty ones left out.
const getParagraphTexts = (node: unknown): string[] => {
  if (!isJsonObject(node)) {
    return [];
  }

  if (node["type"] === "paragraph") {
    const value = textOf(node);

    return value === "" ? [] : [value];
  }

  const children = Array.isArray(node["content"]) ? node["content"] : [];

  return children.flatMap(getParagraphTexts);
};

// The paragraph texts of `from` that `to` lacks, compared as multisets.
const getMissingTexts = (
  from: readonly string[],
  to: readonly string[],
): string[] => {
  const available = [...to];

  return from.filter((value) => {
    const index = available.indexOf(value);

    if (index === -1) {
      return true;
    }

    available.splice(index, 1);

    return false;
  });
};

const countChars = (texts: readonly string[]): number => {
  return texts.reduce((sum, value) => sum + value.length, 0);
};

const rooms: IRoomUnderTest[] = [];

afterEach(() => {
  for (const room of rooms.splice(0)) {
    room.destroy();
  }
});

const run = (scenario: IScenario, strategy: IStrategy): Outcome => {
  const room = strategy.createRoom(scenario.content);

  rooms.push(room);

  const base = room.getState();
  const participants = scenario.edits.map((_, index) => {
    const participant = new Participant(index + 1);

    room.join(participant);

    return participant;
  });
  // Each participant edits its own copy of the base; the trailing
  // paragraph, when the editor adds one, comes in a transaction of its own
  // so the minimal result can leave it out.
  const intents: Uint8Array[] = [];
  const sent = scenario.edits.map((change, index) => {
    const { doc } = participants[index] as Participant;
    const intent = captureUpdate(doc, () => {
      change(fragmentOf(doc));
    }) as Uint8Array;
    const fill = captureUpdate(doc, () => {
      const fragment = fragmentOf(doc);

      if (needsTrailingParagraph(fragment)) {
        fragment.insert(fragment.length, [new Y.XmlElement("paragraph")]);
      }
    });

    intents.push(intent);

    return fill === null ? intent : Y.mergeUpdates([intent, fill]);
  });

  for (const [index, update] of sent.entries()) {
    room.receive(participants[index] as Participant, update);
  }

  for (let round = 0; round < MAX_DELIVERY_ROUNDS; round += 1) {
    const active = participants.filter((participant) => {
      return !participant.isClosed && participant.inbox.length > 0;
    });

    if (active.length === 0) {
      break;
    }

    for (const participant of active) {
      const update = participant.inbox.shift() as Uint8Array;

      Y.applyUpdate(participant.doc, update, "room");

      const reaction = captureUpdate(participant.doc, () => {
        strategy.react(participant.doc);
      });

      if (reaction !== null) {
        room.receive(participant, reaction);
      }
    }
  }

  const final = docFromState(room.getState());
  const finalContent = contentOf(final);
  const checked = checkYjsDocument(final);
  const minimal = getMinimalResult(base, intents);
  const before = getParagraphTexts(contentOf(docFromState(base)));
  const after = getParagraphTexts(finalContent);
  const expected = getParagraphTexts(minimal);
  const surplus = getMissingTexts(after, expected);
  const notDeleted = getMissingTexts(
    surplus,
    getMissingTexts(before, expected),
  );

  final.destroy();

  return {
    isConverged: participants.every((participant) => {
      return Bun.deepEquals(contentOf(participant.doc), finalContent);
    }),
    isValid: checked !== null && checked.repairs.length === 0,
    // Fewer fills than the minimal result (a container deleted, a deletion
    // refused) shows in the other columns, not as a negative count here.
    extraNodes: Math.max(
      0,
      countEmptyFills(finalContent) - countEmptyFills(minimal),
    ),
    lostChars: countChars(getMissingTexts(expected, after)),
    refusals: participants.reduce((sum, participant) => {
      return sum + participant.closes.length;
    }, 0),
    // Deleted by a participant (in the base, not in the minimal result)
    // and back in the final document.
    restoredChars: countChars(surplus) - countChars(notDeleted),
  };
};

// The measured matrix: rows are scenarios, columns strategies. A value
// here that the run does not reproduce fails its test.
const EXPECTED: Record<ScenarioId, Record<StrategyId, Outcome>> = {
  "S1 list emptied, third adds item": {
    "1 standard binding": {
      isConverged: true,
      isValid: true,
      extraNodes: 0,
      lostChars: 6,
      refusals: 0,
      restoredChars: 0,
    },
    "2 rejection": {
      isConverged: false,
      isValid: true,
      extraNodes: 0,
      lostChars: 0,
      refusals: 1,
      restoredChars: 3,
    },
    "3 repair on every client": {
      isConverged: true,
      isValid: true,
      extraNodes: 2,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
    "4 room repair (this system)": {
      isConverged: true,
      isValid: true,
      extraNodes: 1,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
  },
  "S2 table cell emptied, third types": {
    "1 standard binding": {
      isConverged: true,
      isValid: true,
      extraNodes: 0,
      lostChars: 6,
      refusals: 0,
      restoredChars: 0,
    },
    "2 rejection": {
      isConverged: false,
      isValid: true,
      extraNodes: 0,
      lostChars: 0,
      refusals: 1,
      restoredChars: 3,
    },
    "3 repair on every client": {
      isConverged: true,
      isValid: true,
      extraNodes: 2,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
    "4 room repair (this system)": {
      isConverged: true,
      isValid: true,
      extraNodes: 1,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
  },
  "S3 callout emptied, third adds list": {
    "1 standard binding": {
      isConverged: true,
      isValid: true,
      extraNodes: 0,
      lostChars: 6,
      refusals: 0,
      restoredChars: 0,
    },
    "2 rejection": {
      isConverged: false,
      isValid: true,
      extraNodes: 0,
      lostChars: 0,
      refusals: 1,
      restoredChars: 3,
    },
    "3 repair on every client": {
      isConverged: true,
      isValid: true,
      extraNodes: 2,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
    "4 room repair (this system)": {
      isConverged: true,
      isValid: true,
      extraNodes: 0,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
  },
  "S4 divider at end, two first edits": {
    "1 standard binding": {
      isConverged: true,
      isValid: true,
      extraNodes: 1,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
    "2 rejection": {
      isConverged: true,
      isValid: true,
      extraNodes: 1,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
    "3 repair on every client": {
      isConverged: true,
      isValid: true,
      extraNodes: 1,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
    "4 room repair (this system)": {
      isConverged: true,
      isValid: true,
      extraNodes: 0,
      lostChars: 0,
      refusals: 0,
      restoredChars: 0,
    },
  },
};

describe("acceptance comparison: four strategies on the same concurrent edits", () => {
  for (const [scenarioId, scenario] of Object.entries(SCENARIOS)) {
    for (const [strategyId, strategy] of Object.entries(STRATEGIES)) {
      test(`${scenarioId} × ${strategyId}`, () => {
        expect(run(scenario, strategy)).toEqual(
          EXPECTED[scenarioId as ScenarioId][strategyId as StrategyId],
        );
      });
    }
  }
});
