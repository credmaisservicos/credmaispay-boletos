import type { Metadata } from "next";
import Link from "next/link";
import { signOut } from "@/app/actions/auth";
import { UnitSelectButton } from "@/components/store/unit-select-button";
import { requireRole } from "@/lib/auth/access";
import { REQUEST_STATUS, unitPlace, unitStatus } from "@/lib/store/units.mjs";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

export const metadata: Metadata = { title: "Minhas unidades · CredMaisPay" };

type UnitRequest = { id: string; name: string | null; city: string | null; state: string | null; status: string; reason: string | null; submitted_at: string };
type Unit = { store_id: string; name: string; city: string | null; state: string | null; role: string; is_first: boolean; active: boolean; billing: string | null; billing_start: string | null; open_fees: number | null; overdue_fees: number | null };

const ERRORS: Record<string, string> = { acesso: "Você não tem acesso a essa unidade. Escolha uma da lista." };

export default async function UnitsPage({ searchParams }: { searchParams: Promise<{ erro?: string; solicitada?: string }> }) {
  const { client, membership, unit } = await requireRole(["store_admin", "store_staff"]);
  const query = await searchParams;
  const [{ data: units }, { data: requests }, { data: settings }] = await Promise.all([
    client.rpc("my_units"),
    client.rpc("my_unit_requests"),
    client.from("platform_settings").select("monthly_fee_cents, setup_fee_cents, trial_days").maybeSingle(),
  ]);
  const list = (units ?? []) as Unit[];
  const pending = (requests ?? []) as UnitRequest[];
  const canAdd = list.some((item) => item.role === "store_admin");
  const trial = settings?.trial_days ?? 0;
  return <>
    <header className="units-top"><strong>CredMaisPay</strong><form action={signOut}><button className="button-secondary" type="submit">Sair</button></form></header>
    <main className="units-main" id="conteudo">
      <div><h1>{unit.needsChoice ? "Escolha a unidade" : "Minhas unidades"}</h1>
        <p className="units-lead">{membership.role === "store_admin" ? "Um só acesso para todas as unidades. Cada unidade tem clientes, vendas, estoque, equipe e financeiro próprios, e paga a própria mensalidade." : "Estas são as unidades que você pode acessar."}</p></div>
      {query.erro && ERRORS[query.erro] && <p className="form-error" role="alert">{ERRORS[query.erro]}</p>}
      {query.solicitada === "1" && <p className="info-banner" role="status">Pedido enviado. A CredMaisPay confere os dados e avisa quando a unidade for aprovada. Nada é cobrado antes disso.</p>}

      <section aria-labelledby="units-title"><h2 id="units-title">Unidades</h2>
        <ul className="units-grid">{list.map((item) => {
          const status = unitStatus(item);
          return <li key={item.store_id} className="unit-card">
            <div><h3>{item.name}</h3><p>{unitPlace(item)} · {item.role === "store_admin" ? "Responsável" : "Funcionário"}</p>
              <div className="unit-chips"><span className={`unit-chip is-${status.tone}`}>{status.label}</span>{item.is_first && <span className="unit-chip">Primeira unidade</span>}</div>
              {item.role === "store_admin" && (item.overdue_fees ?? 0) + (item.open_fees ?? 0) > 0 && <p>{item.open_fees} cobrança(s) em aberto{item.overdue_fees ? `, ${item.overdue_fees} em atraso` : ""}.</p>}</div>
            <UnitSelectButton unitId={item.store_id} className="button-primary" disabled={!item.active}>Entrar nesta unidade</UnitSelectButton>
          </li>;
        })}</ul>
      </section>

      {pending.length > 0 && <section className="units-panel" aria-labelledby="requests-title"><h2 id="requests-title">Pedidos de nova unidade</h2>
        <ul className="units-list">{pending.map((request) => { const status = REQUEST_STATUS[request.status as keyof typeof REQUEST_STATUS] ?? REQUEST_STATUS.pending; return <li key={request.id}>
          <span><strong>{request.name}</strong><br /><small>{[request.city, request.state].filter(Boolean).join("/")} · enviado em {formatDateTime(request.submitted_at)}{request.reason ? ` · Motivo: ${request.reason}` : ""}</small></span>
          <span className={`unit-chip is-${status.tone}`}>{status.label}</span></li>; })}</ul></section>}

      {canAdd && <section className="units-panel" aria-labelledby="add-title"><h2 id="add-title">Adicionar unidade</h2>
        <p>Você cadastra os dados e a CredMaisPay confere antes de liberar as vendas. Enquanto o pedido está em análise, nada é cobrado.</p>
        <p>Depois de aprovada, cada unidade ativa paga a própria mensalidade{settings ? <> de <strong>{formatCents(settings.monthly_fee_cents)}</strong> e a taxa de adesão de <strong>{formatCents(settings.setup_fee_cents)}</strong> (uma vez por unidade)</> : null}. {trial > 0 ? `A cobrança começa ${trial} dias depois da aprovação, como em qualquer loja nova.` : "A cobrança começa na aprovação."}</p>
        <p><Link className="button-primary" href="/unidades/nova">Adicionar unidade</Link></p></section>}
    </main>
  </>;
}
