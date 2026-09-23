import { z } from "zod";

const DEFAULT_PORT = 3001;
const MAX_PORT = 65_535;

const environmentValidationSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(MAX_PORT).default(DEFAULT_PORT),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
});

export { environmentValidationSchema };
