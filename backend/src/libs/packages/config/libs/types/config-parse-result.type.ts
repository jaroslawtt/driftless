import { type AppConfig } from "./app-config.type";

type ConfigParseResult =
  | { success: true; config: AppConfig }
  | { success: false; message: string };

export { type ConfigParseResult };
