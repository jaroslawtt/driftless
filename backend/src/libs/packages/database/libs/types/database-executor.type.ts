import { type PgDatabase } from "drizzle-orm/pg-core";
import { type PostgresJsQueryResultHKT } from "drizzle-orm/postgres-js";

// Anything a repository can run a query on: the pooled client or an open
// transaction. A repository method that must join a caller's transaction
// takes one of these; without it the query runs on the pooled client.
type DatabaseExecutor = PgDatabase<PostgresJsQueryResultHKT>;

export { type DatabaseExecutor };
