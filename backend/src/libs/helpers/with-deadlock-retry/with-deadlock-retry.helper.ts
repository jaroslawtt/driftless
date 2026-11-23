// SQLSTATE of a transaction PostgreSQL cancelled to break a deadlock.
const DEADLOCK_CODE = "40P01";

const DEFAULT_ATTEMPTS = 3;

const readCode = (source: unknown): unknown =>
  typeof source === "object" && source !== null
    ? Reflect.get(source, "code")
    : undefined;

// A Drizzle query error keeps the driver's error on `cause`.
const isDeadlock = (error: unknown): boolean =>
  readCode(error) === DEADLOCK_CODE ||
  (error instanceof Error && readCode(error.cause) === DEADLOCK_CODE);

// Runs `work` again when PostgreSQL cancelled it as a deadlock victim
// (SQLSTATE 40P01), up to `attempts` runs in all; any other error is thrown
// at once, and so is the deadlock of the last run. Only for work that is safe
// to repeat: a whole transaction whose earlier run rolled back.
const withDeadlockRetry = async <T>(
  work: () => Promise<T>,
  { attempts = DEFAULT_ATTEMPTS }: { attempts?: number } = {},
): Promise<T> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await work();
    } catch (error: unknown) {
      if (!isDeadlock(error) || attempt >= attempts) {
        throw error;
      }
    }
  }
};

export { withDeadlockRetry };
