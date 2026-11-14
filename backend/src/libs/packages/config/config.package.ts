import { type ConfigParseResult, type Environment } from "./libs/types/types";
import { environmentValidationSchema } from "./libs/validation-schemas/validation-schemas";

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
      collaboration: { frontendOrigin: result.data.FRONTEND_ORIGIN },
      database: { url: result.data.DATABASE_URL },
      history: { restoreEnabled: result.data.HISTORY_RESTORE_ENABLED },
    },
  };
};

export { parse };
