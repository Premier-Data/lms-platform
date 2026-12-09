// A small in-memory stand-in for the Supabase query builder, for route and loader tests.
// It supports the calls the accuracy code makes: select, insert, update, delete, upsert (match on item_id),
// eq, neq, in, is, not(col, "is", null), gt, gte, lt, or (is.null / neq only), order, limit, range, maybeSingle, single
// and head counts. Row level security is emulated with a per-table filter on the session client.
/* eslint-disable @typescript-eslint/no-explicit-any */

export type Row = Record<string, any>;

export type QueryLog = {
  table: string;
  op: "select" | "insert" | "update" | "delete" | "upsert";
  filters: { kind: string; col: string; val: unknown }[];
  values?: unknown;
};

export type FakeDb = {
  tables: Record<string, Row[]>;
  log: QueryLog[];
  nextId: Record<string, number>;
  /** Hook to make a table operation fail: return an error message. */
  fail?: (table: string, op: QueryLog["op"], values?: unknown, cols?: string) => string | null;
  /** Called for every matched row before an update is applied. May change `values` (database triggers). */
  beforeUpdate?: (table: string, row: Row, values: Row) => void;
};

export function makeDb(tables: Record<string, Row[]> = {}): FakeDb {
  return { tables, log: [], nextId: {} };
}

type Filter = (r: Row) => boolean;

const cmp = (a: any, b: any) => (a < b ? -1 : a > b ? 1 : 0);

function parseOr(expr: string): Filter {
  const parts = expr.split(",").map((p) => p.trim());
  const tests: Filter[] = parts.map((p) => {
    const m = /^([\w.]+?)\.(is|neq|eq)\.(.+)$/.exec(p);
    if (!m) throw new Error(`fake supabase: unsupported or() part ${p}`);
    const [, col, op, val] = m;
    if (op === "is") return (r) => (val === "null" ? r[col] == null : String(r[col]) === val);
    if (op === "neq") return (r) => String(r[col]) !== val;
    return (r) => String(r[col]) === val;
  });
  return (r) => tests.some((t) => t(r));
}

export function from(db: FakeDb, table: string, rls?: (row: Row) => boolean) {
  const filters: Filter[] = [];
  const logFilters: QueryLog["filters"] = [];
  let op: QueryLog["op"] = "select";
  let values: any = null;
  let selectCols = "";
  const orderBy: { col: string; asc: boolean }[] = [];
  let limitN: number | null = null;
  let rangeFrom: number | null = null;
  let rangeTo: number | null = null;
  let head = false;
  let wantCount = false;
  let returning = false;

  const add = (kind: string, col: string, val: unknown, f: Filter) => {
    filters.push(f);
    logFilters.push({ kind, col, val });
    return q;
  };

  const rowsNow = () => {
    let rows = (db.tables[table] ??= []).filter((r) => filters.every((f) => f(r)));
    if (rls && op === "select") rows = rows.filter(rls);
    return rows;
  };

  const run = async (): Promise<{ data: any; error: any; count?: number | null }> => {
    const entry: QueryLog = { table, op, filters: logFilters, values };
    db.log.push(entry);
    const failMsg = db.fail?.(table, op, values, selectCols) ?? null;
    if (failMsg) return { data: null, error: { message: failMsg }, count: null };
    if (op === "insert") {
      const list = Array.isArray(values) ? values : [values];
      const out: Row[] = [];
      for (const v of list) {
        const row = { ...v };
        if (row.id === undefined && table !== "accuracy_result_files") {
          const key = table;
          db.nextId[key] = (db.nextId[key] ?? 0) + 1;
          row.id = ["accuracy_disputes", "accuracy_dispute_comments"].includes(table)
            ? db.nextId[key]
            : `${table}-${db.nextId[key]}`;
        }
        if (row.created_at === undefined) row.created_at = new Date().toISOString();
        (db.tables[table] ??= []).push(row);
        out.push(row);
      }
      return { data: returning ? out : null, error: null };
    }
    if (op === "upsert") {
      const list = Array.isArray(values) ? values : [values];
      const out: Row[] = [];
      for (const v of list) {
        const rows = (db.tables[table] ??= []);
        const found = rows.find((r) => r.item_id === v.item_id);
        if (found) {
          db.beforeUpdate?.(table, found, v);
          Object.assign(found, v);
          out.push(found);
        } else {
          const row = { ...v };
          if (row.created_at === undefined) row.created_at = new Date().toISOString();
          rows.push(row);
          out.push(row);
        }
      }
      return { data: returning ? out : null, error: null };
    }
    if (op === "update") {
      const rows = rowsNow();
      for (const r of rows) {
        db.beforeUpdate?.(table, r, values);
        Object.assign(r, values);
      }
      return { data: returning ? rows : null, error: null };
    }
    if (op === "delete") {
      const rows = rowsNow();
      db.tables[table] = (db.tables[table] ?? []).filter((r) => !rows.includes(r));
      return { data: returning ? rows : null, error: null };
    }
    let rows = rowsNow();
    for (const o of [...orderBy].reverse()) rows = [...rows].sort((a, b) => (o.asc ? 1 : -1) * cmp(a[o.col], b[o.col]));
    const total = rows.length;
    if (rangeFrom != null && rangeTo != null) rows = rows.slice(rangeFrom, rangeTo + 1);
    if (limitN != null) rows = rows.slice(0, limitN);
    return { data: head ? null : rows.map((r) => ({ ...r })), error: null, count: wantCount ? total : null };
  };

  const q: any = {
    select(cols?: string, opts?: { count?: string; head?: boolean }) {
      if (op === "select") {
        selectCols = cols ?? "";
        head = !!opts?.head;
        wantCount = !!opts?.count;
      } else returning = true;
      return q;
    },
    insert(v: unknown) {
      op = "insert";
      values = v;
      return q;
    },
    upsert(v: unknown) {
      op = "upsert";
      values = v;
      return q;
    },
    update(v: unknown) {
      op = "update";
      values = v;
      return q;
    },
    delete() {
      op = "delete";
      return q;
    },
    eq: (c: string, v: unknown) => add("eq", c, v, (r) => r[c] === v || String(r[c]) === String(v)),
    neq: (c: string, v: unknown) => add("neq", c, v, (r) => r[c] !== v),
    in: (c: string, v: unknown[]) => add("in", c, v, (r) => v.includes(r[c])),
    is: (c: string, v: unknown) => add("is", c, v, (r) => (v === null ? r[c] == null : r[c] === v)),
    not: (c: string, o: string, v: unknown) => {
      if (o !== "is" || v !== null) throw new Error("fake supabase: only not(col, is, null) is supported");
      return add("not", c, v, (r) => r[c] != null);
    },
    gt: (c: string, v: any) => add("gt", c, v, (r) => r[c] != null && r[c] > v),
    gte: (c: string, v: any) => add("gte", c, v, (r) => r[c] != null && r[c] >= v),
    lt: (c: string, v: any) => add("lt", c, v, (r) => r[c] != null && r[c] < v),
    or: (expr: string) => add("or", "", expr, parseOr(expr)),
    order(col: string, o?: { ascending?: boolean }) {
      orderBy.push({ col, asc: o?.ascending !== false });
      return q;
    },
    limit(n: number) {
      limitN = n;
      return q;
    },
    range(a: number, b: number) {
      rangeFrom = a;
      rangeTo = b;
      return q;
    },
    async maybeSingle() {
      const r = await run();
      if (r.error) return r;
      const rows = (r.data as Row[]) ?? [];
      return { data: rows[0] ?? null, error: null };
    },
    async single() {
      const r = await run();
      if (r.error) return r;
      const rows = (r.data as Row[]) ?? [];
      return rows.length ? { data: rows[0], error: null } : { data: null, error: { message: "no rows" } };
    },
    then(res: (v: any) => unknown, rej?: (e: unknown) => unknown) {
      return run().then(res, rej);
    },
  };
  return q;
}

export type Auth = {
  users: Record<string, { email?: string | null }>;
};

/** Admin (service role) client: no row filter. */
export function adminClient(db: FakeDb, auth: Auth = { users: {} }): any {
  return {
    from: (t: string) => from(db, t),
    auth: {
      admin: {
        getUserById: async (id: string) => ({ data: { user: auth.users[id] ? { id, ...auth.users[id] } : null }, error: null }),
        listUsers: async () => ({
          data: { users: Object.entries(auth.users).map(([id, u]) => ({ id, ...u })) },
          error: null,
        }),
      },
    },
  };
}

/** Session client for one user, with row level security emulated per table. */
export function sessionClient(db: FakeDb, user: { id: string; email?: string } | null, policies: Record<string, (row: Row, u: { id: string }) => boolean> = {}): any {
  return {
    auth: { getUser: async () => ({ data: { user } }) },
    from: (t: string) => {
      const p: ((row: Row, u: { id: string }) => boolean) | undefined = policies[t];
      if (!p) return from(db, t);
      return from(db, t, user ? (r) => p(r, user) : () => false);
    },
  };
}

export const isAdminRow = (db: FakeDb, userId: string) =>
  (db.tables.user_roles ?? []).some((r) => r.user_id === userId && (r.role === "admin" || r.role === "super_admin"));

/** The RLS of migrations 007 and 011, as row filters. */
export function rlsPolicies(db: FakeDb): Record<string, (row: Row, u: { id: string }) => boolean> {
  const admin = (u: { id: string }) => isAdminRow(db, u.id);
  const resultOwner = (resultId: string, u: { id: string }) =>
    (db.tables.accuracy_results ?? []).some((r) => r.id === resultId && r.user_id === u.id);
  const disputeVisible = (d: Row, u: { id: string }) =>
    d.raised_by_user_id === u.id || resultOwner(d.result_id, u) || admin(u);
  return {
    accuracy_results: (r, u) => r.user_id === u.id || admin(u),
    accuracy_disputes: disputeVisible,
    accuracy_dispute_comments: (c, u) => {
      const d = (db.tables.accuracy_disputes ?? []).find((x) => x.id === c.dispute_id);
      return !!d && disputeVisible(d, u);
    },
  };
}
