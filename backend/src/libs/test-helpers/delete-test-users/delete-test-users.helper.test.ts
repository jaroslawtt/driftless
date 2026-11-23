import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import { deleteTestUsers } from "./delete-test-users.helper";
import { database } from "~/libs/packages/database/database";
import { notificationProducer } from "~/packages/notifications/notifications";
import { userModel } from "~/packages/users/user.model";

const ids: string[] = [];

const createUser = async (): Promise<string> => {
  const [row] = await database.client
    .insert(userModel)
    .values({
      email: `delete-helper-${crypto.randomUUID()}@example.com`,
      fullName: "Delete Helper",
      passwordHash: "x",
    })
    .returning({ id: userModel.id });

  if (row === undefined) {
    throw new Error("no row");
  }

  ids.push(row.id);

  return row.id;
};

const exists = async (id: string): Promise<boolean> => {
  const rows = await database.client
    .select({ id: userModel.id })
    .from(userModel)
    .where(eq(userModel.id, id));

  return rows.length > 0;
};

afterEach(async () => {
  await deleteTestUsers(ids.splice(0), { settled: () => Promise.resolve() });
});

describe("deleteTestUsers", () => {
  test("retries a delete Postgres cancelled as a deadlock victim", async () => {
    const id = await createUser();
    const realDelete = database.client.delete.bind(database.client);
    let failures = 2;
    const spy = spyOn(database.client, "delete").mockImplementation(((
      table: typeof userModel,
    ) => {
      if (failures > 0) {
        failures -= 1;

        throw new Error("Failed query", {
          cause: Object.assign(new Error("deadlock detected"), {
            code: "40P01",
          }),
        });
      }

      return realDelete(table);
    }) as typeof database.client.delete);

    try {
      await deleteTestUsers([id], { settled: () => Promise.resolve() });
    } finally {
      spy.mockRestore();
    }

    expect(failures).toBe(0);
    expect(await exists(id)).toBe(false);
  });

  test("gives up after the fourth deadlock", async () => {
    const spy = spyOn(database.client, "delete").mockImplementation((() => {
      throw new Error("Failed query", {
        cause: Object.assign(new Error("deadlock detected"), {
          code: "40P01",
        }),
      });
    }) as typeof database.client.delete);

    try {
      await expect(
        deleteTestUsers([crypto.randomUUID()], {
          settled: () => Promise.resolve(),
        }),
      ).rejects.toBeDefined();
      expect(spy).toHaveBeenCalledTimes(4);
    } finally {
      spy.mockRestore();
    }
  });

  test("does not retry an error with another code", async () => {
    // A malformed uuid is SQLSTATE 22P02, not a deadlock.
    let calls = 0;

    await expect(
      deleteTestUsers(["not-a-uuid"], {
        settled: () => {
          calls += 1;

          return Promise.resolve();
        },
      }),
    ).rejects.toBeDefined();
    expect(calls).toBe(1);
  });

  test("waits for notification writes before deleting", async () => {
    const id = await createUser();
    const order: string[] = [];
    const spy = spyOn(notificationProducer, "settled").mockImplementation(
      async () => {
        await Bun.sleep(50);
        order.push("settled");
        order.push(String(await exists(id)));
      },
    );

    try {
      await deleteTestUsers([id]);
      order.push(String(await exists(id)));
    } finally {
      spy.mockRestore();
    }

    expect(order).toEqual(["settled", "true", "false"]);
  });
});
