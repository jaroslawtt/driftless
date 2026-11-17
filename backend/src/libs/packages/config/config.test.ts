import { describe, expect, test } from "bun:test";
import { DEFAULT_ATTACHMENTS_DIR, parse } from "./config.package";

const DATABASE_URL = "postgres://driftless:driftless@localhost:5432/driftless";
const FRONTEND_ORIGIN = "http://localhost:3000";
const DEFAULT_MAIL = {
  from: "Driftless <no-reply@driftless.local>",
  smtp: null,
};

const expectRejected = (
  result: ReturnType<typeof parse>,
  variable: string,
): void => {
  expect(result.success).toBe(false);

  if (!result.success) {
    expect(result.message).toContain(variable);
  }
};

const expectPort = (result: ReturnType<typeof parse>, port: number): void => {
  expect(result).toEqual({
    success: true,
    config: {
      app: { port },
      attachments: { dir: DEFAULT_ATTACHMENTS_DIR },
      collaboration: { frontendOrigin: FRONTEND_ORIGIN },
      database: { url: DATABASE_URL },
      history: { restoreEnabled: false },
      mail: DEFAULT_MAIL,
    },
  });
};

describe("config parse", () => {
  test("rejects an environment without DATABASE_URL", () => {
    expectRejected(parse({ PORT: "3001" }), "DATABASE_URL");
  });

  test("rejects a DATABASE_URL that is not a postgres URL", () => {
    expectRejected(
      parse({ DATABASE_URL: "mysql://localhost/driftless" }),
      "DATABASE_URL",
    );
  });

  test("rejects a DATABASE_URL without a host", () => {
    expectRejected(parse({ DATABASE_URL: "postgres://" }), "DATABASE_URL");
    expectRejected(parse({ DATABASE_URL: "postgres:x" }), "DATABASE_URL");
  });

  test("accepts the postgresql:// scheme", () => {
    const url = "postgresql://driftless:driftless@localhost:5432/driftless";

    expect(parse({ DATABASE_URL: url, FRONTEND_ORIGIN })).toEqual({
      success: true,
      config: {
        app: { port: 3001 },
        attachments: { dir: DEFAULT_ATTACHMENTS_DIR },
        collaboration: { frontendOrigin: FRONTEND_ORIGIN },
        database: { url },
        history: { restoreEnabled: false },
        mail: DEFAULT_MAIL,
      },
    });
  });

  test("rejects a PORT that is not a whole number", () => {
    for (const port of ["three thousand", "0x10", "1e3", "30.5", "-1"]) {
      expectRejected(
        parse({ DATABASE_URL, FRONTEND_ORIGIN, PORT: port }),
        "PORT",
      );
    }
  });

  test("rejects a PORT outside 1-65535", () => {
    expectRejected(parse({ DATABASE_URL, FRONTEND_ORIGIN, PORT: "0" }), "PORT");
    expectRejected(
      parse({ DATABASE_URL, FRONTEND_ORIGIN, PORT: "65536" }),
      "PORT",
    );
  });

  test("defaults PORT to 3001 when it is not set or empty", () => {
    expectPort(parse({ DATABASE_URL, FRONTEND_ORIGIN }), 3001);
    expectPort(parse({ DATABASE_URL, FRONTEND_ORIGIN, PORT: "" }), 3001);
  });

  test("reads PORT and DATABASE_URL from the environment", () => {
    expectPort(parse({ DATABASE_URL, FRONTEND_ORIGIN, PORT: "4010" }), 4010);
    expectPort(parse({ DATABASE_URL, FRONTEND_ORIGIN, PORT: "65535" }), 65_535);
  });

  test("defaults FRONTEND_ORIGIN to the dev frontend when it is not set or empty", () => {
    for (const environment of [
      { DATABASE_URL },
      { DATABASE_URL, FRONTEND_ORIGIN: "" },
    ]) {
      const result = parse(environment);

      expect(result.success && result.config.collaboration).toEqual({
        frontendOrigin: "http://localhost:3000",
      });
    }
  });

  test("rejects a FRONTEND_ORIGIN that is not a bare http(s) origin", () => {
    for (const origin of [
      "localhost:3000",
      "ftp://localhost:3000",
      "http://localhost:3000/",
      "http://localhost:3000/app",
      "http://localhost:3000?x=1",
      "http://user@localhost:3000",
    ]) {
      expectRejected(
        parse({ DATABASE_URL, FRONTEND_ORIGIN: origin }),
        "FRONTEND_ORIGIN",
      );
    }
  });

  test("reads FRONTEND_ORIGIN as the collaboration origin", () => {
    const result = parse({
      DATABASE_URL,
      FRONTEND_ORIGIN: "https://app.example.com",
    });

    expect(result.success && result.config.collaboration).toEqual({
      frontendOrigin: "https://app.example.com",
    });
  });

  test("enables strict history mode only on an explicit true", () => {
    for (const [value, expected] of [
      ["true", true],
      ["false", false],
      ["", false],
      [undefined, false],
    ] as const) {
      const result = parse({
        DATABASE_URL,
        HISTORY_RESTORE_ENABLED: value,
      });

      expect(result.success && result.config.history.restoreEnabled).toBe(
        expected,
      );
    }

    expect(
      parse({ DATABASE_URL, HISTORY_RESTORE_ENABLED: "yes" }).success,
    ).toBe(false);
  });

  test("sends nothing without SMTP_HOST", () => {
    for (const host of [undefined, ""]) {
      const result = parse({
        DATABASE_URL,
        SMTP_HOST: host,
        SMTP_PORT: "2525",
      });

      expect(result.success && result.config.mail.smtp).toBe(null);
    }
  });

  test("reads the SMTP settings and the sender", () => {
    const result = parse({
      DATABASE_URL,
      MAIL_FROM: "ada@example.com",
      SMTP_HOST: "localhost",
    });

    expect(result.success && result.config.mail).toEqual({
      from: "ada@example.com",
      smtp: { host: "localhost", port: 1025 },
    });
  });

  test("rejects a bad SMTP_PORT or MAIL_FROM", () => {
    for (const port of ["abc", "0", "65536", "1e3", "-1"]) {
      expectRejected(
        parse({ DATABASE_URL, SMTP_HOST: "localhost", SMTP_PORT: port }),
        "SMTP_PORT",
      );
    }

    for (const from of ["nobody", "Ada <nobody>", "a@b.c, d@e.f", "<>"]) {
      expectRejected(parse({ DATABASE_URL, MAIL_FROM: from }), "MAIL_FROM");
    }
  });
});
