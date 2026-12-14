import { Global, Inject, Module, type OnApplicationShutdown } from "@nestjs/common";
import { createDb, type Database } from "@xyratek/db";
import { env } from "../env.js";

export const DB = Symbol("DB");
const POOL = Symbol("POOL");

type Pool = ReturnType<typeof createDb>;

/** One connection pool for the whole API. Workspace data must still go through withWorkspace(). */
@Global()
@Module({
  providers: [
    { provide: POOL, useFactory: (): Pool => createDb(env.DATABASE_URL) },
    { provide: DB, useFactory: (pool: Pool): Database => pool.db, inject: [POOL] },
  ],
  exports: [DB],
})
export class DatabaseModule implements OnApplicationShutdown {
  constructor(@Inject(POOL) private readonly pool: Pool) {}

  async onApplicationShutdown() {
    await this.pool.close();
  }
}
