import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import postgres, { type Sql } from "postgres";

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
}

export { Database };
