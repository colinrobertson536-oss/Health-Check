import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import { attachDatabasePool } from '@vercel/functions';
import * as schema from './schema/index';

let pool: Pool | null = null;

export function getDb() {
  if (!pool) {
    // DATABASE_URL is Neon's pooled (-pooler) connection string.
    pool = new Pool({
      connectionString: process.env.DATABASE_URL,
      max: 5,
      idleTimeoutMillis: 10000,
    });
    // On Vercel Fluid compute, let the platform close idle clients before a
    // function instance is suspended so connections aren't leaked.
    if (process.env.VERCEL) attachDatabasePool(pool);
  }
  return drizzle(pool, { schema });
}

export type Database = ReturnType<typeof getDb>;
