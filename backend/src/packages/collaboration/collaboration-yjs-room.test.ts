import {
  COLLABORATION_FRAGMENT_NAME,
  CollaborationCloseCode,
  CollaborationYjsMessageType,
  checkYjsDocument,
  type DocumentAccessValue,
  type DocumentContent,
  getPresenceColor,
  UserValidationRule,
  yXmlFragmentToDocumentContent,
} from "@shared/index";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import * as decoding from "lib0/decoding";
import * as encoding from "lib0/encoding";
import * as awarenessProtocol from "y-protocols/awareness";
import * as syncProtocol from "y-protocols/sync";
import * as Y from "yjs";
import { CollaborationRoomUnreadableError } from "./libs/exceptions/exceptions";
import { type ICollaborationConnection } from "./libs/interfaces/interfaces";
import {
  getSeedClientId,
  getStateGrowthBound,
  SEED_CONVERTER_VERSION,
} from "./libs/packages/yjs-protocol/libs/helpers/helpers";
import {
  type YjsRoomLimits,
  YjsRoom,
} from "./libs/packages/yjs-protocol/yjs-protocol";

// One Yjs room without a socket (ADR-0010, «Уточнение 2026-10-06»): clients
// are Y.Docs whose messages the test carries by hand.

const DOCUMENT_ID = "00000000-0000-4000-8000-000000000002";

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

const text = (value: string): { text: string; type: "text" } => {
  return { type: "text", text: value };
};

const paragraph = (value: string) => {
  return { type: "paragraph" as const, content: [text(value)] };
};

const CONTENT: DocumentContent = {
  type: "doc",
  content: [paragraph("Start")],
};

class Client implements ICollaborationConnection {
  public readonly closes: number[] = [];

  public readonly doc = new Y.Doc();

  public readonly inbox: Uint8Array[] = [];

  public readonly role: DocumentAccessValue;

  public readonly accessReadAt = 0;

  public readonly sessionTokenHash = "session";

  public readonly userId: string;

  public readonly userName: string;

  public readonly avatarVersion: null | number;

  public constructor(
    role: DocumentAccessValue = "editor",
    {
      avatarVersion = null,
      userId = "user",
      userName = "Ada Lovelace",
    }: {
      avatarVersion?: null | number;
      userId?: string;
      userName?: string;
    } = {},
  ) {
    this.role = role;
    this.userId = userId;
    this.userName = userName;
    this.avatarVersion = avatarVersion;
  }

  public close(code: number): void {
    this.closes.push(code);
  }

  public send(message: Uint8Array): void {
    this.inbox.push(message);
  }
}

const rooms: YjsRoom[] = [];

afterEach(() => {
  for (const room of rooms.splice(0)) {
    room.destroy();
  }
});

const createRoom = (
  limits: Partial<YjsRoomLimits> = {},
  content: DocumentContent = CONTENT,
): { changes: number[]; room: YjsRoom } => {
  const changes: number[] = [];
  const room = new YjsRoom(
    {
      content,
      documentId: DOCUMENT_ID,
      onChange: () => {
        changes.push(Date.now());
      },
      state: null,
      version: 1,
    },
    { ...LIMITS, ...limits },
  );

  rooms.push(room);

  return { changes, room };
};

const syncMessage = (write: (encoder: encoding.Encoder) => void) => {
  const encoder = encoding.createEncoder();

  encoding.writeVarUint(encoder, CollaborationYjsMessageType.SYNC);
  write(encoder);

  return encoding.toUint8Array(encoder);
};

const updateMessage = (update: Uint8Array): Uint8Array => {
  return syncMessage((encoder) => {
    syncProtocol.writeUpdate(encoder, update);
  });
};

const step2Message = (update: Uint8Array): Uint8Array => {
  return syncMessage((encoder) => {
    encoding.writeVarUint(encoder, syncProtocol.messageYjsSyncStep2);
    encoding.writeVarUint8Array(encoder, update);
  });
};

// The client applies every sync message the room sent it; the rest (acks,
// presence) stay counted by type.
const deliver = (client: Client): number[] => {
  const types: number[] = [];

  for (const message of client.inbox.splice(0)) {
    const decoder = decoding.createDecoder(message);
    const type = decoding.readVarUint(decoder);

    types.push(type);

    if (type === CollaborationYjsMessageType.SYNC) {
      syncProtocol.readSyncMessage(
        decoder,
        encoding.createEncoder(),
        client.doc,
        "room",
      );
    }
  }

  return types;
};

// Joined, given the room's document, and its (empty) sync step 2 sent.
const join = (
  room: YjsRoom,
  role?: DocumentAccessValue,
  user?: { avatarVersion?: null | number; userId?: string; userName?: string },
): Client => {
  const client = new Client(role, user);

  room.join(client);
  Y.applyUpdate(client.doc, room.getState());
  client.inbox.splice(0);
  room.message(client, step2Message(Y.encodeStateAsUpdate(new Y.Doc())));
  client.inbox.splice(0);

  return client;
};

// The update a change of the client's document makes.
const edit = (client: Client, change: (fragment: Y.XmlFragment) => void) => {
  const updates: Uint8Array[] = [];
  const collect = (update: Uint8Array): void => {
    updates.push(update);
  };

  client.doc.on("update", collect);
  client.doc.transact(() => {
    change(client.doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME));
  });
  client.doc.off("update", collect);

  return Y.mergeUpdates(updates);
};

const appendParagraph = (fragment: Y.XmlFragment, value: string): void => {
  const element = new Y.XmlElement("paragraph");

  element.insert(0, [new Y.XmlText(value)]);
  fragment.insert(fragment.length, [element]);
};

// The room's document as a fresh Y.Doc.
const reread = (room: YjsRoom): Y.Doc => {
  const doc = new Y.Doc();

  Y.applyUpdate(doc, room.getState());

  return doc;
};

const contentOf = (doc: Y.Doc): unknown => {
  return yXmlFragmentToDocumentContent(
    doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME),
  );
};

describe("YjsRoom: what the content check cannot see is refused", () => {
  test("an update waiting for structs the room lacks is closed with 4422", () => {
    const { room } = createRoom();
    const client = join(room);

    edit(client, (fragment) => {
      appendParagraph(fragment, "first");
    });

    const second = edit(client, (fragment) => {
      appendParagraph(fragment, "second");
    });

    // Only the second: it builds on the first, which the room never got.
    room.message(client, updateMessage(second));

    expect(client.closes).toEqual([4422]);
    expect(contentOf(reread(room))).toEqual({
      type: "doc",
      content: [paragraph("Start")],
    });
  });

  test("attributes on a Y.XmlText are closed with 4422", () => {
    const { room } = createRoom();
    const client = join(room);
    const update = edit(client, (fragment) => {
      const element = new Y.XmlElement("paragraph");
      const run = new Y.XmlText("x");

      element.insert(0, [run]);
      fragment.insert(fragment.length, [element]);
      run.setAttribute("payload", "x".repeat(1000));
    });

    room.message(client, updateMessage(update));

    expect(client.closes).toEqual([4422]);
  });

  test("a key on the document fragment itself or another root type is closed with 4422", () => {
    for (const write of [
      (doc: Y.Doc) => {
        doc.getMap(COLLABORATION_FRAGMENT_NAME).set("hidden", "x");
      },
      (doc: Y.Doc) => {
        doc.getMap("other").set("hidden", "x");
      },
    ]) {
      const { room } = createRoom();
      const client = new Client();
      const updates: Uint8Array[] = [];

      room.join(client);
      room.message(client, step2Message(Y.encodeStateAsUpdate(new Y.Doc())));

      const doc = new Y.Doc();

      Y.applyUpdate(doc, room.getState());
      doc.on("update", (update: Uint8Array) => {
        updates.push(update);
      });
      write(doc);
      room.message(client, updateMessage(Y.mergeUpdates(updates)));

      expect(client.closes).toEqual([4422]);
    }
  });

  test("a change past maxStateBytes is closed with 4413", () => {
    const { room } = createRoom({ maxStateBytes: 4096 });
    const client = join(room);
    const update = edit(client, (fragment) => {
      appendParagraph(fragment, "x".repeat(5000));
    });

    room.message(client, updateMessage(update));

    expect(client.closes).toEqual([4413]);
  });

  test("deletions count toward the limit: insert and delete cycles end in 4413", () => {
    const { room } = createRoom({ maxStateBytes: 1024 });
    const closes: number[] = [];

    // Each cycle from a new client, as reconnecting tabs are: deleted
    // content of different clients leaves records that do not merge.
    for (let cycle = 0; cycle < 500 && closes.length === 0; cycle += 1) {
      const client = join(room);

      for (const change of [
        (fragment: Y.XmlFragment) => {
          appendParagraph(fragment, `cycle ${String(cycle)}`);
        },
        (fragment: Y.XmlFragment) => {
          fragment.delete(fragment.length - 1, 1);
        },
      ]) {
        room.message(client, updateMessage(edit(client, change)));
      }

      closes.push(...client.closes);
      room.leave(client);
    }

    expect(closes).toEqual([4413]);
    expect(room.getState().length).toBeLessThanOrEqual(1024);
    expect(contentOf(reread(room))).toEqual({
      type: "doc",
      content: [paragraph("Start")],
    });
  });
});

describe("YjsRoom: a viewer's change (ticket collaboration/05)", () => {
  test("a viewer's sync step 2 and update with nothing new stay; one with a change is closed with 4000, not applied or sent", () => {
    const { changes, room } = createRoom();
    const editor = join(room, "editor", { userId: "editor" });
    const viewer = join(room, "viewer", { userId: "viewer" });

    // A deletion in the room's history comes back in every step 2.
    room.message(
      editor,
      updateMessage(
        edit(editor, (fragment) => {
          appendParagraph(fragment, "gone");
        }),
      ),
    );
    room.message(
      editor,
      updateMessage(
        edit(editor, (fragment) => {
          fragment.delete(fragment.length - 1, 1);
        }),
      ),
    );
    deliver(viewer);
    room.message(viewer, step2Message(Y.encodeStateAsUpdate(viewer.doc)));
    room.message(viewer, updateMessage(Y.encodeStateAsUpdate(viewer.doc)));
    // An empty update: no struct, no delete set.
    room.message(viewer, updateMessage(new Uint8Array([0, 0])));

    expect(viewer.closes).toEqual([]);

    const before = changes.length;

    editor.inbox.splice(0);
    room.message(
      viewer,
      updateMessage(
        edit(viewer, (fragment) => {
          appendParagraph(fragment, "from the viewer");
        }),
      ),
    );

    expect(viewer.closes).toEqual([CollaborationCloseCode.ROLE_CHANGED]);
    expect(changes).toHaveLength(before);
    expect(editor.inbox).toEqual([]);
    expect(JSON.stringify(contentOf(reread(room)))).not.toContain(
      "from the viewer",
    );
  });

  test("setRole to viewer: the next change is closed with 4000 instead of applied", () => {
    const { room } = createRoom();
    const lowered = join(room, "editor");

    room.setRole(lowered, "viewer");
    room.message(
      lowered,
      updateMessage(
        edit(lowered, (fragment) => {
          appendParagraph(fragment, "too late");
        }),
      ),
    );

    expect(lowered.closes).toEqual([CollaborationCloseCode.ROLE_CHANGED]);
    expect(JSON.stringify(contentOf(reread(room)))).not.toContain("too late");
  });
});

describe("YjsRoom: comment notices (ticket comments/03)", () => {
  const THREAD_ID = "00000000-0000-4000-8000-0000000000aa";

  const readNotice = (message: Uint8Array) => {
    const decoder = decoding.createDecoder(message);

    return {
      type: decoding.readVarUint(decoder),
      threadId: decoding.readVarString(decoder),
      version: decoding.readVarUint(decoder),
      flags: decoding.readVarUint(decoder),
      rest: decoding.hasContent(decoder),
    };
  };

  test("every connection gets type 5 with the thread, version and flag; a viewer too; the message is short and has no text", () => {
    const { room } = createRoom();
    const editor = join(room, "editor", { userId: "editor" });
    const viewer = join(room, "viewer", { userId: "viewer" });

    room.announceComment({ deleted: false, threadId: THREAD_ID, version: 7 });
    room.announceComment({ deleted: true, threadId: THREAD_ID, version: 8 });

    for (const client of [editor, viewer]) {
      expect(client.inbox.map(readNotice)).toEqual([
        {
          flags: 0,
          rest: false,
          threadId: THREAD_ID,
          type: CollaborationYjsMessageType.COMMENTS,
          version: 7,
        },
        {
          flags: 1,
          rest: false,
          threadId: THREAD_ID,
          type: 5,
          version: 8,
        },
      ]);
      expect(client.inbox[0]?.length).toBeLessThanOrEqual(64);
    }
  });

  test("a connection the room closed gets nothing", () => {
    const { room } = createRoom();
    const viewer = join(room, "viewer", { userId: "viewer" });
    const editor = join(room, "editor", { userId: "editor" });

    // A viewer's change closes it with 4000.
    room.message(
      viewer,
      updateMessage(
        edit(viewer, (fragment) => {
          appendParagraph(fragment, "not allowed");
        }),
      ),
    );
    viewer.inbox.splice(0);
    editor.inbox.splice(0);

    expect(viewer.closes).toEqual([CollaborationCloseCode.ROLE_CHANGED]);

    room.announceComment({ deleted: false, threadId: THREAD_ID, version: 1 });

    expect(viewer.inbox).toEqual([]);
    expect(editor.inbox).toHaveLength(1);
  });

  test("a type 5 from a client is ignored: nobody is told, nobody is closed, nothing changes", () => {
    const { changes, room } = createRoom();
    const writer = join(room, "editor", { userId: "writer" });
    const other = join(room, "editor", { userId: "other" });
    const forged = encoding.createEncoder();

    encoding.writeVarUint(forged, CollaborationYjsMessageType.COMMENTS);
    encoding.writeVarString(forged, THREAD_ID);
    encoding.writeVarUint(forged, 99);
    encoding.writeVarUint(forged, 1);
    room.message(writer, encoding.toUint8Array(forged));

    expect(writer.closes).toEqual([]);
    expect(other.inbox).toEqual([]);
    expect(writer.inbox).toEqual([]);
    expect(changes).toEqual([]);
  });

  test("a notice over the size limit is not sent, and logged once without the thread", () => {
    const { room } = createRoom({ maxCommentNoticeBytes: 10 });
    const editor = join(room, "editor");
    const warn = spyOn(console, "warn").mockImplementation(() => {});

    try {
      room.announceComment({ deleted: false, threadId: THREAD_ID, version: 1 });
      room.announceComment({ deleted: false, threadId: THREAD_ID, version: 2 });

      expect(editor.inbox).toEqual([]);
      expect(warn).toHaveBeenCalledTimes(1);
      expect(JSON.stringify(warn.mock.calls)).not.toContain(THREAD_ID);
    } finally {
      warn.mockRestore();
    }
  });

  test("the notice does not disturb the sync: an edit after it is accepted and acknowledged", () => {
    const { changes, room } = createRoom();
    const editor = join(room, "editor");

    room.announceComment({ deleted: false, threadId: THREAD_ID, version: 1 });
    editor.inbox.splice(0);
    room.message(
      editor,
      updateMessage(
        edit(editor, (fragment) => {
          appendParagraph(fragment, "typed");
        }),
      ),
    );

    expect(deliver(editor)).toEqual([CollaborationYjsMessageType.ACK]);
    expect(changes).toHaveLength(1);
  });
});

describe("YjsRoom: limits of one connection", () => {
  test("updates sent before the first sync step 2 wait for it", () => {
    const { room } = createRoom();
    const client = new Client();

    room.join(client);
    Y.applyUpdate(client.doc, room.getState());

    // Offline work, then typing on top of it, both before the step 2.
    const offline = edit(client, (fragment) => {
      appendParagraph(fragment, "offline");
    });
    const typed = edit(client, (fragment) => {
      appendParagraph(fragment, "typed");
    });

    room.message(client, updateMessage(typed));
    room.message(client, step2Message(offline));

    expect(client.closes).toEqual([]);
    expect(contentOf(reread(room))).toEqual({
      type: "doc",
      content: [paragraph("Start"), paragraph("offline"), paragraph("typed")],
    });
  });

  test("updates held past maxQueuedBytes close with 4413", () => {
    const { room } = createRoom({ maxQueuedBytes: 100 });
    const client = new Client();

    room.join(client);
    room.message(
      client,
      updateMessage(
        edit(client, (fragment) => {
          appendParagraph(fragment, "x".repeat(200));
        }),
      ),
    );

    expect(client.closes).toEqual([4413]);
  });

  test("only the first sync step 1 is answered", () => {
    const { room } = createRoom();
    const client = join(room);
    const step1 = syncMessage((encoder) => {
      syncProtocol.writeSyncStep1(encoder, client.doc);
    });

    room.message(client, step1);
    room.message(client, step1);

    expect(client.inbox).toHaveLength(1);
  });

  test("a request for presence is answered at most once per interval", () => {
    const { room } = createRoom();
    const client = join(room);
    const query = new Uint8Array([CollaborationYjsMessageType.QUERY_AWARENESS]);

    room.message(client, query);
    room.message(client, query);

    expect(client.inbox).toHaveLength(1);
  });

  test("presence goes to the others, not back to its author; a large one closes with 4413", () => {
    const { room } = createRoom();
    const author = join(room);
    const other = join(room);
    const awareness = new awarenessProtocol.Awareness(author.doc);
    const message = (state: Record<string, unknown>): Uint8Array => {
      awareness.setLocalState(state);

      const encoder = encoding.createEncoder();

      encoding.writeVarUint(encoder, CollaborationYjsMessageType.AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, [
          author.doc.clientID,
        ]),
      );

      return encoding.toUint8Array(encoder);
    };

    room.message(author, message({ cursor: 1 }));

    expect(author.inbox).toHaveLength(0);
    expect(deliver(other)).toEqual([CollaborationYjsMessageType.AWARENESS]);

    room.message(author, message({ name: "x".repeat(2000) }));

    expect(author.closes).toEqual([4413]);
    awareness.destroy();
  });

  test("every connection gets an empty presence message each keep-alive interval", async () => {
    const { room } = createRoom({ keepAliveInterval: 20 });
    const client = join(room);

    await Bun.sleep(50);

    expect(deliver(client).length).toBeGreaterThanOrEqual(1);
    expect(client.closes).toEqual([]);
  });
});

describe("YjsRoom: merges that break the structure are repaired", () => {
  const LIST_CONTENT: DocumentContent = {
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
    ],
  };

  test("two items deleted at once: the list keeps an empty item, nobody is closed, all converge", () => {
    const { changes, room } = createRoom({}, LIST_CONTENT);
    const a = join(room);
    const b = join(room);
    const listOf = (doc: Y.Doc): Y.XmlElement => {
      return doc
        .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
        .get(1) as Y.XmlElement;
    };
    const fromA = edit(a, () => {
      listOf(a.doc).delete(0, 1);
    });
    const fromB = edit(b, () => {
      listOf(b.doc).delete(1, 1);
    });

    room.message(a, updateMessage(fromA));
    room.message(b, updateMessage(fromB));
    deliver(a);
    deliver(b);

    const expected = {
      type: "doc",
      content: [
        paragraph("Above"),
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
        },
        { type: "paragraph" },
      ],
    };

    expect([a.closes, b.closes]).toEqual([[], []]);
    expect(contentOf(reread(room))).toEqual(expected);
    expect(contentOf(a.doc)).toEqual(expected);
    expect(contentOf(b.doc)).toEqual(expected);
    const roomContent: unknown = room.getContent();

    expect(roomContent).toEqual(expected);
    expect(changes).toHaveLength(2);
  });

  test("a long offline copy merged on reconnect: the emptied list is repaired, both texts kept, nobody is closed, all converge", () => {
    const { room } = createRoom(
      {},
      {
        type: "doc",
        content: [...LIST_CONTENT.content, paragraph("Below")],
      },
    );
    const a = join(room);
    const b = join(room);
    const blockOf = (client: Client, index: number): Y.XmlElement => {
      return client.doc
        .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
        .get(index) as Y.XmlElement;
    };
    const typeInto = (client: Client, index: number, value: string): void => {
      const run = blockOf(client, index).get(0) as Y.XmlText;

      run.insert(run.length, value);
    };

    // B loses the network: nothing it does reaches the room, each edit is a
    // separate update kept only in B's Y.Doc.
    room.leave(b);
    edit(b, () => {
      blockOf(b, 1).delete(1, 1);
    });
    edit(b, () => {
      typeInto(b, 2, " typed offline");
    });
    edit(b, (fragment) => {
      appendParagraph(fragment, "Offline note");
    });
    edit(b, () => {
      typeInto(b, 2, " and more");
    });

    // A stays online: it empties the list from its side and types elsewhere.
    room.message(
      a,
      updateMessage(
        edit(a, () => {
          blockOf(a, 1).delete(0, 1);
        }),
      ),
    );
    room.message(
      a,
      updateMessage(
        edit(a, () => {
          typeInto(a, 0, " typed online");
        }),
      ),
    );
    deliver(a);

    // B reconnects as a y-websocket client does: the room's sync step 1
    // (its state vector) is answered with a sync step 2 carrying only what
    // the room lacks, and B's own step 1 brings back what B lacks. The
    // offline updates are never replayed one by one.
    room.join(b);

    const replies: Uint8Array[] = [];

    for (const message of b.inbox.splice(0)) {
      const decoder = decoding.createDecoder(message);

      if (decoding.readVarUint(decoder) !== CollaborationYjsMessageType.SYNC) {
        continue;
      }

      const reply = encoding.createEncoder();

      encoding.writeVarUint(reply, CollaborationYjsMessageType.SYNC);
      syncProtocol.readSyncMessage(decoder, reply, b.doc, "room");

      if (encoding.length(reply) > 1) {
        replies.push(encoding.toUint8Array(reply));
      }
    }

    expect(replies).toHaveLength(1);
    room.message(
      b,
      syncMessage((encoder) => {
        syncProtocol.writeSyncStep1(encoder, b.doc);
      }),
    );

    for (const reply of replies) {
      room.message(b, reply);
    }

    deliver(a);
    deliver(b);

    const expected = {
      type: "doc",
      content: [
        paragraph("Above typed online"),
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [{ type: "paragraph" }] }],
        },
        paragraph("Below typed offline and more"),
        paragraph("Offline note"),
      ],
    };
    const merged = reread(room);
    const checked = checkYjsDocument(merged);

    expect([a.closes, b.closes]).toEqual([[], []]);
    expect(checked?.repairs).toEqual([]);
    expect(contentOf(merged)).toEqual(expected);
    expect(contentOf(a.doc)).toEqual(expected);
    expect(contentOf(b.doc)).toEqual(expected);
  });
});

describe("YjsRoom: building and opening", () => {
  test("the same content and version build the same Y.Doc; another version does not", () => {
    const build = (version: number): Uint8Array => {
      const room = new YjsRoom(
        {
          content: CONTENT,
          documentId: DOCUMENT_ID,
          onChange: () => {},
          state: null,
          version,
        },
        LIMITS,
      );
      const state = room.getState();

      room.destroy();

      return state;
    };

    expect(build(1)).toEqual(build(1));
    expect(build(2)).not.toEqual(build(1));
  });

  test("a stored state that fails the check cannot be opened", () => {
    const doc = new Y.Doc();

    doc
      .getXmlFragment(COLLABORATION_FRAGMENT_NAME)
      .insert(0, [new Y.XmlElement("script")]);

    expect(
      () =>
        new YjsRoom(
          {
            content: CONTENT,
            documentId: DOCUMENT_ID,
            onChange: () => {},
            state: Y.encodeStateAsUpdate(doc),
            version: 1,
          },
          LIMITS,
        ),
    ).toThrow(CollaborationRoomUnreadableError);
  });
});

describe("YjsRoom: second review of PR #37", () => {
  test("the seed id changes with the converter version, the document and the version", () => {
    const base = { documentId: DOCUMENT_ID, version: 1 };
    const id = getSeedClientId(base);

    expect(getSeedClientId(base)).toBe(id);
    expect(
      getSeedClientId({ ...base, converterVersion: SEED_CONVERTER_VERSION }),
    ).toBe(id);
    expect(
      getSeedClientId({
        ...base,
        converterVersion: SEED_CONVERTER_VERSION + 1,
      }),
    ).not.toBe(id);
    expect(getSeedClientId({ ...base, version: 2 })).not.toBe(id);
    expect(
      getSeedClientId({ ...base, documentId: crypto.randomUUID() }),
    ).not.toBe(id);
  });

  test("point deletions grow the state by more than their update: the limit still holds", () => {
    // Measured on a room without a limit first. The seed is the same for
    // the same content and version, so the same updates fit both rooms.
    const probe = createRoom({ maxStateBytes: Number.MAX_SAFE_INTEGER });
    const writer = join(probe.room);
    const inserted = edit(writer, (fragment) => {
      appendParagraph(fragment, "x".repeat(4000));
    });

    probe.room.message(writer, updateMessage(inserted));

    const afterInsert = probe.room.getState().length;
    const deleted = edit(writer, (fragment) => {
      const run = (fragment.get(1) as Y.XmlElement).get(0) as Y.XmlText;

      for (let index = 3999; index >= 0; index -= 2) {
        run.delete(index, 1);
      }
    });

    probe.room.message(writer, updateMessage(deleted));

    const afterDelete = probe.room.getState().length;
    // What the old estimate (state + bytes of the updates) allowed.
    const limit = afterInsert + deleted.length + 100;

    expect(afterDelete).toBeGreaterThan(limit);

    const { room } = createRoom({ maxStateBytes: limit });
    const client = join(room);

    room.message(client, updateMessage(inserted));
    room.message(client, updateMessage(deleted));

    expect(client.closes).toEqual([4413]);
    expect(room.getState().length).toBeLessThanOrEqual(limit);
  });

  test("one update of alternate deletions grows the state past four times its size: still 4413", () => {
    const long: DocumentContent = {
      type: "doc",
      content: [paragraph("x".repeat(20_000))],
    };
    const probe = createRoom({ maxStateBytes: Number.MAX_SAFE_INTEGER }, long);
    const before = probe.room.getState().length;
    const writer = join(probe.room);
    const deleted = edit(writer, (fragment) => {
      const run = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;

      for (let index = 19_999; index >= 0; index -= 2) {
        run.delete(index, 1);
      }
    });

    probe.room.message(writer, updateMessage(deleted));

    const after = probe.room.getState().length;
    // Between what four times the update allows and what it really makes.
    const limit = after - 1;

    expect(before + 4 * deleted.length).toBeLessThan(limit);

    const { room } = createRoom({ maxStateBytes: limit }, long);
    const client = join(room);

    room.message(client, updateMessage(deleted));

    expect(client.closes).toEqual([4413]);
    expect(room.getState().length).toBe(before);
  });

  test("a change both invalid and past maxStateBytes is closed with 4422: the check comes first", () => {
    const { room } = createRoom({ maxStateBytes: 4096 });
    const client = join(room);
    const update = edit(client, (fragment) => {
      const element = new Y.XmlElement("paragraph");
      const run = new Y.XmlText("x".repeat(5000));

      element.insert(0, [run]);
      fragment.insert(fragment.length, [element]);
      run.setAttribute("payload", "x");
    });

    room.message(client, updateMessage(update));

    expect(client.closes).toEqual([4422]);
  });

  test("a change whose repair alone passes maxStateBytes is closed with 4413", () => {
    const LIST: DocumentContent = {
      type: "doc",
      content: [
        {
          type: "bulletList",
          content: [{ type: "listItem", content: [paragraph("one")] }],
        },
        paragraph("Below"),
      ],
    };
    const probe = createRoom({ maxStateBytes: Number.MAX_SAFE_INTEGER }, LIST);
    const initial = probe.room.getState().length;
    const writer = join(probe.room);
    // Empties the list and adds a paragraph, so the state with the change
    // is larger than the room's first state (which the join's sync step 2
    // is measured against).
    const change = edit(writer, (fragment) => {
      (fragment.get(0) as Y.XmlElement).delete(0, 1);
      appendParagraph(fragment, "x".repeat(200));
    });
    // The limit is the state with the change and without the repair: free
    // of random client ids (the seed's is fixed, the change has one
    // client). The repair, written with the room's random id, only adds
    // items on top of it.
    const unrepaired = reread(probe.room);

    Y.applyUpdate(unrepaired, change);

    const limit = Y.encodeStateAsUpdate(unrepaired).length;

    expect(initial).toBeLessThan(limit);

    probe.room.message(writer, updateMessage(change));

    expect(writer.closes).toEqual([]);
    expect(probe.room.getState().length).toBeGreaterThan(limit);

    const { room } = createRoom({ maxStateBytes: limit }, LIST);
    const client = join(room);

    expect(client.closes).toEqual([]);

    room.message(client, updateMessage(change));

    expect(client.closes).toEqual([4413]);
    expect(contentOf(reread(room))).toEqual(LIST);
  });

  test("a burst of presence is coalesced, never refused: the latest state arrives", async () => {
    const { room } = createRoom();
    const author = join(room);
    const other = join(room);
    const awareness = new awarenessProtocol.Awareness(author.doc);

    for (let index = 0; index < 200; index += 1) {
      awareness.setLocalState({ selection: index });

      const encoder = encoding.createEncoder();

      encoding.writeVarUint(encoder, CollaborationYjsMessageType.AWARENESS);
      encoding.writeVarUint8Array(
        encoder,
        awarenessProtocol.encodeAwarenessUpdate(awareness, [
          author.doc.clientID,
        ]),
      );
      room.message(author, encoding.toUint8Array(encoder));
    }

    // At once: the bucket's capacity (10), not 200.
    expect(other.inbox.length).toBe(LIMITS.awarenessRate.capacity);

    await Bun.sleep(2000 / LIMITS.awarenessRate.rate);

    const seen = new awarenessProtocol.Awareness(new Y.Doc());

    for (const message of other.inbox.splice(0)) {
      const decoder = decoding.createDecoder(message);

      decoding.readVarUint(decoder);
      awarenessProtocol.applyAwarenessUpdate(
        seen,
        decoding.readVarUint8Array(decoder),
        "room",
      );
    }

    expect(author.closes).toEqual([]);
    expect(seen.getStates().get(author.doc.clientID)).toEqual({
      selection: 199,
      user: {
        id: author.userId,
        name: author.userName,
        color: getPresenceColor(author.userId),
        avatarVersion: null,
      },
    });
    awareness.destroy();
    seen.destroy();
  });

  test("a flood of sync messages is closed with 4429", () => {
    const { room } = createRoom({ syncRate: { capacity: 20, rate: 1 } });
    const client = join(room);

    for (let index = 0; index < 30 && client.closes.length === 0; index += 1) {
      room.message(
        client,
        updateMessage(
          edit(client, (fragment) => {
            appendParagraph(fragment, String(index));
          }),
        ),
      );
    }

    expect(client.closes).toEqual([4429]);
  });
});

// Ticket collaboration/04 (ADR-0010, decision 14): the room trusts no
// client with presence. A connection's first presence message pins its
// client id; entries about other ids are dropped, `user` is the server's,
// and the state leaves with the connection.
describe("YjsRoom: presence is the server's to vouch for", () => {
  // A presence message with the given entries, clocks and states as the
  // client wrote them.
  const presenceMessage = (
    entries: readonly {
      clientId: number;
      clock: number;
      state: null | Record<string, unknown>;
    }[],
  ): Uint8Array => {
    const update = encoding.createEncoder();

    encoding.writeVarUint(update, entries.length);

    for (const { clientId, clock, state } of entries) {
      encoding.writeVarUint(update, clientId);
      encoding.writeVarUint(update, clock);
      encoding.writeVarString(update, JSON.stringify(state));
    }

    const encoder = encoding.createEncoder();

    encoding.writeVarUint(encoder, CollaborationYjsMessageType.AWARENESS);
    encoding.writeVarUint8Array(encoder, encoding.toUint8Array(update));

    return encoding.toUint8Array(encoder);
  };

  // Applies every presence message the client received, in order.
  const applyInbox = (
    client: Client,
    seen: awarenessProtocol.Awareness,
  ): void => {
    for (const message of client.inbox.splice(0)) {
      const decoder = decoding.createDecoder(message);

      if (
        decoding.readVarUint(decoder) === CollaborationYjsMessageType.AWARENESS
      ) {
        awarenessProtocol.applyAwarenessUpdate(
          seen,
          decoding.readVarUint8Array(decoder),
          "room",
        );
      }
    }
  };

  const seenBy = (client: Client): awarenessProtocol.Awareness => {
    const seen = new awarenessProtocol.Awareness(new Y.Doc());

    seen.setLocalState(null);
    applyInbox(client, seen);

    return seen;
  };

  test("an entry about another client id is dropped: the others see only the author's", () => {
    const { room } = createRoom();
    const author = join(room);
    const other = join(room, "editor", { userId: "other", userName: "Grace" });

    room.message(
      author,
      presenceMessage([
        { clientId: author.doc.clientID, clock: 1, state: { cursor: 1 } },
        { clientId: other.doc.clientID, clock: 5, state: { cursor: 9 } },
        { clientId: 424_242, clock: 1, state: { cursor: 2 } },
      ]),
    );

    const seen = seenBy(other);

    expect([...seen.getStates().keys()]).toEqual([author.doc.clientID]);
    seen.destroy();
  });

  test("the first message pins the client id; a later one about another id changes nothing", () => {
    const { room } = createRoom();
    const author = join(room);
    const other = join(room, "editor", { userId: "other", userName: "Grace" });

    room.message(
      author,
      presenceMessage([{ clientId: 7, clock: 1, state: { cursor: 1 } }]),
    );
    room.message(
      author,
      presenceMessage([{ clientId: 8, clock: 1, state: { cursor: 2 } }]),
    );

    const seen = seenBy(other);

    expect([...seen.getStates().keys()]).toEqual([7]);
    seen.destroy();
  });

  test("`user` is the server's: a client that says it is someone else is shown by its own name and avatar", () => {
    const { room } = createRoom();
    const author = join(room, "viewer", {
      avatarVersion: 4,
      userId: "author",
      userName: "Ada Lovelace",
    });
    const other = join(room, "editor", { userId: "other", userName: "Grace" });

    room.message(
      author,
      presenceMessage([
        {
          clientId: author.doc.clientID,
          clock: 1,
          state: {
            cursor: 1,
            user: {
              id: "other",
              name: "Someone else",
              color: "#ff0000",
              avatarVersion: 99,
            },
          },
        },
      ]),
    );

    const seen = seenBy(other);

    expect(seen.getStates().get(author.doc.clientID)).toEqual({
      cursor: 1,
      user: {
        id: "author",
        name: "Ada Lovelace",
        color: getPresenceColor("author"),
        // The ticket's version, never the one the client wrote.
        avatarVersion: 4,
      },
    });
    seen.destroy();
  });

  test("another user's connection can neither take nor remove a pinned client id", () => {
    const { room } = createRoom();
    const author = join(room);
    const intruder = join(room, "editor", {
      userId: "intruder",
      userName: "Mallory",
    });
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });

    room.message(
      author,
      presenceMessage([
        { clientId: author.doc.clientID, clock: 1, state: { cursor: 1 } },
      ]),
    );
    room.message(
      intruder,
      presenceMessage([
        { clientId: author.doc.clientID, clock: 50, state: null },
      ]),
    );
    room.message(
      intruder,
      presenceMessage([
        { clientId: author.doc.clientID, clock: 51, state: { cursor: 9 } },
      ]),
    );

    const seen = seenBy(observer);

    expect(seen.getStates().get(author.doc.clientID)).toMatchObject({
      cursor: 1,
      user: { id: author.userId },
    });
    seen.destroy();
  });

  test("a client whose clock starts over (a new connection of the same tab) is still seen", () => {
    const { room } = createRoom();
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });
    const first = join(room);

    room.message(
      first,
      presenceMessage([{ clientId: 77, clock: 40, state: { cursor: 1 } }]),
    );
    room.leave(first);

    const second = join(room);

    room.message(
      second,
      presenceMessage([{ clientId: 77, clock: 1, state: { cursor: 5 } }]),
    );

    const seen = seenBy(observer);

    expect(seen.getStates().get(77)).toMatchObject({ cursor: 5 });
    seen.destroy();
  });

  test("a connection that leaves is removed from everyone's presence at once", () => {
    const { room } = createRoom();
    const author = join(room);
    const other = join(room, "editor", { userId: "other", userName: "Grace" });

    room.message(
      author,
      presenceMessage([
        { clientId: author.doc.clientID, clock: 1, state: { cursor: 1 } },
      ]),
    );

    const seen = seenBy(other);

    expect(seen.getStates().has(author.doc.clientID)).toBe(true);

    room.leave(author);
    applyInbox(other, seen);

    expect(seen.getStates().has(author.doc.clientID)).toBe(false);
    seen.destroy();
  });

  test("a newcomer gets everyone's presence with the server's `user`", () => {
    const { room } = createRoom();
    const author = join(room);

    room.message(
      author,
      presenceMessage([
        {
          clientId: author.doc.clientID,
          clock: 1,
          state: { user: { name: "Someone else" } },
        },
      ]),
    );

    const newcomer = new Client("viewer", { userId: "new", userName: "Grace" });

    room.join(newcomer);

    const seen = seenBy(newcomer);

    expect(seen.getStates().get(author.doc.clientID)).toEqual({
      user: {
        id: author.userId,
        name: author.userName,
        color: getPresenceColor(author.userId),
        avatarVersion: null,
      },
    });
    seen.destroy();
  });

  // PR #44 review.
  test("a client id stays its user's for the room's life: another user cannot take it while its owner reconnects", () => {
    const { room } = createRoom();
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });
    const owner = join(room);

    room.message(
      owner,
      presenceMessage([{ clientId: 77, clock: 1, state: { cursor: 1 } }]),
    );
    room.leave(owner);

    const intruder = join(room, "editor", {
      userId: "intruder",
      userName: "Mallory",
    });

    room.message(
      intruder,
      presenceMessage([{ clientId: 77, clock: 1, state: { cursor: 9 } }]),
    );

    expect(seenBy(observer).getStates().has(77)).toBe(false);

    const back = join(room);

    room.message(
      back,
      presenceMessage([{ clientId: 77, clock: 1, state: { cursor: 5 } }]),
    );

    expect(seenBy(observer).getStates().get(77)).toMatchObject({
      cursor: 5,
      user: { id: back.userId },
    });
  });

  test("a second connection of the same user takes the id over: the first one leaving keeps it", () => {
    const { room } = createRoom();
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });
    const first = join(room);
    const second = join(room);

    room.message(
      first,
      presenceMessage([{ clientId: 77, clock: 1, state: { cursor: 1 } }]),
    );
    room.message(
      second,
      presenceMessage([{ clientId: 77, clock: 1, state: { cursor: 2 } }]),
    );
    room.leave(first);

    expect(seenBy(observer).getStates().get(77)).toMatchObject({ cursor: 2 });
  });

  test("the room's own presence id cannot be pinned", () => {
    const { room } = createRoom();
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });
    const client = join(room);
    const roomId = (
      room as unknown as { awareness: awarenessProtocol.Awareness }
    ).awareness.clientID;

    room.message(
      client,
      presenceMessage([{ clientId: roomId, clock: 1, state: { cursor: 1 } }]),
    );
    room.message(
      client,
      presenceMessage([{ clientId: 5, clock: 1, state: { cursor: 2 } }]),
    );

    expect([...seenBy(observer).getStates().keys()]).toEqual([5]);
  });

  test("a removal pins nothing: the first state the connection sends does", () => {
    const { room } = createRoom();
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });
    const client = join(room);

    room.message(
      client,
      presenceMessage([{ clientId: 999, clock: 3, state: null }]),
    );
    room.message(
      client,
      presenceMessage([{ clientId: 5, clock: 1, state: { cursor: 2 } }]),
    );

    expect([...seenBy(observer).getStates().keys()]).toEqual([5]);
  });

  test("an unreadable presence message closes with 4422; a state that is not an object is dropped", () => {
    const { room } = createRoom();
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });
    const client = join(room);
    const other = join(room, "editor", { userId: "other", userName: "Bea" });

    room.message(
      other,
      presenceMessage([
        { clientId: 6, clock: 1, state: [1, 2] as unknown as null },
      ]),
    );

    expect(seenBy(observer).getStates().has(6)).toBe(false);

    const broken = encoding.createEncoder();

    encoding.writeVarUint(broken, CollaborationYjsMessageType.AWARENESS);
    encoding.writeVarUint8Array(broken, new Uint8Array([1, 5, 1, 3, 123]));
    room.message(client, encoding.toUint8Array(broken));

    expect(client.closes).toEqual([4422]);
  });

  test("a name past the limit is cut to it in presence", () => {
    const { room } = createRoom();
    const observer = join(room, "editor", {
      userId: "observer",
      userName: "Grace",
    });
    const client = join(room, "editor", {
      userId: "long",
      userName: "x".repeat(5000),
    });

    room.message(
      client,
      presenceMessage([{ clientId: 5, clock: 1, state: { cursor: 1 } }]),
    );

    const user = (
      seenBy(observer).getStates().get(5) as { user: { name: string } }
    ).user;

    expect(user.name).toBe("x".repeat(UserValidationRule.FULL_NAME_MAX_LENGTH));
  });
});

describe("YjsRoom: the state limit without encoding the state on every change (ticket collaboration-debt/04)", () => {
  // A plain Y.Doc's state growth from one update, against the bound the
  // room sums instead of measuring.
  const growthOf = (doc: Y.Doc, update: Uint8Array) => {
    const before = Y.encodeStateAsUpdate(doc).length;
    let deletedRanges = 0;
    const count = (transaction: Y.Transaction): void => {
      for (const ranges of transaction.deleteSet.clients.values()) {
        deletedRanges += ranges.length;
      }
    };

    doc.on("afterTransaction", count);
    Y.applyUpdate(doc, update);
    doc.off("afterTransaction", count);

    return {
      bound: getStateGrowthBound({
        deletedRanges,
        updateBytes: update.length,
      }),
      growth: Y.encodeStateAsUpdate(doc).length - before,
    };
  };

  const changeOf = (doc: Y.Doc, change: () => void): Uint8Array => {
    const updates: Uint8Array[] = [];
    const collect = (update: Uint8Array): void => {
      updates.push(update);
    };

    doc.on("update", collect);
    doc.transact(change);
    doc.off("update", collect);

    return Y.mergeUpdates(updates);
  };

  // A long run of one client at large clocks, seen by a second client:
  // both ids take the most bytes a client id can.
  const createRun = (): { base: Y.Doc; other: Y.Doc; text: Y.XmlText } => {
    const base = new Y.Doc();
    const other = new Y.Doc();
    const fragment = base.getXmlFragment(COLLABORATION_FRAGMENT_NAME);

    base.clientID = 4_294_967_295;
    base.transact(() => {
      const filler = new Y.XmlText();

      fragment.insert(0, [filler]);
      filler.insert(0, "f".repeat(70_000));
    });
    base.transact(() => {
      (fragment.get(0) as Y.XmlText).delete(0, 70_000);
    });
    base.transact(() => {
      const element = new Y.XmlElement("paragraph");

      fragment.insert(1, [element]);
      element.insert(0, [new Y.XmlText("x".repeat(20_000))]);
    });
    other.clientID = 4_294_967_294;
    Y.applyUpdate(other, Y.encodeStateAsUpdate(base));

    const element = other.getXmlFragment(COLLABORATION_FRAGMENT_NAME).get(1);
    const text = element instanceof Y.XmlElement ? element.get(0) : null;

    if (!(text instanceof Y.XmlText)) {
      throw new TypeError("No run.");
    }

    return { base, other, text };
  };

  test("no update grows the state past getStateGrowthBound of its size", () => {
    const cases: Record<string, (text: Y.XmlText) => void> = {
      "alternate deletions": (text) => {
        for (let index = 19_999; index >= 0; index -= 2) {
          text.delete(index, 1);
        }
      },
      "insertions and deletions interleaved": (text) => {
        for (let index = 19_990; index > 10; index -= 9) {
          text.delete(index, 2);
          text.insert(index - 3, "z");
        }
      },
      "insertions inside the run": (text) => {
        for (let index = 19_000; index > 0; index -= 7) {
          text.insert(index, "y");
        }
      },
      "one deletion in the middle": (text) => {
        text.delete(10_000, 1);
      },
    };

    for (const [name, change] of Object.entries(cases)) {
      const { base, other, text } = createRun();
      const update = changeOf(other, () => {
        change(text);
      });
      const { bound, growth } = growthOf(base, update);

      expect({ fits: growth <= bound, name }).toEqual({ fits: true, name });
    }
  });

  test("changes whose summed bounds pass the limit are measured exactly and accepted", () => {
    const long: DocumentContent = {
      type: "doc",
      content: [paragraph("x".repeat(2000))],
    };
    const probe = createRoom({ maxStateBytes: Number.MAX_SAFE_INTEGER }, long);
    const before = probe.room.getState().length;
    const writer = join(probe.room);
    const updates = Array.from({ length: 40 }, (_, key) => {
      const update = edit(writer, (fragment) => {
        const run = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;

        run.insert(run.length, String(key % 10));
      });

      probe.room.message(writer, updateMessage(update));

      return update;
    });
    const after = probe.room.getState().length;
    const bounds = updates.reduce(
      (sum, update) =>
        sum +
        getStateGrowthBound({ deletedRanges: 0, updateBytes: update.length }),
      0,
    );
    const limit = after + 10;

    expect(before + bounds).toBeGreaterThan(limit);

    const { room } = createRoom({ maxStateBytes: limit }, long);
    const client = join(room);

    for (const update of updates) {
      room.message(client, updateMessage(update));
    }

    expect(client.closes).toEqual([]);
    expect(room.getState().length).toBe(after);
  });

  test("small deletions that pass the limit only together: the one that crosses is closed with 4413", () => {
    const long: DocumentContent = {
      type: "doc",
      content: [paragraph("x".repeat(4000))],
    };
    const probe = createRoom({ maxStateBytes: Number.MAX_SAFE_INTEGER }, long);
    const writer = join(probe.room);
    const sizes: number[] = [];
    const updates = Array.from({ length: 120 }, (_, key) => {
      const update = edit(writer, (fragment) => {
        const run = (fragment.get(0) as Y.XmlElement).get(0) as Y.XmlText;

        run.delete(3999 - key * 2, 1);
      });

      probe.room.message(writer, updateMessage(update));
      sizes.push(probe.room.getState().length);

      return update;
    });
    const crossing = 100;
    const limit = (sizes[crossing] ?? 0) - 1;

    expect(sizes[crossing - 1]).toBeLessThanOrEqual(limit);

    const { room } = createRoom({ maxStateBytes: limit }, long);
    const client = join(room);

    for (const update of updates) {
      room.message(client, updateMessage(update));

      expect(room.getState().length).toBeLessThanOrEqual(limit);
    }

    expect(client.closes).toEqual([4413]);
    expect(room.getState().length).toBe(sizes[crossing - 1] ?? -1);
  });
});

// Review of PR #49: deleting a type deletes every descendant (Yjs
// recursion), and with gc on each one that does not border another becomes
// a delete range of its own. The state grows with the number of
// descendants, which a few bytes of update cannot bound.
describe("YjsRoom: a deletion's growth is charged by what it deleted (review of PR #49)", () => {
  // A paragraph typed by client 1 holding `count` children from as many
  // clients (each its own struct and, once deleted, its own delete range),
  // then one small update deleting the paragraph, all carried through a
  // room without a limit first to measure the growth.
  const buildRecursiveDeletion = (
    count: number,
    addChild: (paragraphElement: Y.XmlElement) => void,
  ) => {
    const probe = createRoom({ maxStateBytes: Number.MAX_SAFE_INTEGER });
    const author = join(probe.room);

    author.doc.clientID = 1;

    const typed = edit(author, (fragment) => {
      appendParagraph(fragment, "a");
    });

    probe.room.message(author, updateMessage(typed));

    const base = probe.room.getState();
    const children = Array.from({ length: count }, (_, index) => {
      const doc = new Y.Doc();

      doc.clientID = 1000 + index;
      Y.applyUpdate(doc, base);
      addChild(
        doc.getXmlFragment(COLLABORATION_FRAGMENT_NAME).get(1) as Y.XmlElement,
      );

      return Y.encodeStateAsUpdate(doc, Y.encodeStateVectorFromUpdate(base));
    });
    const added = Y.mergeUpdates(children);

    probe.room.message(author, updateMessage(added));

    const before = probe.room.getState().length;
    // A client's own update would list every descendant it deleted; this
    // one names only the paragraph (client 1, clock 0), and the room
    // deletes the rest itself: no structs, one delete range.
    const encoder = encoding.createEncoder();

    for (const value of [0, 1, 1, 1, 0, 1]) {
      encoding.writeVarUint(encoder, value);
    }

    const deleted = encoding.toUint8Array(encoder);

    probe.room.message(author, updateMessage(deleted));

    return {
      after: probe.room.getState().length,
      before,
      closes: author.closes,
      deleted,
      messages: [typed, added, deleted].map((update) => updateMessage(update)),
    };
  };

  const cases: Record<string, (paragraphElement: Y.XmlElement) => void> = {
    "characters of other clients in its text": (paragraphElement) => {
      (paragraphElement.get(0) as Y.XmlText).insert(1, "x");
    },
    "empty texts of other clients": (paragraphElement) => {
      paragraphElement.insert(1, [new Y.XmlText()]);
    },
  };

  for (const [name, addChild] of Object.entries(cases)) {
    test(`deleting a paragraph with ${name} past maxStateBytes is closed with 4413 for its author only`, () => {
      const probe = buildRecursiveDeletion(1000, addChild);

      expect(probe.closes).toEqual([]);
      // The growth is past what the update's bytes alone allow.
      expect(probe.after - probe.before).toBeGreaterThan(
        getStateGrowthBound({
          deletedRanges: 0,
          updateBytes: probe.deleted.length,
        }),
      );

      const limit = probe.after - 1;
      const { room } = createRoom({ maxStateBytes: limit });
      const author = join(room);
      const observer = join(room);
      const [typed, added, deleted] = probe.messages;

      author.doc.clientID = 1;
      room.message(author, typed ?? new Uint8Array());
      room.message(author, added ?? new Uint8Array());

      expect(author.closes).toEqual([]);

      room.message(author, deleted ?? new Uint8Array());

      expect(author.closes).toEqual([4413]);
      expect(observer.closes).toEqual([]);
      expect(room.getState().length).toBe(probe.before);
    });
  }
});
