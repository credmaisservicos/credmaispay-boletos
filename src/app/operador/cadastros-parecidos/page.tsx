import { cpfHref, sealDocument } from "@/lib/security/document-ref.mjs";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { dismissSimilarCustomers, linkSimilarCustomers } from "@/app/actions/sales-customers";
import { ConfirmAction } from "@/components/confirm-action";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { operatorCan } from "@/lib/operator/permissions";
import { initials } from "@/lib/operator/sales-customers-view";
import { formatCpf, formatDateTime } from "@/lib/ui/labels";
import "./cadastros-parecidos.css";

type Group = { reason: string; match_key: string; customers: { id: string; cpf: string; full_name: string; store_name: string }[] };
type Dismissed = { reason: string; match_key: string; created_at: string };
const ERRORS: Record<string, string> = {
  permissao: "Só analistas e administradores marcam cadastros como mesma pessoa ou como diferentes.",
  separar: "Não foi possível marcar o grupo como diferente. Atualize a página e tente de novo.",
  vincular: "Não foi possível registrar o vínculo. Atualize a página e tente de novo.",
  "vinculo-duplicado": "Esses CPFs já estão vinculados como a mesma pessoa.",
};

/** Records that look like the same person under different CPFs. The team marks them as the same person (CPF link) or as different people; nothing is merged. */
export default async function SimilarCustomersPage({ searchParams }: { searchParams: Promise<{ separado?: string; devolvido?: string; vinculado?: string; erro?: string }> }) {
  const { client, membership } = await requireOperator();
  const canCredit = operatorCan(membership.operator_role ?? "admin", "credit");
  const params = await searchParams;
  const [{ data, error }, { data: dismissed }] = await Promise.all([
    client.rpc("operator_similar_customers"),
    // Needs migration 202611120172; without it the list of separated groups just stays empty.
    client.from("similar_customer_dismissals").select("reason, match_key, created_at").order("created_at", { ascending: false }).limit(50),
  ]);
  const groups = (data ?? []) as Group[];
  const separated = (dismissed ?? []) as Dismissed[];
  const byPhone = groups.filter((group) => group.reason === "telefone").length;

  return <div className="page-content ob-page cp-page">
    <header className="ob-hello">
      <h1>Cadastros parecidos</h1>
    </header>
    {params.separado && <div className="info-banner" role="status">Grupo marcado como pessoas diferentes. Ele saiu da lista e pode ser devolvido abaixo.</div>}
    {params.devolvido && <div className="info-banner" role="status">Grupo devolvido para a conferência.</div>}
    {params.vinculado && <div className="info-banner" role="status">CPFs marcados como a mesma pessoa. A dívida de um aparece na análise do outro.</div>}
    {params.erro && <ErrorNote>{ERRORS[params.erro] ?? ERRORS.separar}</ErrorNote>}
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}

    {!error && groups.length > 0 && <p className="ob-list-meta">{groups.length} {groups.length === 1 ? "grupo" : "grupos"} para conferir · {byPhone} pelo telefone · {groups.length - byPhone} pelo nome e nascimento</p>}
    {!error && groups.length === 0 && <section className="ob-card cp-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nenhum cadastro parecido.</strong><span>Quando dois CPFs tiverem o mesmo telefone, ou o mesmo nome e nascimento, o grupo aparece aqui para você conferir os documentos.</span><Link className="ob-btn is-dark" href="/operador/clientes">Ver clientes</Link></section>}
    {!canCredit && groups.length > 0 && <p className="status-explainer">Só analistas e administradores marcam grupos. Você pode abrir as fichas e consultar os CPFs.</p>}
    <div className="cp-groups om-stagger">{groups.map((group) => {
      const first = group.customers[0];
      return <section key={`${group.reason}-${group.match_key}`} className="ob-card cp-group" aria-label={group.reason === "telefone" ? "Mesmo telefone" : "Mesmo nome e nascimento"}>
        <div className="ob-head"><div><h2>{group.reason === "telefone" ? "Mesmo telefone" : "Mesmo nome e nascimento"}</h2><p>{group.match_key}</p></div><span className="ob-chip is-on">{group.customers.length} CPFs</span></div>
        <div className="cp-cols" style={{ ["--cols" as string]: group.customers.length }}>{group.customers.map((row, index) => <article key={row.id} className="cp-person">
          <span className="ob-ico" aria-hidden="true">{initials(row.full_name)}</span>
          <Link className="row-title" href={cpfHref(row.cpf)}>{row.full_name}</Link>
          <small>CPF {formatCpf(row.cpf)} · {row.store_name}</small>
          <div className="cp-acts">
            <Link className="ob-btn" href={`/operador/consultas?ref=${sealDocument(row.cpf) ?? ""}#consultar`}>Consultar</Link>
            {canCredit && index > 0 && first.cpf !== row.cpf && <ConfirmAction action={linkSimilarCustomers}
              hidden={{ cpf: first.cpf, other_cpf: row.cpf, reason: group.reason }}
              label={`Mesma pessoa que ${first.full_name.split(" ")[0]}`}
              warning={`Vincular faz a dívida de cada CPF aparecer na análise do outro. Confira os documentos de ${first.full_name} e ${row.full_name} antes de vincular.`}
              confirmLabel="Conferi os dois cadastros e confirmo que são da mesma pessoa" />}
          </div>
        </article>)}</div>
        {canCredit && <ConfirmAction action={dismissSimilarCustomers} hidden={{ reason: group.reason, match_key: group.match_key }} label="São pessoas diferentes" warning="O grupo sai desta lista e não volta sozinho. Você pode devolvê-lo na seção abaixo." confirmLabel="Confirmo que são pessoas diferentes" />}
      </section>;
    })}</div>

    {separated.length > 0 && <details className="ob-card ob-fold" open={Boolean(params.separado || params.devolvido)}>
      <summary>Marcados como pessoas diferentes ({separated.length})</summary>
      <p className="ob-quiet">Use Devolver à conferência se aparecer uma nova evidência.</p>
      <ul className="ob-list">{separated.map((item) => <li key={`${item.reason}-${item.match_key}`}><div>
        <span className="ob-txt"><strong>{item.reason === "telefone" ? "Mesmo telefone" : "Mesmo nome e nascimento"}</strong><small>{item.match_key} · {formatDateTime(item.created_at)}</small></span>
        {canCredit && <form action={dismissSimilarCustomers}><input type="hidden" name="reason" value={item.reason} /><input type="hidden" name="match_key" value={item.match_key} /><input type="hidden" name="undo" value="1" /><button className="ob-btn" type="submit">Devolver à conferência</button></form>}
      </div></li>)}</ul>
    </details>}
  </div>;
}
