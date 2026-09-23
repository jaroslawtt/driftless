import { parse } from "./config.package";

const result = parse(Bun.env);

if (!result.success) {
  // Thrown at import time: the server must not start on a broken environment.
  throw new Error(
    `${result.message}\nSee backend/.env.example for the expected variables.`,
  );
}

const config = result.config;

export { config };
export { type AppConfig } from "./libs/types/types";
