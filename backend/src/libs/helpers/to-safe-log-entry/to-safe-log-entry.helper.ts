type SafeLogEntry = {
  // SQLSTATE of a database error, e.g. "22021" or "23505".
  code?: string;
  constraint?: string;
  name: string;
};

const readString = (source: object, key: string): string | undefined => {
  const value: unknown = Reflect.get(source, key);

  return typeof value === "string" ? value : undefined;
};

// What of an unhandled error may go to the log. A Drizzle query error carries
// the SQL and its parameters in `message` (and so in `stack`) and in `params`:
// for a user insert that is the email and the argon2id hash. So nothing
// free-form is kept — only the error's name and, for a database error, the
// SQLSTATE and constraint name that postgres.js puts on `cause`.
const toSafeLogEntry = (error: unknown): SafeLogEntry => {
  if (!(error instanceof Error)) {
    return { name: typeof error };
  }

  // DrizzleQueryError leaves `name` as "Error"; its class name says more.
  const entry: SafeLogEntry = {
    name: error.name === "Error" ? error.constructor.name : error.name,
  };
  const { cause } = error;

  if (typeof cause === "object" && cause !== null) {
    const code = readString(cause, "code");
    const constraint = readString(cause, "constraint_name");

    if (code !== undefined) {
      entry.code = code;
    }

    if (constraint !== undefined) {
      entry.constraint = constraint;
    }
  }

  return entry;
};

export { type SafeLogEntry, toSafeLogEntry };
