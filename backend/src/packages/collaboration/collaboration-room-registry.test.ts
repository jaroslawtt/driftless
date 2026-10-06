import { type DocumentAccessValue, type DocumentContent } from "@shared/index";
import { afterEach, describe, expect, spyOn, test } from "bun:test";
import {
  type CreateRoomParameters,
  type ICollaborationConnection,
  type ICollaborationProtocol,
  type ICollaborationRoom,
} from "./libs/interfaces/interfaces";
import { CollaborationRoomRegistry } from "./libs/packages/room-registry/room-registry";
import { CollaborationTicketStore } from "./libs/packages/ticket-store/ticket-store";
import { token } from "~/libs/packages/token/token";

// The room registry and the ticket store without a database or a socket:
// timings in milliseconds, a protocol whose rooms change on any message, a
// repository in memory.

const DOCUMENT_ID = "00000000-0000-4000-8000-000000000001";
const CONTENT: DocumentContent = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }],
};

type Write = { content: DocumentContent; state: null | Uint8Array };

class FakeConnection implements ICollaborationConnection {
  public readonly closes: number[] = [];

  public readonly role: DocumentAccessValue = "editor";

  public readonly userId = "user";

  private readonly onClose: (connection: FakeConnection) => void;

  public constructor(onClose: (connection: FakeConnection) => void) {
    this.onClose = onClose;
  }

  public close(code: number): void {
    this.closes.push(code);
    this.onClose(this);
  }

  public send(): void {}
}

const createProtocol = (name: string) => {
  const created: CreateRoomParameters[] = [];
  const protocol: ICollaborationProtocol = {
    name,
    createRoom: (parameters): ICollaborationRoom => {
      created.push(parameters);
      let version = 0;

      return {
        destroy: () => {},
        getContent: () => ({
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [{ type: "text", text: `v${version}` }],
            },
          ],
        }),
        getState: () => new Uint8Array([version]),
        join: () => {},
        leave: () => {},
        message: () => {
          version += 1;
          parameters.onChange();
        },
        setRole: () => {},
      };
    },
  };

  return { created, protocol };
};

const createRepository = () => {
  const writes: Write[] = [];
  const repository = {
    exists: true,
    failNext: false,
    initialized: 0,
    reads: 0,
    state: null as null | Uint8Array,
    writes,
    findAccessibleCollaborationState: async () => {
      repository.reads += 1;
      await Bun.sleep(5);

      return repository.exists
        ? {
            access: "owner" as const,
            content: CONTENT,
            state: repository.state,
          }
        : null;
    },
    initCollaborationState: async ({ state }: { state: Uint8Array }) => {
      repository.initialized += 1;
      repository.state = state;

      return true;
    },
    saveCollaborationState: async (write: Write & { id: string }) => {
      await Bun.sleep(1);

      if (repository.failNext) {
        repository.failNext = false;

        throw new Error("connection reset");
      }

      if (!repository.exists) {
        return false;
      }

      writes.push(write);
      repository.state = write.state;

      return true;
    },
  };

  return repository;
};

const TIMING = { closeDelay: 150, saveDelay: 60, saveMaxDelay: 150 };

const setUp = (protocols = [createProtocol("yjs")]) => {
  const repository = createRepository();
  const registry = new CollaborationRoomRegistry({
    documentRepository: repository,
    protocols: protocols.map(({ protocol }) => protocol),
    timing: TIMING,
  });
  const connect = (protocol = "yjs"): FakeConnection => {
    const connection = new FakeConnection((closed) => {
      registry.leave(closed);
    });

    registry.join(connection, { documentId: DOCUMENT_ID, protocol });

    return connection;
  };

  return { connect, registry, repository };
};

const registries: CollaborationRoomRegistry[] = [];

afterEach(async () => {
  await Promise.all(
    registries.splice(0).map((registry) => registry.closeAll()),
  );
});

const track = <T extends { registry: CollaborationRoomRegistry }>(
  value: T,
): T => {
  registries.push(value.registry);

  return value;
};

describe("CollaborationRoomRegistry", () => {
  test("two first connections open one room and build one state", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = track(setUp([yjs]));

    connect();
    connect();
    await Bun.sleep(30);

    expect(yjs.created).toHaveLength(1);
    expect(repository.reads).toBe(1);
    expect(repository.initialized).toBe(1);
    expect(registry.findLive(DOCUMENT_ID)).toBeNull();
  });

  test("messages that come while the room opens are handled once it is open", async () => {
    const { connect, registry, repository } = track(setUp());
    const connection = connect();

    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(30);

    expect(registry.findLive(DOCUMENT_ID)?.content).toEqual({
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "v1" }] }],
    });
    expect(repository.writes).toHaveLength(0);
  });

  test("a write follows saveDelay after the last change; findLive is null once written", async () => {
    const { connect, registry, repository } = track(setUp());
    const connection = connect();

    await Bun.sleep(20);
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(30);
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(30);

    // 60 ms after the first change, but only 30 after the last.
    expect(repository.writes).toHaveLength(0);

    await Bun.sleep(60);

    expect(repository.writes).toHaveLength(1);
    expect(repository.writes[0]?.state).toEqual(new Uint8Array([2]));
    expect(registry.findLive(DOCUMENT_ID)).toBeNull();
  });

  test("continuous changes are written at least every saveMaxDelay", async () => {
    const { connect, registry, repository } = track(setUp());
    const connection = connect();

    await Bun.sleep(20);

    // A change every 30 ms for 240 ms: the 60 ms pause never comes.
    for (let index = 0; index < 8; index += 1) {
      registry.message(connection, new Uint8Array([1]));
      await Bun.sleep(30);
    }

    expect(repository.writes.length).toBeGreaterThanOrEqual(1);
  });

  test("the last leave writes at once; the room closes closeDelay later", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry, repository } = track(setUp([yjs]));
    const connection = connect();

    await Bun.sleep(20);
    registry.message(connection, new Uint8Array([1]));
    registry.leave(connection);
    await Bun.sleep(10);

    expect(repository.writes).toHaveLength(1);

    await Bun.sleep(TIMING.closeDelay + 20);
    connect();
    await Bun.sleep(20);

    // A new room, opened from the stored state.
    expect(yjs.created).toHaveLength(2);
    expect(yjs.created[1]?.state).toEqual(new Uint8Array([1]));
  });

  test("a connection back before closeDelay keeps the room", async () => {
    const yjs = createProtocol("yjs");
    const { connect, registry } = track(setUp([yjs]));

    registry.leave(connect());
    await Bun.sleep(TIMING.closeDelay / 2);
    connect();
    await Bun.sleep(TIMING.closeDelay);

    expect(yjs.created).toHaveLength(1);
  });

  test("a document open in another protocol closes the connection with 4409", async () => {
    const { connect } = track(
      setUp([createProtocol("yjs"), createProtocol("ot")]),
    );

    connect("yjs");

    const other = connect("ot");

    expect(other.closes).toEqual([4409]);
  });

  test("a write that finds no row closes every connection with 4404", async () => {
    const { connect, registry, repository } = track(setUp());
    const connection = connect();

    await Bun.sleep(20);
    repository.exists = false;
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(TIMING.saveDelay + 30);

    expect(connection.closes).toEqual([4404]);
  });

  test("a document gone before the room opens closes with 4404", async () => {
    const { connect, repository } = track(setUp());

    repository.exists = false;

    const connection = connect();

    await Bun.sleep(20);

    expect(connection.closes).toEqual([4404]);
  });

  test("a failed write is retried and logged without the document", async () => {
    const consoleError = spyOn(console, "error").mockImplementation(() => {});
    const { connect, registry, repository } = track(setUp());
    const connection = connect();

    await Bun.sleep(20);
    repository.failNext = true;
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(TIMING.saveDelay * 2 + 40);

    expect(repository.writes).toHaveLength(1);
    expect(JSON.stringify(consoleError.mock.calls)).not.toContain("v1");
    consoleError.mockRestore();
  });

  test("closeAll writes every room and closes its connections with 1012", async () => {
    const { connect, registry, repository } = track(setUp());
    const connection = connect();

    await Bun.sleep(20);
    registry.message(connection, new Uint8Array([1]));
    await registry.closeAll();

    expect(connection.closes).toEqual([1012]);
    expect(repository.writes).toHaveLength(1);
  });
});

describe("CollaborationTicketStore", () => {
  const grant = {
    documentId: DOCUMENT_ID,
    schemaVersion: "v",
    sessionTokenHash: "hash",
    userId: "user",
  };

  test("a ticket is redeemed once", () => {
    const store = new CollaborationTicketStore({ lifetime: 30_000, token });
    const { ticket } = store.issue(grant);

    expect(store.redeem(ticket)).toEqual(grant);
    expect(store.redeem(ticket)).toBeNull();
    expect(store.redeem("unknown")).toBeNull();
  });

  test("a ticket expires after its lifetime", () => {
    let now = 1000;
    const store = new CollaborationTicketStore({
      lifetime: 30_000,
      now: () => now,
      token,
    });
    const { expiresAt, ticket } = store.issue(grant);

    expect(expiresAt).toEqual(new Date(31_000));

    now = 31_000;

    expect(store.redeem(ticket)).toBeNull();
  });
});
