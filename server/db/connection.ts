import { Buffer } from 'node:buffer';
import { createRequire } from 'node:module';
import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

export const CLINXEL_PROJECT_REF = 'evtbgljzklntydjgwqtc';
export const CLINXEL_SCHEMA = 'clinxel_pmp';
export const DB_PATH = path.resolve(process.cwd(), 'data', 'pmp_crms.db');
type Row = Record<string, unknown>;
type Executor = { query(sql: string, values: unknown[]): Promise<Row[]>; exec(sql: string): Promise<void> };
type Backend = Executor & { kind: 'sqlite' | 'postgres'; transaction<T>(fn: (executor: Executor) => Promise<T>): Promise<T>; close(): Promise<void> };
const context = new AsyncLocalStorage<Executor>();
const actorContext = new AsyncLocalStorage<string>();
export function withActor<T>(id: string, fn: () => T): T { return actorContext.run(id, fn); }
export function currentActorId(): string { return actorContext.getStore() || ''; }
let backend: Backend | undefined;
let pool: pg.Pool | undefined;

// Dashboard counts are returned as numbers for small, safe int8 values.
pg.types.setTypeParser(20, (value) => {
  const num = Number(value);
  return Number.isSafeInteger(num) ? num : value;
});

// Only replace positional placeholders outside quoted SQL literals.
export function postgresSql(sql: string): string {
  let result = '', quote = '', index = 0;
  for (let i = 0; i < sql.length; i++) {
    const c = sql[i];
    if (quote) {
      result += c;
      if (c === quote) {
        if (sql[i + 1] === quote) result += sql[++i];
        else quote = '';
      }
    } else if (c === "'" || c === '"') {
      quote = c; result += c;
    } else if (c === '?') result += '$' + (++index);
    else result += c;
  }
  return result.replace(/CAST\(julianday\('now'\) - julianday\(q\.raised_at\) AS INTEGER\)/gi,
    "TRUNC(EXTRACT(EPOCH FROM (CURRENT_TIMESTAMP - q.raised_at::timestamptz)) / 86400)::integer");
}

export function validateClinxelDatabaseUrl(uri: string, edgeRuntime = false): URL {
  if (!uri || /YOUR-DATABASE-PASSWORD|YOUR-PASSWORD|\[.*?\]/i.test(uri))
    throw new Error('CLINXEL_DATABASE_URL must contain the actual password, not a placeholder.');
  let url: URL;
  try { url = new URL(uri); } catch { throw new Error('Invalid CLINXEL_DATABASE_URL.'); }
  const isPooler = url.hostname === 'aws-1-eu-west-2.pooler.supabase.com' && url.username === (edgeRuntime ? 'clinxel_edge_runtime.' : 'postgres.') + CLINXEL_PROJECT_REF;
  const isDirect = !edgeRuntime && url.hostname === 'db.' + CLINXEL_PROJECT_REF + '.supabase.co' && url.username === 'postgres';
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !(isPooler || isDirect) || url.pathname !== '/postgres' ||
      !url.password || url.port !== (edgeRuntime ? '6543' : '5432'))
    throw new Error('Database target is not the approved CLINXEL project/session-pooler. Refusing connection.');
  // Don't let URI parameters override TLS policy or connect to another target.
  url.search = '';
  return url;
}
function postgresBackend(uri: string): Backend {
  const edgeRuntime = process.env.PMP_MODE === 'edge-staging';
  const url = validateClinxelDatabaseUrl(uri, edgeRuntime);
  const caFile = process.env.PMP_DB_CA_FILE;
  pool = new pg.Pool({
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true, ...(edgeRuntime ? { ca: Buffer.from(process.env.CLINXEL_EDGE_CA_B64 || '', 'base64').toString('utf8') } : caFile ? { ca: fs.readFileSync(caFile, 'utf8') } : {}) },
    max: edgeRuntime ? 1 : 5, connectionTimeoutMillis: 15000, statement_timeout: 30000,
  });
  pool.on('error', () => console.error('CLINXEL database pool connection interrupted.'));
  const executor = (client: pg.PoolClient): Executor => ({
    query: async (sql, values) => (await client.query(postgresSql(sql), values)).rows as Row[],
    exec: async (sql) => { await client.query(sql); },
  });
  async function use<T>(fn: (e: Executor) => Promise<T>, transaction: boolean): Promise<T> {
    const client = await pool!.connect();
    try {
      if (transaction) await client.query('BEGIN');
      if (edgeRuntime) {
        // One parameterized round trip; both settings are transaction-local.
        await client.query("SELECT set_config('search_path','clinxel_pmp,pg_catalog',true),set_config('clinxel.actor_id',$1,true)",[currentActorId()]);
      } else await client.query((transaction ? 'SET LOCAL' : 'SET') + ' search_path TO clinxel_pmp, pg_catalog');
      const result = await fn(executor(client));
      if (transaction) await client.query('COMMIT');
      return result;
    } catch (error) {
      if (transaction) await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally { client.release(); }
  }
  return {
    kind: 'postgres',
    query: (sql, values) => use(e => e.query(sql, values), edgeRuntime),
    exec: (sql) => use(e => e.exec(sql), edgeRuntime),
    transaction: (fn) => use(fn, true),
    close: async () => { await pool?.end(); },
  };
}
function sqliteBackend(): Backend {
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });
  const { DatabaseSync } = createRequire(import.meta.url)('node:sqlite') as typeof import('node:sqlite');
  const db = new DatabaseSync(DB_PATH);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  // Serialize access so asynchronous request handlers cannot overlap a transaction.
  let tail = Promise.resolve();
  async function serial<T>(fn: () => Promise<T>): Promise<T> {
    const before = tail;
    let release!: () => void;
    tail = new Promise<void>(resolve => { release = resolve; });
    await before;
    try { return await fn(); } finally { release(); }
  }
  const executor: Executor = {
    query: async (sql, values) => {
      const stmt = db.prepare(sql);
      if (/^\s*(SELECT|WITH|PRAGMA)\b/i.test(sql)) return stmt.all(...values as any[]) as Row[];
      stmt.run(...values as any[]); return [];
    },
    exec: async sql => { db.exec(sql); },
  };
  return {
    kind: 'sqlite',
    query: (sql, values) => serial(() => executor.query(sql, values)),
    exec: sql => serial(() => executor.exec(sql)),
    transaction: fn => serial(async () => {
      db.exec('BEGIN IMMEDIATE');
      try { const result = await fn(executor); db.exec('COMMIT'); return result; }
      catch(error) { db.exec('ROLLBACK'); throw error; }
    }),
    close: async () => { db.close(); },
  };
}

export function initializeDatabase(): void {
  if (backend) return;
  if (process.env.PMP_MODE === 'edge-staging') {
    if (!process.env.CLINXEL_EDGE_DATABASE_URL || !process.env.CLINXEL_EDGE_CA_B64)
      throw new Error('Restricted edge database configuration missing.');
    backend = postgresBackend(process.env.CLINXEL_EDGE_DATABASE_URL);
    return;
  }
  if (!process.env.CLINXEL_DATABASE_URL && !process.env.DATABASE_URL && process.env.PMP_MODE !== 'local-demo')
    throw new Error('Set CLINXEL_DATABASE_URL, or explicitly set PMP_MODE=local-demo.');
  const uri = process.env.CLINXEL_DATABASE_URL || process.env.DATABASE_URL;
  if (uri && process.env.PMP_MODE === 'local-demo')
    throw new Error('Local demo must not use a remote database.');
  backend = uri ? postgresBackend(uri) : sqliteBackend();
}
export function databaseKind(): 'sqlite' | 'postgres' {
  if (!backend) initializeDatabase();
  return backend!.kind;
}
export function getDb() {
  if (!backend) initializeDatabase();
  const exec = () => context.getStore() || backend!;
  return {
    exec: (sql: string) => exec().exec(sql),
    prepare: (sql: string) => ({
      get: async (...args: unknown[]) => (await exec().query(sql, args))[0],
      all: (...args: unknown[]) => exec().query(sql, args),
      run: async (...args: unknown[]) => { await exec().query(sql, args); },
    }),
  };
}
export async function withTransaction<T>(fn: () => Promise<T>): Promise<T> {
  if (!backend) initializeDatabase();
  if (context.getStore()) return fn();
  return backend!.transaction(e => context.run(e, fn));
}
export async function closeDatabase(): Promise<void> {
  if (backend) await backend.close();
  backend = undefined;
}
// Only used by isolated PostgreSQL integration tests, not the deployed server.
export function useTestDatabase(value: Backend): void {
  if (process.env.NODE_ENV !== 'test' || backend) throw new Error('Test adapter not allowed.');
  backend = value;
}

export interface AuditEntryInput {
  userId: string;
  userName: string;
  userRole: string;
  siteId?: string | null;
  action: string;
  entityType: string;
  entityId: string;
  participantId?: string | null;
  visitId?: string | null;
  formName?: string | null;
  fieldName?: string | null;
  previousValue?: string | null;
  newValue?: string | null;
  reason?: string | null;
  recordVersion?: number;
  sessionId?: string | null;
}

export async function logAudit(entry: AuditEntryInput): Promise<void> {
  const db = getDb();
  const stmt = db.prepare(`
    INSERT INTO audit_trail (
      id, timestamp, user_id, user_name, user_role, site_id, action,
      entity_type, entity_id, participant_id, visit_id, form_name, field_name,
      previous_value, new_value, reason, record_version, session_id
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  const id = `AUD-${Date.now()}-${Math.random().toString(36).slice(2, 8).toUpperCase()}`;
  (await stmt.run(
    id,
    new Date().toISOString(),
    entry.userId,
    entry.userName,
    entry.userRole,
    entry.siteId ?? null,
    entry.action,
    entry.entityType,
    entry.entityId,
    entry.participantId ?? null,
    entry.visitId ?? null,
    entry.formName ?? null,
    entry.fieldName ?? null,
    entry.previousValue ?? null,
    entry.newValue ?? null,
    entry.reason ?? null,
    entry.recordVersion ?? 1,
    entry.sessionId ?? null
  ));
}
