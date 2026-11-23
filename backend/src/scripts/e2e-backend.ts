import postgres from "postgres";

// The backend of every `pnpm e2e:*` run (the `command` of each
// `e2e/*/playwright.config.ts`, ticket debt-cleanup/03). A starting backend
// runs the retention purges and the attachment sweeper at once, over every
// row of the shared driftless_test, and the tests of those purgers (in other
// worktrees) seed such rows under session-level advisory locks. So this
// wrapper, like the process tests, takes the three locks in the same order
// (5005004, 5005003, 5005002) on a connection of its own, starts
// `bun run src/index.ts` with its own environment, polls `/auth/me` (a 401 is
// an answer) and lets the locks go after the first answer. It passes
// SIGTERM and SIGINT to the backend and exits with its code.
const START_LOCK_KEYS = [5_005_004, 5_005_003, 5_005_002];
const POLL_INTERVAL_MS = 50;
const START_TIMEOUT_MS = 120_000;
const SIGNALS = ["SIGTERM", "SIGINT"] as const;
const SIGNAL_EXIT_CODES = { SIGINT: 130, SIGTERM: 143 } as const;

const databaseUrl = process.env["DATABASE_URL"];
const port = process.env["PORT"] ?? "3001";

if (databaseUrl === undefined || !databaseUrl.endsWith("_test")) {
  throw new Error(
    "e2e-backend: DATABASE_URL must name a database ending in _test.",
  );
}

const lockConnection = postgres(databaseUrl, {
  max: 1,
  onnotice: () => {},
});

let isLockHeld = false;

const releaseLocks = async (): Promise<void> => {
  if (!isLockHeld) return;

  isLockHeld = false;

  try {
    // Ending the session releases them too; the explicit unlock keeps the
    // order the other holders use.
    for (const key of START_LOCK_KEYS.toReversed()) {
      await lockConnection`SELECT pg_advisory_unlock(${key})`;
    }
  } finally {
    await lockConnection.end();
  }
};

const isAnswering = async (): Promise<boolean> => {
  try {
    await fetch(`http://127.0.0.1:${port}/auth/me`);

    return true;
  } catch {
    return false;
  }
};

isLockHeld = true;

for (const key of START_LOCK_KEYS) {
  await lockConnection`SELECT pg_advisory_lock(${key})`;
}

const child = Bun.spawn(["bun", "run", "src/index.ts"], {
  env: process.env,
  stderr: "inherit",
  stdin: "ignore",
  stdout: "inherit",
});
let receivedSignal: (typeof SIGNALS)[number] | null = null;

for (const signal of SIGNALS) {
  process.on(signal, () => {
    receivedSignal ??= signal;
    child.kill(signal);
  });
}

void (async () => {
  const deadline = Date.now() + START_TIMEOUT_MS;

  while (child.exitCode === null && child.signalCode === null) {
    if (await isAnswering()) break;

    if (Date.now() > deadline) {
      process.stderr.write("e2e-backend: the backend did not answer.\n");
      child.kill("SIGTERM");

      break;
    }

    await Bun.sleep(POLL_INTERVAL_MS);
  }

  await releaseLocks();
})();

await child.exited;
await releaseLocks();

// A child ended by a signal has no exit code: the shell's 128 + number.
process.exit(child.exitCode ?? SIGNAL_EXIT_CODES[receivedSignal ?? "SIGTERM"]);
