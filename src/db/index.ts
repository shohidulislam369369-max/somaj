import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
  var _postgresPoolPatched: boolean | undefined;
}

export function isTransientPgError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const record = err as { code?: unknown; message?: unknown; cause?: unknown };
  const code = typeof record.code === 'string' ? record.code : '';
  const msg = typeof record.message === 'string' ? record.message : '';

  if (
    code === 'ECONNRESET' ||
    code === 'EPIPE' ||
    code === 'ETIMEDOUT' ||
    code === 'ECONNREFUSED' ||
    code === '57P01' ||
    code === '57P02' ||
    code === '57P03' ||
    code === '08000' ||
    code === '08003' ||
    code === '08006'
  ) {
    return true;
  }

  if (
    /Connection terminated unexpectedly|Connection terminated due to connection timeout|Client has encountered a connection error|terminating connection due to administrator command|the database system is starting up/i.test(
      msg,
    )
  ) {
    return true;
  }

  return record.cause ? isTransientPgError(record.cause) : false;
}

export async function withDbRetry<T>(fn: () => Promise<T>, retries = 2): Promise<T> {
  let attempt = 0;
  while (true) {
    try {
      return await fn();
    } catch (err) {
      if (attempt >= retries || !isTransientPgError(err)) {
        throw err;
      }
      attempt += 1;
      await new Promise((resolve) => setTimeout(resolve, attempt * 250));
    }
  }
}

export const createPool = () => {
  if (!global._postgresPool) {
    const databaseUrl = process.env.DATABASE_URL;

    global._postgresPool = new Pool({
      ...(databaseUrl
        ? { connectionString: databaseUrl }
        : {
            host: process.env.SQL_HOST,
            port: Number(process.env.SQL_PORT) || 5432,
            user: process.env.SQL_USER,
            password: process.env.SQL_PASSWORD,
            database: process.env.SQL_DB_NAME,
          }),
      max: 10,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 25000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err) => {
      if (isTransientPgError(err)) {
        console.warn('Idle SQL pool client closed by server:', err.message);
      } else {
        console.error('Unexpected error on idle SQL pool client:', err);
      }
    });
  }

  if (!global._postgresPoolPatched) {
    const rawPool = global._postgresPool;
    const originalQuery = rawPool.query.bind(rawPool) as (...args: unknown[]) => unknown;

    (rawPool as unknown as { query: (...args: unknown[]) => unknown }).query = (
      ...args: unknown[]
    ) => {
      const lastArg = args[args.length - 1];
      if (typeof lastArg === 'function') {
        return originalQuery(...args);
      }
      return withDbRetry(() => Promise.resolve(originalQuery(...args)), 2);
    };

    global._postgresPoolPatched = true;
  }

  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

