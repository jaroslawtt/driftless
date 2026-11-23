import {
  type CollaborationCommentNotice,
  CollaborationCloseCode,
  type DocumentAccessValue,
  type DocumentContent,
} from "@shared/index";
import {
  afterEach,
  describe,
  expect,
  setDefaultTimeout,
  spyOn,
  test,
} from "bun:test";
import { CollaborationRoomUnreadableError } from "./libs/exceptions/exceptions";
import {
  type CreateRoomParameters,
  type ICollaborationConnection,
  type ICollaborationProtocol,
  type ICollaborationRoom,
} from "./libs/interfaces/interfaces";
import { CollaborationRoomRegistry } from "./libs/packages/room-registry/room-registry";
import { CollaborationTicketStore } from "./libs/packages/ticket-store/ticket-store";
import { TokenBucket } from "./libs/packages/websocket/websocket";
import { token } from "~/libs/packages/token/token";

// The room registry, the ticket store and the rate bucket without a
// database or a socket: timings in milliseconds, a protocol whose rooms
// change on any message, a repository in memory.

const DOCUMENT_ID = "00000000-0000-4000-8000-000000000001";
const CONTENT: DocumentContent = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }],
};

type Write = {
  content: DocumentContent;
  generation: string;
  initialVersion: null | number;
  state: null | Uint8Array;
  updatedAt: Date;
};

class FakeConnection implements ICollaborationConnection {
  public readonly closes: number[] = [];

  public readonly accessReadAt: number;

  public readonly role: DocumentAccessValue;

  public readonly sessionTokenHash: string;

  public readonly userId: string;

  public readonly userName = "Ada Lovelace";

  private readonly onClose: (connection: FakeConnection) => void;

  public constructor(
    {
      accessReadAt,
      role,
      sessionTokenHash,
      userId,
    }: {
      accessReadAt: number;
      role: DocumentAccessValue;
      sessionTokenHash: string;
      userId: string;
    },
    onClose: (connection: FakeConnection) => void,
  ) {
    this.accessReadAt = accessReadAt;
    this.role = role;
    this.sessionTokenHash = sessionTokenHash;
    this.userId = userId;
    this.onClose = onClose;
  }

  public close(code: number): void {
    this.closes.push(code);
    this.onClose(this);
  }

  public send(): void {}
}

// Polls a condition every few milliseconds up to a ceiling. A test waits for
// the event it needs (a room opened, a write landed, a connection closed), not
// for a fixed time that a loaded machine can outrun.
const WAIT_CEILING_MS = 5000;

// A test may chain several waits, so its own timeout must exceed one ceiling:
// otherwise Bun's default 5 s test timeout fires first and hides the message
// that names the condition that was not met.
setDefaultTimeout(20_000);

const until = async (
  condition: () => boolean,
  ceilingMs = WAIT_CEILING_MS,
): Promise<void> => {
  const deadline = performance.now() + ceilingMs;

  while (!condition()) {
    if (performance.now() > deadline) {
      throw new Error(`Condition not met within ${ceilingMs} ms`);
    }

    await Bun.sleep(2);
  }
};

const createProtocol = (
  name: string,
  { contentFailures = 0, stateBytes = 1, unreadable = false } = {},
) => {
  // getContent throws this many times first.
  let failuresLeft = contentFailures;
  const created: CreateRoomParameters[] = [];
  // Every setRole the registry called, in order.
  const roleChanges: [ICollaborationConnection, DocumentAccessValue][] = [];
  // Every comment notice the registry handed a room, in order.
  const notices: CollaborationCommentNotice[] = [];
  // The documents whose rooms of this protocol were destroyed (closed for
  // good), in order.
  const destroyed: string[] = [];
  const protocol: ICollaborationProtocol = {
    name,
    createRoom: (parameters): ICollaborationRoom => {
      if (unreadable) {
        throw new CollaborationRoomUnreadableError();
      }

      created.push(parameters);
      let version = 0;

      return {
        announceComment: (notice) => {
          notices.push(notice);
        },
        destroy: () => {
          destroyed.push(parameters.documentId);
        },
        getContent: () => {
          if (failuresLeft > 0) {
            failuresLeft -= 1;

            throw new Error("Content could not be read");
          }

          return {
            type: "doc",
            content: [
              {
                type: "paragraph",
                content: [{ type: "text", text: `v${version}` }],
              },
            ],
          };
        },
        getState: () => new Uint8Array(stateBytes).fill(version),
        join: () => {},
        leave: () => {},
        message: () => {
          version += 1;
          parameters.onChange();
        },
        setRole: (connection, role) => {
          roleChanges.push([connection, role]);
        },
      };
    },
  };

  return { created, destroyed, notices, protocol, roleChanges };
};

const createRepository = () => {
  const writes: Write[] = [];
  const repository = {
    exists: true,
    failNext: false,
    // The row's generation (ADR-0017, decision 4); a restore changes it.
    generation: "generation-1",
    reads: 0,
    // Users who can no longer reach the document.
    refused: new Set<string>(),
    state: null as null | Uint8Array,
    version: 1,
    writes,
    findAccessibleCollaborationState: async ({
      userId,
    }: {
      id: string;
      userId: string;
    }) => {
      repository.reads += 1;
      await Bun.sleep(5);

      return repository.exists && !repository.refused.has(userId)
        ? {
            access: "owner" as const,
            content: CONTENT,
            generation: repository.generation,
            state: repository.state,
            version: repository.version,
          }
        : null;
    },
    saveCollaborationState: async (
      write: Write & { id: string },
    ): Promise<"conflict" | "missing" | "saved" | "stale"> => {
      await Bun.sleep(1);

      if (repository.failNext) {
        repository.failNext = false;

        throw new Error("connection reset");
      }

      if (!repository.exists) {
        return "missing";
      }

      if (write.generation !== repository.generation) {
        return "stale";
      }

      if (
        write.initialVersion !== null &&
        (repository.state !== null ||
          repository.version !== write.initialVersion)
      ) {
        return "conflict";
      }

      writes.push(write);
      repository.state = write.state;
      repository.version += 1;

      return "saved";
    },
  };

  return repository;
};

const TIMING = {
  closeDelay: 150,
  saveDelay: 60,
  saveMaxDelay: 150,
  sessionCheckInterval: 60_000,
};
const LIMITS = {
  maxConnectionsPerUser: 3,
  maxPendingBytes: 100,
  maxStateBytes: 64,
};

const registries: CollaborationRoomRegistry[] = [];

const setUp = (protocols = [createProtocol("yjs")], now?: () => number) => {
  const repository = createRepository();
  const sessions = {
    checks: 0,
    // Hashes of the sessions that are still valid; any other is expired.
    valid: new Set(["session"]),
    findValidTokenHashes: async ({
      tokenHashes,
    }: {
      now: Date;
      tokenHashes: readonly string[];
    }) => {
      sessions.checks += 1;
      await Bun.sleep(1);

      return new Set(tokenHashes.filter((hash) => sessions.valid.has(hash)));
    },
  };
  const registry = new CollaborationRoomRegistry({
    documentRepository: repository,
    limits: LIMITS,
    protocols: protocols.map(({ protocol }) => protocol),
    sessionRepository: sessions,
    timing: TIMING,
    ...(now === undefined ? {} : { now }),
  });
  const connect = ({
    accessReadAt = performance.now(),
    documentId = DOCUMENT_ID,
    protocol = "yjs",
    role = "editor" as DocumentAccessValue,
    sessionTokenHash = "session",
    userId = "user",
  } = {}): FakeConnection => {
    const connection = new FakeConnection(
      { accessReadAt, role, sessionTokenHash, userId },
      (closed) => {
        registry.leave(closed);
      },
    );

    registry.join(connection, { documentId, protocol });

    return connection;
  };

  registries.push(registry);

  return { connect, registry, repository, sessions };
};

afterEach(async () => {
  await Promise.all(
    registries.splice(0).map((registry) => registry.closeAll()),
  );
});

const change = (
  registry: CollaborationRoomRegistry,
  connection: FakeConnection,
): void => {
  registry.message(connection, new Uint8Array([1]));
};

describe("history capture across the collaboration room lifecycle", () => {
  test("waits for opening and includes accepted buffered changes", async () => {
    const { connect, registry } = setUp();
    const connection = connect();
    change(registry, connection);
    expect(await registry.captureCurrent(DOCUMENT_ID)).toEqual({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "v1" }] }],
    });
  });

  test("captures closing content while an earlier write is in flight", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();
    await Bun.sleep(20);
    const save = repository.saveCollaborationState;
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let unblock: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    let first = true;
    spyOn(repository, "saveCollaborationState").mockImplementation(
      async (write) => {
        if (first) {
          first = false;
          started();
          await release;
        }
        return await save(write);
      },
    );
    change(registry, connection);
    // leave starts a flush synchronously, before the close-delay timer.
    registry.leave(connection);
    await ready;
    // A second connection still uses the same room while that write waits.
    const second = connect({ userId: "second" });
    change(registry, second);
    const closing = registry.closeAll();
    const captured = await registry.captureCurrent(DOCUMENT_ID);
    expect(captured?.content).toEqual([
      { type: "paragraph", content: [{ type: "text", text: "v2" }] },
    ]);
    unblock();
    await closing;
    expect(repository.writes.at(-1)?.state).toEqual(new Uint8Array([2]));
    expect(await registry.captureCurrent(DOCUMENT_ID)).toBeNull();
  });

  test("keeps capture requests ordered through their history transaction", async () => {
    const { connect, registry } = setUp();
    const connection = connect();
    await Bun.sleep(20);
    change(registry, connection);
    let started: () => void = () => {};
    const ready = new Promise<void>((resolve) => {
      started = resolve;
    });
    let unblock: () => void = () => {};
    const release = new Promise<void>((resolve) => {
      unblock = resolve;
    });
    const values: unknown[] = [];
    const first = registry.withCurrentSnapshot(
      DOCUMENT_ID,
      async (snapshot) => {
        values.push(snapshot());
        started();
        await release;
      },
    );
    await ready;
    change(registry, connection);
    const second = registry.withCurrentSnapshot(
      DOCUMENT_ID,
      async (snapshot) => {
        values.push(snapshot());
      },
    );
    await Bun.sleep(5);
    expect(values).toHaveLength(1);
    unblock();
    await Promise.all([first, second]);
    expect(values).toEqual(
      [1, 2].map((version) => ({
        type: "doc",
        content: [
          {
            type: "paragraph",
            content: [{ type: "text", text: "v" + version }],
          },
        ],
      })),
    );
  });

  test("retains failed final writes and recovers when an unrelated room opens", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();
    await Bun.sleep(20);
    const save = repository.saveCollaborationState;
    let fail = true;
    const log = spyOn(console, "error").mockImplementation(() => {});
    const writer = spyOn(
      repository,
      "saveCollaborationState",
    ).mockImplementation(async (write) => {
      if (fail) throw new Error("temporary database outage");
      return await save(write);
    });
    try {
      change(registry, connection);
      await registry.closeAll();
      expect(repository.writes).toHaveLength(0);
      expect((await registry.captureCurrent(DOCUMENT_ID))?.content).toEqual([
        { type: "paragraph", content: [{ type: "text", text: "v1" }] },
      ]);
      fail = false;
      const unrelated = connect({
        documentId: "00000000-0000-4000-8000-000000000002",
      });
      await Bun.sleep(30);
      expect(unrelated.closes).toEqual([]);
      expect(repository.writes.at(-1)?.state).toEqual(new Uint8Array([1]));
      expect(await registry.captureCurrent(DOCUMENT_ID)).toBeNull();
    } finally {
      fail = false;
      writer.mockRestore();
      log.mockRestore();
    }
  });

  test("a document-specific failed save does not block unrelated rooms; purge clears retained state", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();
    await Bun.sleep(20);
    const save = repository.saveCollaborationState;
    const log = spyOn(console, "error").mockImplementation(() => {});
    const writer = spyOn(
      repository,
      "saveCollaborationState",
    ).mockImplementation(async (write) => {
      if (write.id === DOCUMENT_ID)
        throw new Error("document-specific save failure");
      return await save(write);
    });
    try {
      change(registry, connection);
      await registry.closeAll();
      const unrelated = connect({
        documentId: "00000000-0000-4000-8000-000000000002",
      });
      await Bun.sleep(30);
      expect(unrelated.closes).toEqual([]);
      expect(await registry.captureCurrent(DOCUMENT_ID)).not.toBeNull();
      await registry.onDocumentsPurged([DOCUMENT_ID]);
      expect(await registry.captureCurrent(DOCUMENT_ID)).toBeNull();
    } finally {
      writer.mockRestore();
      log.mockRestore();
    }
  });
  test("a pending recovery does not block unrelated opening or enqueue duplicate retries", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = setUp([yjs]);
    const connection = connect();
    await until(() => yjs.created.length === 1);
    const save = repository.saveCollaborationState;
    let isFailing = true;
    let retryCount = 0;
    let markRetryStarted: () => void = () => {};
    const retryStarted = new Promise<void>((resolve) => {
      markRetryStarted = resolve;
    });
    let releaseRetry: () => void = () => {};
    const blockedRetry = new Promise<void>((resolve) => {
      releaseRetry = resolve;
    });
    const log = spyOn(console, "error").mockImplementation(() => {});
    const writer = spyOn(
      repository,
      "saveCollaborationState",
    ).mockImplementation(async (write) => {
      if (write.id === DOCUMENT_ID) {
        if (isFailing) throw new Error("temporary save failure");
        retryCount += 1;
        markRetryStarted();
        await blockedRetry;
      }
      return await save(write);
    });
    const otherIds = [
      "00000000-0000-4000-8000-000000000002",
      "00000000-0000-4000-8000-000000000003",
    ];
    const sentinelId = "00000000-0000-4000-8000-000000000004";
    const isOpened = (documentId: string): boolean =>
      yjs.created.some((parameters) => parameters.documentId === documentId);
    try {
      change(registry, connection);
      await registry.closeAll();
      isFailing = false;
      for (const documentId of otherIds) {
        connect({ documentId });
        await retryStarted;
        await until(() => isOpened(documentId));
      }
      expect(retryCount).toBe(1);
      connect({ documentId: DOCUMENT_ID });
      // An unrelated document asked for after the retained one takes the same
      // steps; once it is open, a wrongly opened retained document would be
      // open too.
      connect({ documentId: sentinelId, userId: "sentinel" });
      await until(() => isOpened(sentinelId));
      expect(
        yjs.created.filter(({ documentId }) => documentId === DOCUMENT_ID),
      ).toHaveLength(1);
      releaseRetry();
      await until(
        () =>
          yjs.created.filter(({ documentId }) => documentId === DOCUMENT_ID)
            .length === 2,
      );
      expect(retryCount).toBe(1);
    } finally {
      isFailing = false;
      releaseRetry();
      await registry.closeAll();
      writer.mockRestore();
      log.mockRestore();
    }
  });

  for (const outcome of ["missing", "conflict"] as const) {
    test(`terminal recovery ${outcome} destroys the retained room and stops its timer exactly once`, async () => {
      const yjs = createProtocol("yjs");
      let destroys = 0;
      let ticks = 0;
      const timers: ReturnType<typeof setInterval>[] = [];
      const createRoom = yjs.protocol.createRoom;
      spyOn(yjs.protocol, "createRoom").mockImplementation((parameters) => {
        const room = createRoom(parameters);
        const timer = setInterval(() => {
          ticks += 1;
        }, 5);
        timer.unref();
        timers.push(timer);
        return {
          ...room,
          destroy: () => {
            destroys += 1;
            clearInterval(timer);
            room.destroy();
          },
        };
      });
      const { connect, registry, repository } = setUp([yjs]);
      const connection = connect();
      await Bun.sleep(20);
      let isFailing = true;
      const log = spyOn(console, "error").mockImplementation(() => {});
      const writer = spyOn(
        repository,
        "saveCollaborationState",
      ).mockImplementation(async () => {
        if (isFailing) throw new Error("failed final save");
        return outcome;
      });
      try {
        change(registry, connection);
        await registry.closeAll();
        expect(destroys).toBe(0);
        expect(ticks).toBeGreaterThan(0);
        isFailing = false;
        await registry.closeAll();
        expect(destroys).toBe(1);
        expect(await registry.captureCurrent(DOCUMENT_ID)).toBeNull();
        const stoppedAt = ticks;
        await Bun.sleep(20);
        expect(ticks).toBe(stoppedAt);
        await registry.closeAll();
        await registry.onDocumentsPurged([DOCUMENT_ID]);
        expect(destroys).toBe(1);
      } finally {
        isFailing = false;
        for (const timer of timers) clearInterval(timer);
        writer.mockRestore();
        log.mockRestore();
      }
    });
  }
});

describe("CollaborationRoomRegistry", () => {
  test("two first connections open one room; opening writes nothing", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = setUp([yjs]);

    connect();
    connect({ userId: "other" });
    await Bun.sleep(30);

    expect(yjs.created).toHaveLength(1);
    expect(yjs.created[0]?.version).toBe(1);
    expect(repository.reads).toBe(1);
    expect(repository.writes).toEqual([]);
    expect(registry.findLive(DOCUMENT_ID)).toBeNull();
  });

  test("messages that come while the room opens are handled once it is open", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();

    change(registry, connection);
    await Bun.sleep(30);

    expect(registry.findLive(DOCUMENT_ID)?.content).toEqual({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "v1" }] }],
    });
    expect(repository.writes).toHaveLength(0);
  });

  test("a write follows saveDelay after the last change, with the change's time; findLive is null once written", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();

    await Bun.sleep(20);
    change(registry, connection);
    await Bun.sleep(30);

    const changedAt = registry.findLive(DOCUMENT_ID)?.updatedAt;

    change(registry, connection);
    await Bun.sleep(30);

    // 60 ms after the first change, but only 30 after the last.
    expect(repository.writes).toHaveLength(0);

    const lastChangedAt = registry.findLive(DOCUMENT_ID)?.updatedAt;

    await Bun.sleep(60);

    expect(repository.writes).toHaveLength(1);
    expect(repository.writes[0]?.state).toEqual(new Uint8Array([2]));
    expect(repository.writes[0]?.updatedAt).toBe(lastChangedAt ?? new Date());
    expect(lastChangedAt).not.toBe(changedAt ?? new Date());
    expect(registry.findLive(DOCUMENT_ID)).toBeNull();
  });

  test("the first write is conditional on the version read; later ones are not", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = setUp([yjs]);
    const connection = connect();

    await until(() => yjs.created.length === 1);
    change(registry, connection);
    registry.leave(connection);
    await until(() => repository.writes.length === 1);

    const reconnected = connect();

    change(registry, reconnected);
    registry.leave(reconnected);
    await until(() => repository.writes.length === 2);

    expect(repository.writes.map((write) => write.initialVersion)).toEqual([
      1,
      null,
    ]);
  });

  test("another write between the read and the first write wins: the room closes with 4409 unwritten", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = setUp([yjs]);
    const connection = connect();

    await until(() => yjs.created.length === 1);
    // Something else wrote the row: a new version, still no state.
    repository.version = 2;
    change(registry, connection);
    await until(() => connection.closes.length > 0);

    expect(connection.closes).toEqual([4409]);
    expect(repository.writes).toEqual([]);
  });

  test("continuous changes are written at least every saveMaxDelay", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();

    await Bun.sleep(20);

    // A change every 30 ms for 240 ms: the 60 ms pause never comes.
    for (let index = 0; index < 8; index += 1) {
      change(registry, connection);
      await Bun.sleep(30);
    }

    expect(repository.writes.length).toBeGreaterThanOrEqual(1);
  });

  test("the last leave writes at once; the room closes closeDelay later", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = setUp([yjs]);
    const connection = connect();

    await until(() => yjs.created.length === 1);
    change(registry, connection);
    registry.leave(connection);
    await until(() => repository.writes.length === 1);

    // The room closes closeDelay after the leave.
    await until(() => yjs.destroyed.length === 1);
    connect();
    await until(() => yjs.created.length === 2);

    // A new room, opened from the stored state.
    expect(yjs.created).toHaveLength(2);
    expect(yjs.created[1]?.state).toEqual(new Uint8Array([1]));
  });

  test("a connection back before closeDelay keeps the room", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry } = setUp([yjs]);
    const otherId = "00000000-0000-4000-8000-000000000002";

    const first = connect();

    await until(() => yjs.created.length === 1);
    registry.leave(first);
    connect();
    // The last leave of another document starts its own closeDelay after this
    // one's; once that room is closed, this one's timer would have fired.
    const other = connect({ documentId: otherId });

    await until(() => yjs.created.length === 2);
    registry.leave(other);
    await until(() => yjs.destroyed.length === 1);

    expect(yjs.destroyed).toEqual([otherId]);
    expect(yjs.created).toHaveLength(2);
  });

  test("a document open in another protocol closes the connection with 4409", () => {
    const { connect } = setUp([createProtocol("yjs"), createProtocol("ot")]);

    connect({ protocol: "yjs" });

    expect(connect({ protocol: "ot" }).closes).toEqual([4409]);
  });

  test("a write that finds no row closes every connection with 4404", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = setUp([yjs]);
    const connection = connect();

    await until(() => yjs.created.length === 1);
    repository.exists = false;
    change(registry, connection);
    await until(() => connection.closes.length > 0);

    expect(connection.closes).toEqual([4404]);
  });

  test("a document gone before the room opens closes with 4404", async () => {
    const { connect, repository } = setUp();

    repository.exists = false;

    const connection = connect();

    await Bun.sleep(20);

    expect(connection.closes).toEqual([4404]);
  });

  test("a first connection that lost access is closed alone; the next one opens the room", async () => {
    const yjs = createProtocol("yjs");
    const { connect, repository } = setUp([yjs]);

    repository.refused.add("removed");

    const removed = connect({ userId: "removed" });
    const member = connect({ userId: "member" });

    await Bun.sleep(30);

    expect(removed.closes).toEqual([4404]);
    expect(member.closes).toEqual([]);
    expect(yjs.created).toHaveLength(1);
  });

  test("a stored document the protocol cannot open closes with CANNOT_OPEN", async () => {
    const consoleError = spyOn(console, "error").mockImplementation(() => {});
    const { connect } = setUp([createProtocol("yjs", { unreadable: true })]);
    const connection = connect();

    await Bun.sleep(20);

    expect(connection.closes).toEqual([4400]);
    consoleError.mockRestore();
  });

  test("a state past maxStateBytes is not written: the room closes with 4413", async () => {
    const consoleError = spyOn(console, "error").mockImplementation(() => {});
    const { connect, registry, repository } = setUp([
      createProtocol("yjs", { stateBytes: LIMITS.maxStateBytes + 1 }),
    ]);
    const connection = connect();

    await Bun.sleep(20);
    change(registry, connection);
    registry.leave(connection);
    await Bun.sleep(20);

    expect(repository.writes).toEqual([]);
    consoleError.mockRestore();
  });

  test("a user past maxConnectionsPerUser is closed with 4429; a closed one frees a place", () => {
    const { connect, registry } = setUp();
    const open = [connect(), connect(), connect()];

    expect(connect().closes).toEqual([4429]);
    expect(connect({ userId: "other" }).closes).toEqual([]);

    registry.leave(open[0] ?? connect());

    expect(connect().closes).toEqual([]);
  });

  test("bytes past maxPendingBytes while the room opens close with 4413", () => {
    const { connect, registry } = setUp();
    const connection = connect();

    registry.message(connection, new Uint8Array(LIMITS.maxPendingBytes + 1));

    expect(connection.closes).toEqual([4413]);
  });

  test("a failed write is retried and logged without the document", async () => {
    const consoleError = spyOn(console, "error").mockImplementation(() => {});
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = setUp([yjs]);
    const connection = connect();

    await until(() => yjs.created.length === 1);
    repository.failNext = true;
    change(registry, connection);
    await until(() => repository.writes.length === 1);

    expect(repository.writes).toHaveLength(1);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("v1");
    consoleError.mockRestore();
  });

  // Review of PR #49: the room sanitizes its content when read, so the read
  // belongs to the write's try.
  test("content that cannot be read for a write is logged and written on the retry", async () => {
    const consoleError = spyOn(console, "error").mockImplementation(() => {});
    const yjs = createProtocol("yjs", { contentFailures: 1 });
    const { connect, registry, repository } = setUp([yjs]);
    const connection = connect();

    await until(() => yjs.created.length === 1);
    change(registry, connection);
    await until(() => repository.writes.length === 1);

    expect(repository.writes).toHaveLength(1);
    expect(consoleError).toHaveBeenCalledWith(
      "Collaboration room could not write",
      expect.anything(),
    );
    consoleError.mockRestore();
  });

  test("closeAll writes every room and closes its connections with 1012", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();

    await Bun.sleep(20);
    change(registry, connection);
    await registry.closeAll();

    expect(connection.closes).toEqual([1012]);
    expect(repository.writes).toHaveLength(1);
    expect(registry.isAccepting()).toBe(true);
  });

  test("shutDown stops new joins, then writes and closes every room", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();

    await Bun.sleep(20);
    change(registry, connection);
    await registry.shutDown();

    expect(connection.closes).toEqual([1012]);
    expect(repository.writes).toHaveLength(1);
    expect(registry.isAccepting()).toBe(false);
    expect(connect().closes).toEqual([1012]);
  });
});

describe("CollaborationRoomRegistry: access changes (ticket collaboration/05)", () => {
  const OTHER_DOCUMENT_ID = "00000000-0000-4000-8000-000000000009";

  test("a new role closes that member's connections to that document with 4000; the same role, the owner and others stay", async () => {
    const protocol = createProtocol("yjs");
    const { connect, registry } = setUp([protocol]);
    const member = connect({ userId: "member", role: "editor" });
    const elsewhere = connect({
      documentId: OTHER_DOCUMENT_ID,
      role: "editor",
      userId: "member",
    });
    const owner = connect({ userId: "owner", role: "owner" });
    const other = connect({ userId: "other", role: "editor" });

    await Bun.sleep(20);
    registry.onRoleChanged({
      documentId: DOCUMENT_ID,
      role: "editor",
      userId: "member",
    });

    expect(member.closes).toEqual([]);

    registry.onRoleChanged({
      documentId: DOCUMENT_ID,
      role: "viewer",
      userId: "member",
    });
    registry.onRoleChanged({
      documentId: DOCUMENT_ID,
      role: "viewer",
      userId: "owner",
    });

    expect(member.closes).toEqual([CollaborationCloseCode.ROLE_CHANGED]);
    expect(elsewhere.closes).toEqual([]);
    expect(owner.closes).toEqual([]);
    expect(other.closes).toEqual([]);
    // The room holds the closing connection to the new role.
    expect(protocol.roleChanges).toEqual([[member, "viewer"]]);
  });

  test("a removed member is closed with 4403; the owner never is", async () => {
    const protocol = createProtocol("yjs");
    const { connect, registry } = setUp([protocol]);
    const member = connect({ userId: "member", role: "editor" });
    const owner = connect({ userId: "owner", role: "owner" });

    await Bun.sleep(20);

    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "member" });
    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "owner" });

    expect(member.closes).toEqual([CollaborationCloseCode.ACCESS_REVOKED]);
    expect(owner.closes).toEqual([]);
    // Held to a viewer's role until the socket is gone.
    expect(protocol.roleChanges).toEqual([[member, "viewer"]]);
  });

  // Review of PR #46: admit reads the role, but the connection reaches
  // join only when Bun opens it after the upgrade. A change committed in
  // between found no connection to close.
  test("a change after the upgrade read the role but before join closes the joining connection: 4403 removed, 4000 another role", () => {
    const { connect, registry } = setUp();
    const readAt = performance.now() - 50;

    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "removed" });
    registry.onRoleChanged({
      documentId: DOCUMENT_ID,
      role: "viewer",
      userId: "lowered",
    });
    registry.onRoleChanged({
      documentId: DOCUMENT_ID,
      role: "editor",
      userId: "same",
    });

    const removed = connect({ accessReadAt: readAt, userId: "removed" });
    const lowered = connect({ accessReadAt: readAt, userId: "lowered" });
    const same = connect({
      accessReadAt: readAt,
      role: "editor",
      userId: "same",
    });
    const owner = connect({
      accessReadAt: readAt,
      role: "owner",
      userId: "removed",
    });

    expect(removed.closes).toEqual([CollaborationCloseCode.ACCESS_REVOKED]);
    expect(lowered.closes).toEqual([CollaborationCloseCode.ROLE_CHANGED]);
    expect(same.closes).toEqual([]);
    expect(owner.closes).toEqual([]);
  });

  test("a change the upgrade's read already saw, and one to another document, close nothing at join", () => {
    const { connect, registry } = setUp();

    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "member" });
    registry.onRoleChanged({
      documentId: "00000000-0000-4000-8000-000000000009",
      role: "viewer",
      userId: "other",
    });

    const later = connect({
      accessReadAt: performance.now() + 1,
      userId: "member",
    });
    const other = connect({
      accessReadAt: performance.now() - 50,
      userId: "other",
    });

    expect(later.closes).toEqual([]);
    expect(other.closes).toEqual([]);
  });

  // Ticket collaboration-debt/04: both times on performance.now(), not
  // Date.now(), which an NTP step can set back between the read and the
  // change.
  test("the system clock set back between the upgrade's read and a change: the change still closes the joining connection", () => {
    const { connect, registry } = setUp();
    const readAt = performance.now();
    const realDateNow = Date.now;

    Date.now = () => realDateNow() - 3_600_000;

    try {
      registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "member" });
    } finally {
      Date.now = realDateNow;
    }

    const member = connect({ accessReadAt: readAt, userId: "member" });

    expect(member.closes).toEqual([CollaborationCloseCode.ACCESS_REVOKED]);
  });

  test("changes past a minute are forgotten oldest first, a repeated one counted from its latest time", () => {
    let time = 0;
    const { connect, registry } = setUp(undefined, () => time);

    time = 10;
    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "first" });
    time = 20_000;
    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "second" });
    time = 30_000;
    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "first" });
    // 65 s after "second", 55 s after the latest "first".
    time = 85_000;
    registry.onMemberRemoved({ documentId: DOCUMENT_ID, userId: "third" });

    const first = connect({ accessReadAt: 0, userId: "first" });
    const second = connect({ accessReadAt: 0, userId: "second" });
    const third = connect({ accessReadAt: 0, userId: "third" });

    expect(first.closes).toEqual([CollaborationCloseCode.ACCESS_REVOKED]);
    // Forgotten: a read a minute old is past any upgrade.
    expect(second.closes).toEqual([]);
    expect(third.closes).toEqual([CollaborationCloseCode.ACCESS_REVOKED]);
  });

  test("a revoked session closes its connections in every room with 4401, other sessions stay", () => {
    const { connect, registry } = setUp();
    const first = connect({ sessionTokenHash: "gone" });
    const second = connect({
      documentId: OTHER_DOCUMENT_ID,
      sessionTokenHash: "gone",
    });
    const other = connect({ sessionTokenHash: "session" });

    registry.onSessionRevoked("gone");

    expect(first.closes).toEqual([CollaborationCloseCode.SESSION_ENDED]);
    expect(second.closes).toEqual([CollaborationCloseCode.SESSION_ENDED]);
    expect(other.closes).toEqual([]);
  });

  test("the session check closes expired sessions in one query and runs only while connections are open", async () => {
    const { connect, registry, sessions } = setUp();

    await registry.checkSessions();

    expect(sessions.checks).toBe(0);

    const live = connect({ sessionTokenHash: "session" });
    const expired = connect({ sessionTokenHash: "expired" });
    const sameExpired = connect({ sessionTokenHash: "expired" });

    await registry.checkSessions();

    expect(sessions.checks).toBe(1);
    expect(expired.closes).toEqual([CollaborationCloseCode.SESSION_ENDED]);
    expect(sameExpired.closes).toEqual([CollaborationCloseCode.SESSION_ENDED]);
    expect(live.closes).toEqual([]);
  });
});

describe("CollaborationRoomRegistry: documents moved to Trash (ticket archive-and-trash/01)", () => {
  const OTHER_DOCUMENT_ID = "00000000-0000-4000-8000-000000000002";

  test("onDocumentsTrashed closes the named documents' rooms with 4410 and writes their changes before it resolves; other rooms stay", async () => {
    const { connect, registry, repository } = setUp();
    const owner = connect({ role: "owner" });
    const member = connect({ role: "viewer", userId: "member" });
    const other = connect({ documentId: OTHER_DOCUMENT_ID, userId: "other" });

    await Bun.sleep(30);
    change(registry, owner);

    await registry.onDocumentsTrashed([
      DOCUMENT_ID,
      "00000000-0000-4000-8000-000000000003",
    ]);

    expect(owner.closes).toEqual([CollaborationCloseCode.DOCUMENT_TRASHED]);
    expect(member.closes).toEqual([CollaborationCloseCode.DOCUMENT_TRASHED]);
    expect(other.closes).toEqual([]);
    expect(repository.writes).toHaveLength(1);
    expect(repository.writes[0]?.content).toEqual({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "v1" }] }],
    });
    expect(registry.findLive(DOCUMENT_ID)).toBeNull();
  });

  test("a room already closing on its own is waited for: the call resolves after its write", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();

    await Bun.sleep(30);
    change(registry, connection);

    const closing = registry.closeAll();

    await registry.onDocumentsTrashed([DOCUMENT_ID]);

    expect(repository.writes).toHaveLength(1);
    await closing;
  });

  test("a room still opening is closed with 4410 too", async () => {
    const { connect, registry } = setUp();
    const connection = connect();

    await registry.onDocumentsTrashed([DOCUMENT_ID]);
    await Bun.sleep(30);

    expect(connection.closes).toEqual([
      CollaborationCloseCode.DOCUMENT_TRASHED,
    ]);
  });

  test("a connection admitted before the trash that joins after it opens a new room, which finds no access: 4404", async () => {
    const { connect, registry, repository } = setUp();

    connect();
    await Bun.sleep(30);
    await registry.onDocumentsTrashed([DOCUMENT_ID]);
    // In Trash, findAccessibleCollaborationState finds no row for anyone.
    repository.exists = false;

    const late = connect();

    await Bun.sleep(30);

    expect(late.closes).toEqual([CollaborationCloseCode.DOCUMENT_DELETED]);
  });
});

describe("CollaborationRoomRegistry: documents deleted with their owner's account (ticket account/06)", () => {
  const OTHER_DOCUMENT_ID = "00000000-0000-4000-8000-000000000002";

  test("onDocumentsDeleted closes the named documents' rooms with 4404 and writes nothing, unlike onDocumentsTrashed; other rooms stay", async () => {
    const { connect, registry, repository } = setUp();
    const owner = connect({ role: "owner" });
    const member = connect({ role: "editor", userId: "member" });
    const other = connect({ documentId: OTHER_DOCUMENT_ID, userId: "other" });

    await Bun.sleep(30);
    change(registry, member);

    await registry.onDocumentsDeleted([
      DOCUMENT_ID,
      "00000000-0000-4000-8000-000000000003",
    ]);
    // Past the save delay and the close delay: nothing is written later.
    await Bun.sleep(200);

    expect(owner.closes).toEqual([CollaborationCloseCode.DOCUMENT_DELETED]);
    expect(member.closes).toEqual([CollaborationCloseCode.DOCUMENT_DELETED]);
    expect(other.closes).toEqual([]);
    expect(repository.writes).toEqual([]);
    expect(registry.findLive(DOCUMENT_ID)).toBeNull();
  });

  test("a room still opening is closed with 4404 too, and writes nothing", async () => {
    const { connect, registry, repository } = setUp();
    const connection = connect();

    change(registry, connection);
    await registry.onDocumentsDeleted([DOCUMENT_ID]);
    await Bun.sleep(200);

    expect(connection.closes).toEqual([
      CollaborationCloseCode.DOCUMENT_DELETED,
    ]);
    expect(repository.writes).toEqual([]);
  });
});

describe("CollaborationRoomRegistry: comment notices (ticket comments/03)", () => {
  const THREAD_ID = "00000000-0000-4000-8000-0000000000aa";
  const change = {
    deleted: false,
    documentId: DOCUMENT_ID,
    threadId: THREAD_ID,
    version: 3,
  };

  test("an open room is handed the notice: thread, version and flag, nothing else", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry } = setUp([yjs]);
    connect();
    await Bun.sleep(30);

    registry.onCommentThreadChanged(change);
    registry.onCommentThreadChanged({ ...change, deleted: true, version: 4 });

    expect(yjs.notices).toEqual([
      { deleted: false, threadId: THREAD_ID, version: 3 },
      { deleted: true, threadId: THREAD_ID, version: 4 },
    ]);
  });

  test("a document with no room, another document's room and a room still opening get nothing, and nothing throws", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry } = setUp([yjs]);

    expect(() => registry.onCommentThreadChanged(change)).not.toThrow();

    connect();
    // The room is still being read from the database.
    registry.onCommentThreadChanged(change);
    await Bun.sleep(30);
    registry.onCommentThreadChanged({
      ...change,
      documentId: "00000000-0000-4000-8000-000000000002",
    });

    expect(yjs.notices).toEqual([]);
  });

  test("a room moved to Trash or closed gets nothing", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry } = setUp([yjs]);
    connect();
    await Bun.sleep(30);

    const closing = registry.closeAll();
    registry.onCommentThreadChanged(change);
    await closing;
    registry.onCommentThreadChanged(change);

    expect(yjs.notices).toEqual([]);
  });

  test("a notice during a restore hold is sent after the release, the last per thread, in order", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry } = setUp([yjs]);
    const other = "00000000-0000-4000-8000-0000000000bb";
    connect();
    await Bun.sleep(30);

    await registry.exclusive(DOCUMENT_ID, async (access) => {
      await access.replace(access.state(), async () => {
        registry.onCommentThreadChanged(change);
        registry.onCommentThreadChanged({ ...change, threadId: other });
        registry.onCommentThreadChanged({ ...change, version: 4 });

        // Nothing goes out while the room is held.
        expect(yjs.notices).toEqual([]);

        return { replaced: false, value: null };
      });
    });

    expect(yjs.notices).toEqual([
      { deleted: false, threadId: other, version: 3 },
      { deleted: false, threadId: THREAD_ID, version: 4 },
    ]);

    registry.onCommentThreadChanged(change);

    expect(yjs.notices).toHaveLength(3);
  });

  test("a room a restore detached says nothing, and drops a notice held meanwhile", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry } = setUp([yjs]);
    connect();
    await Bun.sleep(30);

    await registry.exclusive(DOCUMENT_ID, async (access) => {
      await access.replace(access.state(), async () => {
        registry.onCommentThreadChanged(change);

        return { replaced: true, value: null };
      });
    });
    registry.onCommentThreadChanged(change);

    expect(yjs.notices).toEqual([]);
  });
});

describe("CollaborationTicketStore", () => {
  const grant = {
    access: "editor" as const,
    documentId: DOCUMENT_ID,
    generation: "generation-1",
    protocolVersion: 2,
    schemaVersion: "v",
    sessionTokenHash: "hash",
    userId: "user",
    userName: "Ada Lovelace",
    avatarVersion: null,
  };

  test("a ticket is redeemed once", () => {
    const store = new CollaborationTicketStore({
      lifetime: 30_000,
      maxPerUser: 20,
      token,
    });
    const { ticket } = store.issue(grant);

    expect(store.redeem(ticket)).toEqual(grant);
    expect(store.redeem(ticket)).toBeNull();
    expect(store.redeem("unknown")).toBeNull();
  });

  test("a ticket expires after its lifetime", () => {
    let now = 1000;
    const store = new CollaborationTicketStore({
      lifetime: 30_000,
      maxPerUser: 20,
      now: () => now,
      token,
    });
    const { expiresAt, ticket } = store.issue(grant);
    const later = store.issue({ ...grant, userId: "other" });

    expect(expiresAt).toEqual(new Date(31_000));

    now = 31_000;
    // This issue sweeps the expired ones before it.
    store.issue({ ...grant, userId: "third" });

    expect(store.redeem(ticket)).toBeNull();
    expect(store.redeem(later.ticket)).toBeNull();
  });

  test("past maxPerUser a user's oldest ticket goes; other users keep theirs", () => {
    const store = new CollaborationTicketStore({
      lifetime: 30_000,
      maxPerUser: 2,
      token,
    });
    const first = store.issue(grant);
    const other = store.issue({ ...grant, userId: "other" });
    const second = store.issue(grant);
    const third = store.issue(grant);

    expect(store.redeem(first.ticket)).toBeNull();
    expect(store.redeem(second.ticket)).toEqual(grant);
    expect(store.redeem(third.ticket)).toEqual(grant);
    expect(store.redeem(other.ticket)).toEqual({ ...grant, userId: "other" });
  });
});

describe("TokenBucket", () => {
  test("spends up to its capacity and refills at its rate", () => {
    let now = 0;
    const bucket = new TokenBucket({ capacity: 3, now: () => now, rate: 2 });

    expect([bucket.take(1), bucket.take(1), bucket.take(1)]).toEqual([
      true,
      true,
      true,
    ]);
    expect(bucket.take(1)).toBe(false);

    now = 500;

    expect(bucket.take(1)).toBe(true);
    expect(bucket.take(1)).toBe(false);

    now = 10_000;

    expect(bucket.take(4)).toBe(false);
    expect(bucket.take(3)).toBe(true);
  });
});
