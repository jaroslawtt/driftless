import { type DocumentContent } from "@shared/index";
import { afterEach, describe, expect, test } from "bun:test";
import {
  type ICollaborationConnection,
  type ICollaborationProtocol,
} from "./libs/interfaces/interfaces";
import { CollaborationRoomRegistry } from "./libs/packages/room-registry/room-registry";

// The registry's automatic history schedule without a database or a socket:
// real timers at a small scale (idle 60 ms, at most 200 ms of continuous
// edits), a protocol whose rooms change on any message. The schedule itself
// is tested in controlled time in history-scheduler.test.ts.

const DOCUMENT_ID = "00000000-0000-4000-8000-000000000002";
const CONTENT: DocumentContent = {
  type: "doc",
  content: [{ type: "paragraph", content: [{ type: "text", text: "x" }] }],
};
const HISTORY_TIMING = {
  idleDelay: 60,
  maxAttempts: 2,
  maxDelay: 200,
  retryDelay: 30,
};
const ROOM_TIMING = {
  closeDelay: 1000,
  saveDelay: 10,
  saveMaxDelay: 50,
  sessionCheckInterval: 60_000,
};

const setUp = ({ captureFails = 0 } = {}) => {
  let version = 0;
  let failuresLeft = captureFails;
  const log: string[] = [];
  const protocol: ICollaborationProtocol = {
    name: "yjs",
    createRoom: ({ onChange }) => ({
      announceComment: () => {},
      destroy: () => {},
      getContent: () => CONTENT,
      getState: () => new Uint8Array([version]),
      join: () => {},
      leave: () => {},
      message: () => {
        version += 1;
        onChange();
      },
      setRole: () => {},
    }),
  };
  const writes: { baseline: boolean | undefined }[] = [];
  const registry = new CollaborationRoomRegistry({
    documentRepository: {
      findAccessibleCollaborationState: async () => ({
        access: "owner" as const,
        content: CONTENT,
        generation: "generation-1",
        state: null,
        version: 1,
      }),
      saveCollaborationState: async (write) => {
        writes.push({ baseline: write.ensureBaseline });
        log.push(`save:${version}`);
        return "saved" as const;
      },
    },
    history: {
      capture: async (_id, reason) => {
        log.push(`capture:${reason}`);
        if (failuresLeft > 0) {
          failuresLeft -= 1;
          throw new Error("history unavailable");
        }
      },
      timing: HISTORY_TIMING,
    },
    limits: {
      maxConnectionsPerUser: 5,
      maxPendingBytes: 100,
      maxStateBytes: 64,
    },
    protocols: [protocol],
    sessionRepository: { findValidTokenHashes: async () => new Set(["s"]) },
    timing: ROOM_TIMING,
  });
  const connection: ICollaborationConnection = {
    accessReadAt: performance.now(),
    close: () => registry.leave(connection),
    role: "editor",
    send: () => {},
    sessionTokenHash: "s",
    userId: "user",
    userName: "Ada",
  };
  registry.join(connection, { documentId: DOCUMENT_ID, protocol: "yjs" });
  return { connection, log, registry, writes };
};

const registries: CollaborationRoomRegistry[] = [];
afterEach(async () => {
  await Promise.all(registries.splice(0).map((item) => item.closeAll()));
});
const start = (options?: Parameters<typeof setUp>[0]) => {
  const value = setUp(options);
  registries.push(value.registry);
  return value;
};
const captures = (log: string[]) =>
  log.filter((entry) => entry.startsWith("capture"));

describe("registry automatic history", () => {
  test("a point comes after the idle time, once, and only after the write", async () => {
    const { connection, log, registry } = start();
    await Bun.sleep(20);
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(30);
    expect(captures(log)).toHaveLength(0);
    await Bun.sleep(120);
    expect(captures(log)).toEqual(["capture:changed"]);
    expect(log.indexOf("save:1")).toBeLessThan(log.indexOf("capture:changed"));
    await Bun.sleep(150);
    expect(captures(log)).toHaveLength(1);
  });

  test("continuous edits get a point before the idle time ever passes", async () => {
    const { connection, log, registry } = start();
    await Bun.sleep(20);
    for (let index = 0; index < 11; index += 1) {
      registry.message(connection, new Uint8Array([1]));
      await Bun.sleep(25);
    }
    expect(log).toContain("capture:changed");
  });

  test("an open without edits is only a check at the idle time", async () => {
    const { log } = start();
    await Bun.sleep(20);
    expect(log).toEqual([]);
    await Bun.sleep(100);
    expect(log).toEqual(["capture:opened"]);
  });

  test("closing a room with edits records them at once, after the final write", async () => {
    const { connection, log, registry } = start();
    await Bun.sleep(20);
    registry.message(connection, new Uint8Array([1]));
    await registry.closeAll();
    expect(log.at(-1)).toBe("capture:changed");
    expect(captures(log)).toHaveLength(1);
    await Bun.sleep(150);
    expect(captures(log)).toHaveLength(1);
  });

  test("a failing history leaves the saved edits and retries a bounded number of times", async () => {
    const { connection, log, registry } = start({ captureFails: 1 });
    await Bun.sleep(20);
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(300);
    expect(log.filter((entry) => entry === "save:1")).toHaveLength(1);
    expect(captures(log)).toHaveLength(2);
  });

  test("the first write asks for a baseline, later writes of the room do not", async () => {
    const { connection, registry, writes } = start();
    await Bun.sleep(20);
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(40);
    registry.message(connection, new Uint8Array([1]));
    await Bun.sleep(60);
    expect(writes.map(({ baseline }) => baseline)).toEqual([true, false]);
  });
});
