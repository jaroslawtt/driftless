import { resolve } from "node:path";
import { type ConfigParseResult, type Environment } from "./libs/types/types";
import { environmentValidationSchema } from "./libs/validation-schemas/validation-schemas";

// `backend/.data/attachments`, next to this file's `src`, not the cwd.
const DEFAULT_ATTACHMENTS_DIR = resolve(
  import.meta.dir,
  "../../../../.data/attachments",
);

// Pure on purpose: it never exits the process, so tests can feed it any
// environment. The barrel decides what a failed parse means for the server.
const parse = (environment: Environment): ConfigParseResult => {
  const result = environmentValidationSchema.safeParse(environment);

  if (!result.success) {
    const problems = result.error.issues.map((issue) => {
      return `  - ${issue.path.join(".")}: ${issue.message}`;
    });

    return {
      success: false,
      message: ["Invalid environment:", ...problems].join("\n"),
    };
  }

  return {
    success: true,
    config: {
      app: { port: result.data.PORT },
      attachments: {
        dir:
          result.data.ATTACHMENTS_DIR === undefined
            ? DEFAULT_ATTACHMENTS_DIR
            : resolve(result.data.ATTACHMENTS_DIR),
      },
      collaboration: { frontendOrigin: result.data.FRONTEND_ORIGIN },
      database: { url: result.data.DATABASE_URL },
      mail: {
        from: result.data.MAIL_FROM,
        smtp:
          result.data.SMTP_HOST === undefined
            ? null
            : { host: result.data.SMTP_HOST, port: result.data.SMTP_PORT },
      },
      history: { restoreEnabled: result.data.HISTORY_RESTORE_ENABLED },
    },
  };
};

export { DEFAULT_ATTACHMENTS_DIR, parse };
