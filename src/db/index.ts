import { attachDatabasePool } from "@vercel/functions";
import { Pool } from "pg";
import { drizzle, type NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

export type Db = NodePgDatabase<typeof schema>;

export function createDb(url: string): { db: Db; pool: Pool } {
  // Serverless: each instance holds few connections, and Neon's pooled URL does the multiplexing.
  const pool = new Pool({ connectionString: url, max: process.env.VERCEL ? 1 : 5 });
  // On Vercel Fluid compute, lets the platform close idle connections before an instance is suspended.
  if (process.env.VERCEL) attachDatabasePool(pool);
  return { db: drizzle(pool, { schema }), pool };
}

// Survive Next dev hot reloads without leaking pools.
const g = globalThis as unknown as { __santaDb?: Db };

export function getDb(): Db {
  if (!g.__santaDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    g.__santaDb = createDb(url).db;
  }
  return g.__santaDb;
}
