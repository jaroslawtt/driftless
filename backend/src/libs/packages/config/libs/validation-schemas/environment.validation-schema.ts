import { z } from "zod";

const DEFAULT_PORT = 3001;
const MIN_PORT = 1;
const MAX_PORT = 65_535;
const DEFAULT_FRONTEND_ORIGIN = "http://localhost:3000";

const environmentValidationSchema = z.object({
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
  // ADR-0017, decision 6: "true" starts the strict generation-aware mode
  // (restore enabled; clients without the protocol are refused). Anything
  // else, or nothing, keeps the transitional protocol and restore off.
  HISTORY_RESTORE_ENABLED: z
    .enum(["true", "false", ""])
    .optional()
    .transform((value) => value === "true"),
});

export { environmentValidationSchema };
