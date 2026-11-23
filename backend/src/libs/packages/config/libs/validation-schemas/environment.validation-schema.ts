import { GoogleSignInRule, PRODUCT_NAME } from "@shared/index";
import { z } from "zod";

const DEFAULT_PORT = 3001;
const MIN_PORT = 1;
const MAX_PORT = 65_535;
const DEFAULT_FRONTEND_ORIGIN = "http://localhost:3000";

const DEFAULT_SMTP_PORT = 1025;
const DEFAULT_MAIL_FROM = `${PRODUCT_NAME} <no-reply@larption.local>`;
const MAIL_FROM_PATTERN = /^(?:[^<>\r\n]+ )?<([^<>\r\n]+)>$|^([^<>\s]+)$/;

const isMailFrom = (value: string): boolean => {
  const match = MAIL_FROM_PATTERN.exec(value);
  const address = match?.[1] ?? match?.[2];

  return address !== undefined && z.email().safeParse(address).success;
};

const emptyAsUndefined = (value: unknown): unknown => {
  return value === "" ? undefined : value;
};

// ADR-0026, decision 10: no trailing slash, query or fragment; https, and
// http only outside production (the fake provider of the tests and e2e runs).
const isIssuer = (value: string, isProduction: boolean): boolean => {
  if (!URL.canParse(value)) {
    return false;
  }

  const url = new URL(value);

  return (
    !value.endsWith("/") &&
    url.search === "" &&
    url.hash === "" &&
    (url.protocol === "https:" || (url.protocol === "http:" && !isProduction))
  );
};

const environmentValidationSchema = z
  .object({
    // An empty PORT= line means "not set". Only plain digits count as a port:
    // Number() would also accept "0x10" and "1e3".
    PORT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^\d+$/, "must be a whole number")
        .transform(Number)
        .pipe(z.number().int().min(MIN_PORT).max(MAX_PORT))
        .default(DEFAULT_PORT),
    ),
    DATABASE_URL: z
      .url({ protocol: /^postgres(ql)?$/ })
      .refine((value) => new URL(value).hostname !== "", {
        message: "must include a host",
      }),
    // The frontend's origin, which a websocket upgrade's Origin header must
    // equal (ADR-0010, decision 3). An origin and nothing else: no path, no
    // query, no trailing slash, as browsers send the header. Not set (or an
    // empty line): the dev frontend's, as PORT defaults to the dev port, so an
    // older backend/.env still starts.
    FRONTEND_ORIGIN: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .url({ protocol: /^https?$/ })
        .refine((value) => new URL(value).origin === value, {
          message: "must be an origin such as http://localhost:3000",
        })
        .default(DEFAULT_FRONTEND_ORIGIN),
    ),
    // ADR-0022, decision 1: the directory of attachment files, one process
    // and one disk. Not set (or an empty line): `backend/.data/attachments`.
    ATTACHMENTS_DIR: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(1).optional(),
    ),
    // ADR-0024, decision 2. Not set (or an empty line): nothing is sent and the
    // log gets the kind of each mail only. `bun test` ignores both.
    SMTP_HOST: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().min(1).optional(),
    ),
    SMTP_PORT: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .regex(/^\d+$/, "must be a whole number")
        .transform(Number)
        .pipe(z.number().int().min(MIN_PORT).max(MAX_PORT))
        .default(DEFAULT_SMTP_PORT),
    ),
    // The sender: `a@b.c` or `Name <a@b.c>`.
    MAIL_FROM: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z
        .string()
        .refine(isMailFrom, {
          message: `must be an address such as ${PRODUCT_NAME} <no-reply@example.com>`,
        })
        .default(DEFAULT_MAIL_FROM),
    ),
    // ADR-0017, decision 6: "true" starts the strict generation-aware mode
    // (restore enabled; clients without the protocol are refused). Anything
    // else, or nothing, keeps the transitional protocol and restore off.
    HISTORY_RESTORE_ENABLED: z
      .enum(["true", "false", ""])
      .optional()
      .transform((value) => value === "true"),
    // ADR-0029, decision 15: web publishing is on unless "false" is set (the
    // owner's routes and GET /account/publications). Off, those routes answer
    // 404 before the session is read. Not set or empty: on.
    WEB_PUBLISHING_ENABLED: z
      .enum(["true", "false", ""])
      .optional()
      .transform((value) => value !== "false"),
    // ADR-0026, decision 10: both set turn Google sign-in on, neither leaves it
    // off, one alone stops the start (checked below). An empty line is not set.
    GOOGLE_CLIENT_ID: z.preprocess(
      emptyAsUndefined,
      z.string().min(1).optional(),
    ),
    GOOGLE_CLIENT_SECRET: z.preprocess(
      emptyAsUndefined,
      z.string().min(1).optional(),
    ),
    GOOGLE_ISSUER: z.preprocess(
      emptyAsUndefined,
      z.url({ protocol: /^https?$/ }).default(GoogleSignInRule.DEFAULT_ISSUER),
    ),
    NODE_ENV: z.string().optional(),
  })
  .superRefine((environment, context) => {
    const hasId = environment.GOOGLE_CLIENT_ID !== undefined;
    const hasSecret = environment.GOOGLE_CLIENT_SECRET !== undefined;

    if (hasId !== hasSecret) {
      context.addIssue({
        code: "custom",
        message:
          "GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET must be set together",
        path: [hasId ? "GOOGLE_CLIENT_SECRET" : "GOOGLE_CLIENT_ID"],
      });
    }

    if (
      !isIssuer(
        environment.GOOGLE_ISSUER,
        environment.NODE_ENV === "production",
      )
    ) {
      context.addIssue({
        code: "custom",
        message:
          "must be an https URL with no trailing slash, query or fragment (http only outside production)",
        path: ["GOOGLE_ISSUER"],
      });
    }
  });

export { environmentValidationSchema };
