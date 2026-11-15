import { describe, expect, test } from "bun:test";
import { config } from "./config";

// The preload pins HISTORY_RESTORE_ENABLED off (bun-test.setup.ts), so a
// developer's backend/.env with the strict history mode on cannot turn the
// suites' transitional-protocol clients into 426s (ticket version-history/07).
// The same file is its own child: run with the flag on in the environment
// it checks what the config package read after the preload.
const CHILD_FLAG = "DRIFTLESS_PINNED_ENVIRONMENT_CHILD";

describe("the test environment", () => {
  if (Bun.env[CHILD_FLAG] === "1") {
    test("reads the strict history mode as off whatever the environment says", () => {
      expect(config.history.restoreEnabled).toBe(false);
    });
  } else {
    test("a developer's HISTORY_RESTORE_ENABLED=true does not reach the suites", async () => {
      const child = Bun.spawn(["bun", "test", import.meta.path], {
        cwd: `${import.meta.dir}/../../../..`,
        env: {
          ...Bun.env,
          [CHILD_FLAG]: "1",
          HISTORY_RESTORE_ENABLED: "true",
        },
        stderr: "pipe",
        stdout: "pipe",
      });
      const [output, exitCode] = await Promise.all([
        new Response(child.stderr).text(),
        child.exited,
      ]);

      expect(output).toContain("1 pass");
      expect(exitCode).toBe(0);
    });
  }
});
