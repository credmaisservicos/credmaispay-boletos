import "server-only";
import { PREVIEW_TABLES } from "@/lib/preview/fixtures";

/**
 * Read-only database functions emulated over the fictitious preview data. `scope` is the store of
 * the preview user (null for the operator), mirroring the access checks of the real functions.
 */
type Row = Record<string, unknown>;
const table = (name: string) => PREVIEW_TABLES[name] ?? [];
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const addDays = (day: string, offset: number) => new Date(Date.parse(`${day}T12:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
const cents = (rows: Row[]) => rows.reduce((sum, row) => sum + Number(row.amount_cents ?? 0), 0);

export function previewRpc(name: string, args: Record<string, unknown>, scope: string | null): { data: unknown } | null {
  const storeFilter = scope ?? (typeof args.p_store_id === "string" ? args.p_store_id : null);
  const inScope = (row: Row) => !storeFilter || row.store_id === storeFilter;

  if (name === "store_member_emails") {
    if (scope && scope !== args.p_store_id) return null;
    const rows = table("user_memberships").filter((row) => row.store_id === args.p_store_id);
    return { data: rows.map((row, index) => ({ user_id: row.user_id, email: index === 0 ? "responsavel@exemplo.com.br" : `equipe${index}@exemplo.com.br` })) };
  }

  if (name === "billing_summary") {
    const day = today();
    const rows = table("installments").filter(inScope);
    const open = rows.filter((row) => row.status !== "paid" && row.status !== "cancelled");
    const buckets: Record<string, Row[]> = {
      open,
      overdue: open.filter((row) => String(row.due_on) < day),
      week: open.filter((row) => String(row.due_on) >= day && String(row.due_on) <= addDays(day, 7)),
      no_boleto: rows.filter((row) => row.status === "scheduled" && !row.boleto_url),
      paid: rows.filter((row) => row.status === "paid"),
      all: rows,
    };
    return { data: Object.entries(buckets).map(([bucket, items]) => ({ bucket, installment_count: items.length, amount_cents: cents(items) })) };
  }

  if (name === "payout_summary") {
    const rows = table("store_payouts").filter(inScope);
    return { data: ["pending", "processing", "completed", "failed"].map((status) => {
      const items = rows.filter((row) => row.status === status);
      return { status, payout_count: items.length, amount_cents: cents(items) };
    }) };
  }

  if (name === "operator_dashboard" && !scope) {
    const day = today();
    const since = typeof args.p_since === "string" ? args.p_since : addDays(day, -30);
    const after = (value: unknown) => typeof value === "string" && value.slice(0, 10) >= since;
    const payouts = table("store_payouts");
    return { data: table("stores").map((store) => {
      const mine = (name: string) => table(name).filter((row) => row.store_id === store.id);
      const apps = mine("applications").filter((row) => row.status !== "draft" && after(row.submitted_at ?? row.created_at));
      const decisions = table("application_decisions");
      const reviews = apps.flatMap((app) => {
        const first = decisions.filter((d) => d.application_id === app.id).map((d) => String(d.created_at)).sort()[0];
        return first && app.submitted_at ? [(Date.parse(first) - Date.parse(String(app.submitted_at))) / 60_000] : [];
      });
      const sales = mine("sales").filter((row) => after(row.created_at ?? row.entry_paid_at ?? day));
      const installments = mine("installments");
      const paid = installments.filter((row) => row.status === "paid" && after(row.paid_at ?? row.due_on));
      const open = installments.filter((row) => row.status !== "paid" && row.status !== "cancelled");
      const myPayouts = payouts.filter((row) => row.store_id === store.id);
      const shareOf = (installmentId: unknown) => Number(myPayouts.find((p) => p.installment_id === installmentId)?.amount_cents ?? 0);
      const entries = mine("sales").filter((row) => row.entry_status === "paid" && after(row.entry_paid_at));
      return {
        store_id: store.id, store_name: store.name, store_active: store.active,
        applications: apps.length,
        approved: apps.filter((row) => row.status === "approved" || row.status === "sale_completed").length,
        rejected: apps.filter((row) => row.status === "rejected").length,
        cancelled: apps.filter((row) => row.status === "cancelled").length,
        avg_review_minutes: reviews.length ? Math.round(reviews.reduce((a, b) => a + b, 0) / reviews.length * 10) / 10 : null,
        sales: sales.length,
        sold_cents: sales.reduce((sum, row) => sum + Number(row.sale_amount_cents), 0),
        received_cents: cents(paid) + entries.reduce((sum, row) => sum + Number(row.entry_cents), 0),
        credmais_share_cents: paid.reduce((sum, row) => sum + Number(row.amount_cents) - shareOf(row.id), 0),
        open_cents: cents(open),
        overdue_cents: cents(open.filter((row) => String(row.due_on) < day)),
        payout_pending_cents: cents(myPayouts.filter((row) => ["pending", "processing", "failed"].includes(String(row.status)))),
        payout_completed_cents: cents(myPayouts.filter((row) => row.status === "completed" && after(row.completed_at))),
      };
    }) };
  }

  return null;
}
