import { type PgTransactionConfig } from "drizzle-orm/pg-core";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres, { type Sql } from "postgres";
import { type DatabaseExecutor } from "./libs/types/types";

type Constructor = {
  url: string;
};

class Database {
  public readonly client: PostgresJsDatabase;

  private readonly sql: Sql;

  public constructor({ url }: Constructor) {
    // Postgres NOTICEs (e.g. 42P07 "schema already exists" from every
    // migrate run) are informational; postgres.js would print each one.
    this.sql = postgres(url, { onnotice: () => {} });
    this.client = drizzle({ client: this.sql });
  }

  public async close(): Promise<void> {
    await this.sql.end();
  }

  public async migrate(migrationsFolder: string): Promise<void> {
    await migrate(this.client, { migrationsFolder });
  }

  // Runs the callback in one transaction: it commits when the callback
  // resolves and rolls back when it throws, rethrowing the same error. Only
  // queries issued on the executor it hands over are part of it. `config`
  // sets the isolation level and access mode; PostgreSQL's default is READ
  // COMMITTED, read-write.
  public async transaction<T>(
    callback: (executor: DatabaseExecutor) => Promise<T>,
    config?: PgTransactionConfig,
  ): Promise<T> {
    return await this.client.transaction(callback, config);
  }
}

export { Database };
