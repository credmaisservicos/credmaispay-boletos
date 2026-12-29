import "server-only";
import { cookies } from "next/headers";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { getPublicSupabaseConfig } from "@/lib/supabase/env";
import { previewRpc } from "@/lib/preview/rpc";
import { PREVIEW_FIELD_ID, PREVIEW_OPERATOR_ID, PREVIEW_STORE_ID, PREVIEW_TABLES, PREVIEW_USER_ID } from "@/lib/preview/fixtures";
import { DEMO_PASS_COOKIE, demoTokenSecondsLeft } from "@/lib/preview/demo-link";
import { isPreviewAvailable, shouldUsePreview, PREVIEW_ROLE_COOKIE, PREVIEW_ROLES } from "@/lib/preview/policy.mjs";

export { PREVIEW_ROLE_COOKIE, PREVIEW_ROLES };
export type PreviewRole = "store_admin" | "store_staff" | "operator" | "field_agent";

/**
 * Read-only preview: development without Supabase or production with its server flag and demo role.
 * Reads come from fictitious in-memory data; every write fails, so no action pretends to succeed.
 */
export function isPreviewEntryAvailable() {
  return isPreviewAvailable({
    nodeEnv: process.env.NODE_ENV,
    supabaseConfigured: Boolean(getPublicSupabaseConfig()),
    demoEnabled: process.env.ENABLE_PRODUCTION_DEMO_PREVIEW === "true",
  });
}

export async function isPreviewMode() {
  const jar = await cookies();
  const role = jar.get(PREVIEW_ROLE_COOKIE)?.value ?? null;
  // Same rule as the proxy: a signed demo link opens the store preview only.
  const demoPass = role !== "operator" && demoTokenSecondsLeft(jar.get(DEMO_PASS_COOKIE)?.value) > 0;
  return shouldUsePreview({
    nodeEnv: process.env.NODE_ENV,
    supabaseConfigured: Boolean(getPublicSupabaseConfig()),
    demoEnabled: process.env.ENABLE_PRODUCTION_DEMO_PREVIEW === "true" || demoPass,
    role,
  });
}

type Row = Record<string, unknown>;
type Filter = (row: Row) => boolean;
const PREVIEW_ERROR = { message: "Pré-visualização local: gravação desativada.", code: "PREVIEW" };
/** SQL LIKE with % or * (PostgREST) as the wildcard. */
const likeTest = (column: string, pattern: string, ignoreCase: boolean): Filter => {
  const regex = new RegExp(`^${pattern.split(/[*%]/).map((piece) => piece.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`, ignoreCase ? "i" : "");
  return (row) => regex.test(String(row[column] ?? ""));
};

class PreviewQuery implements PromiseLike<unknown> {
  private filters: Filter[] = [];
  private sorts: { column: string; ascending: boolean }[] = [];
  private max?: number;
  private offset = 0;
  private head = false;
  private count = false;
  private singleMode: "maybe" | "one" | null = null;
  private write = false;

  /** `scope` mimics store RLS: a store user only sees rows of its own store. */
  constructor(private table: string, private scope: string | null) {}

  select(_columns?: string, options?: { count?: string; head?: boolean }) {
    this.count = Boolean(options?.count);
    this.head = Boolean(options?.head);
    return this;
  }
  // PostgREST compares as text, so eq("flag", "true") matches a boolean column.
  eq(column: string, value: unknown) { this.filters.push((row) => row[column] === value || (row[column] != null && String(row[column]) === String(value))); return this; }
  match(query: Record<string, unknown>) { for (const [column, value] of Object.entries(query)) this.eq(column, value); return this; }
  neq(column: string, value: unknown) { this.filters.push((row) => row[column] !== value); return this; }
  in(column: string, values: unknown[]) { this.filters.push((row) => values.includes(row[column])); return this; }
  lte(column: string, value: string) { this.filters.push((row) => String(row[column]) <= value); return this; }
  gte(column: string, value: string) { this.filters.push((row) => String(row[column]) >= value); return this; }
  lt(column: string, value: string) { this.filters.push((row) => String(row[column]) < value); return this; }
  gt(column: string, value: string) { this.filters.push((row) => String(row[column]) > value); return this; }
  is(column: string, value: unknown) { this.filters.push((row) => (row[column] ?? null) === value); return this; }
  not(column: string, operator: string, value: string) {
    if (operator === "in") {
      const values = value.replace(/[()]/g, "").split(",").map((item) => item.trim());
      this.filters.push((row) => !values.includes(String(row[column])));
    } else if (operator === "is") {
      this.filters.push((row) => (row[column] ?? null) !== (value === "null" ? null : value));
    } else if (operator === "like") {
      const matches = likeTest(column, value, false);
      this.filters.push((row) => row[column] != null && !matches(row));
    }
    return this;
  }
  like(column: string, pattern: string) { this.filters.push(likeTest(column, pattern, false)); return this; }
  ilike(column: string, pattern: string) { this.filters.push(likeTest(column, pattern, true)); return this; }
  regexIMatch(column: string, pattern: string) {
    const expression = new RegExp(pattern, "i");
    this.filters.push((row) => expression.test(String(row[column] ?? "")));
    return this;
  }
  /** PostgREST "a.eq.x,b.ilike.*y*" filters (eq, like, ilike); values must not contain commas. */
  or(expression: string) {
    const tests = expression.split(",").map((part) => {
      const [column, operator, ...rest] = part.split(".");
      const value = rest.join(".");
      return operator === "eq" ? (row: Row) => String(row[column] ?? "") === value : likeTest(column, value, operator === "ilike");
    });
    this.filters.push((row) => tests.some((test) => test(row)));
    return this;
  }
  order(column: string, options?: { ascending?: boolean }) { this.sorts.push({ column, ascending: options?.ascending ?? true }); return this; }
  limit(value: number) { this.max = value; return this; }
  range(from: number, to: number) { this.offset = from; this.max = to - from + 1; return this; }
  maybeSingle() { this.singleMode = "maybe"; return this; }
  single() { this.singleMode = "one"; return this; }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  insert(_values?: unknown) { this.write = true; return this; }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  update(_values?: unknown) { this.write = true; return this; }
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  upsert(_values?: unknown) { this.write = true; return this; }
  delete() { this.write = true; return this; }

  private execute() {
    if (this.write) return { data: null, error: PREVIEW_ERROR, count: null };
    let rows = (PREVIEW_TABLES[this.table] ?? [])
      .filter((row) => !this.scope || (this.table === "stores" ? row.id === this.scope : !("store_id" in row) || row.store_id === this.scope))
      .filter((row) => this.filters.every((filter) => filter(row)));
    for (const sort of [...this.sorts].reverse()) {
      rows = [...rows].sort((a, b) => {
        const left = a[sort.column], right = b[sort.column];
        if (left === right) return 0;
        const result = (left ?? "") > (right ?? "") ? 1 : -1;
        return sort.ascending ? result : -result;
      });
    }
    const total = rows.length;
    if (this.offset || this.max !== undefined) rows = rows.slice(this.offset, this.max === undefined ? undefined : this.offset + this.max);
    if (this.singleMode) return { data: rows[0] ?? null, error: null, count: null };
    return { data: this.head ? null : rows, error: null, count: this.count ? total : null };
  }

  then<TResult1 = unknown, TResult2 = never>(onfulfilled?: ((value: unknown) => TResult1 | PromiseLike<TResult1>) | null, onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null) {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }
}

export async function getPreviewRole(): Promise<PreviewRole> {
  const value = (await cookies()).get(PREVIEW_ROLE_COOKIE)?.value;
  return PREVIEW_ROLES.includes(value as PreviewRole) ? value as PreviewRole : "store_admin";
}

function createPreviewClient(scope: string | null, user: User, networkAdmin = false) {
  return {
    from: (table: string) => new PreviewQuery(table, scope),
    rpc: (name: string, args?: Record<string, unknown>) => {
      // Read-only RPCs return fictitious data; every other RPC is a write and fails.
      const result = previewRpc(name, args ?? {}, scope, networkAdmin, user.id);
      const response = result ? { data: result.data, error: null } : { data: null, error: PREVIEW_ERROR };
      // Like the real builder: awaitable, or narrowed to one row with maybeSingle()/single().
      const one = async () => ({ ...response, data: Array.isArray(response.data) ? response.data[0] ?? null : response.data });
      return Object.assign(Promise.resolve(response), {
        maybeSingle: one, single: one,
        limit: (count: number) => Promise.resolve({ ...response, data: Array.isArray(response.data) ? response.data.slice(0, count) : response.data }),
      });
    },
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      signOut: async () => ({ error: null }),
    },
    storage: {
      from: () => ({
        // Fictitious materials have no file: images show the brand logo, other files open nothing.
        getPublicUrl: (path: string) => ({ data: { publicUrl: /\.(png|jpg|webp)$/.test(path) ? "/brand/credcompras-512.png" : "" } }),
        createSignedUrl: async () => ({ data: null, error: PREVIEW_ERROR }),
        createSignedUploadUrl: async () => ({ data: null, error: PREVIEW_ERROR }),
        upload: async () => ({ data: null, error: PREVIEW_ERROR }),
        remove: async () => ({ data: null, error: PREVIEW_ERROR }),
      }),
    },
  } as unknown as SupabaseClient;
}

const previewUser = (id: string, email: string) => ({ id, email, app_metadata: {}, user_metadata: {}, aud: "authenticated", created_at: "2026-11-16T12:10:00.000Z" }) as User;

/**
 * The area being opened decides the preview role, so the operator and store panels stay
 * separate: `/operador` pages ask for "operator", `/loja` pages for store roles, `/rua` for "field_agent".
 */
export async function getPreviewAccessContext(allowed?: readonly PreviewRole[]) {
  const stored = await getPreviewRole();
  const role = !allowed?.length || allowed.includes(stored) ? stored : allowed[0];
  if (role === "operator") {
    const user = previewUser(PREVIEW_OPERATOR_ID, "operador@credmaispay.exemplo");
    return { client: createPreviewClient(null, user), user, membership: { role, store_id: null, active: true, operator_role: "admin" as const } };
  }
  if (role === "field_agent") {
    const user = previewUser(PREVIEW_FIELD_ID, "rua@credmaispay.exemplo");
    return { client: createPreviewClient(null, user), user, membership: { role, store_id: null, active: true, operator_role: null } };
  }
  const user = previewUser(PREVIEW_USER_ID, "previa@lojaexemplo.com.br");
  return { client: createPreviewClient(PREVIEW_STORE_ID, user, role === "store_admin"), user, membership: { role, store_id: PREVIEW_STORE_ID, active: true, operator_role: null } };
}
