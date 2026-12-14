import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type Table = "leads" | "messages" | "events" | "callbacks" | "applications" | "evaluations" | "reports" | "settings";
type Row = { id: string };
type Query = { eq?: Record<string, unknown>; order?: { col: string; asc?: boolean }; limit?: number; since?: { col: string; iso: string } };

export interface Store {
  kind: "supabase" | "memory";
  insert<T extends Row>(table: Table, row: T): Promise<T>;
  update<T extends Row>(table: Table, id: string, patch: Partial<T>): Promise<T | null>;
  get<T extends Row>(table: Table, id: string): Promise<T | null>;
  list<T extends Row>(table: Table, q?: Query): Promise<T[]>;
  upsert<T extends Row>(table: Table, row: T): Promise<T>;
}

class MemoryStore implements Store {
  kind = "memory" as const;
  private db = new Map<Table, Map<string, Row>>();
  private t(table: Table) {
    if (!this.db.has(table)) this.db.set(table, new Map());
    return this.db.get(table)!;
  }
  async insert<T extends Row>(table: Table, row: T) { this.t(table).set(row.id, structuredClone(row)); return row; }
  async upsert<T extends Row>(table: Table, row: T) { return this.insert(table, row); }
  async update<T extends Row>(table: Table, id: string, patch: Partial<T>) {
    const cur = this.t(table).get(id) as Record<string, unknown> | undefined;
    if (!cur) return null;
    const next = { ...cur, ...structuredClone(patch) } as T;
    this.t(table).set(id, next);
    return structuredClone(next);
  }
  async get<T extends Row>(table: Table, id: string) {
    const r = this.t(table).get(id);
    return r ? (structuredClone(r) as T) : null;
  }
  async list<T extends Row>(table: Table, q: Query = {}) {
    let rows = [...this.t(table).values()];
    if (q.eq) rows = rows.filter((r) => Object.entries(q.eq!).every(([k, v]) => (r as Record<string, unknown>)[k] === v));
    if (q.since) rows = rows.filter((r) => String((r as Record<string, unknown>)[q.since!.col] ?? "") >= q.since!.iso);
    const o = q.order ?? { col: "created_at", asc: true };
    rows.sort((a, b) => {
      const x = String((a as Record<string, unknown>)[o.col] ?? ""), y = String((b as Record<string, unknown>)[o.col] ?? "");
      return (x < y ? -1 : x > y ? 1 : 0) * (o.asc === false ? -1 : 1);
    });
    if (q.limit) rows = rows.slice(0, q.limit);
    return structuredClone(rows) as T[];
  }
}

class SupabaseStore implements Store {
  kind = "supabase" as const;
  constructor(private sb: SupabaseClient) {}
  private fail(e: { message: string } | null) { if (e) throw new Error(`supabase: ${e.message}`); }
  async insert<T extends Row>(table: Table, row: T) {
    const { data, error } = await this.sb.from(table).insert(row).select().single();
    this.fail(error); return data as unknown as T;
  }
  async upsert<T extends Row>(table: Table, row: T) {
    const { data, error } = await this.sb.from(table).upsert(row).select().single();
    this.fail(error); return data as unknown as T;
  }
  async update<T extends Row>(table: Table, id: string, patch: Partial<T>) {
    const { data, error } = await this.sb.from(table).update(patch as never).eq("id", id).select().maybeSingle();
    this.fail(error); return (data ?? null) as unknown as T | null;
  }
  async get<T extends Row>(table: Table, id: string) {
    const { data, error } = await this.sb.from(table).select().eq("id", id).maybeSingle();
    this.fail(error); return (data ?? null) as unknown as T | null;
  }
  async list<T extends Row>(table: Table, q: Query = {}) {
    let req = this.sb.from(table).select();
    for (const [k, v] of Object.entries(q.eq ?? {})) req = req.eq(k, v as string);
    if (q.since) req = req.gte(q.since.col, q.since.iso);
    const o = q.order ?? { col: "created_at", asc: true };
    req = req.order(o.col, { ascending: o.asc !== false });
    if (q.limit) req = req.limit(q.limit);
    const { data, error } = await req;
    this.fail(error); return (data ?? []) as T[];
  }
}

const g = globalThis as unknown as { __loansaathiStore?: Store };

export function store(): Store {
  if (g.__loansaathiStore) return g.__loansaathiStore;
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  g.__loansaathiStore = url && key
    ? new SupabaseStore(createClient(url, key, { auth: { persistSession: false } }))
    : new MemoryStore();
  return g.__loansaathiStore;
}

export const uid = () => crypto.randomUUID();
export const now = () => new Date().toISOString();
