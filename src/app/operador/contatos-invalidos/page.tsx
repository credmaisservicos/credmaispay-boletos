import { cpfHref } from "@/lib/security/document-ref.mjs";
import { maskPhone } from "@/lib/ui/masks";
import Link from "next/link";
import { ListToolbar } from "@/components/ui/list-toolbar";
import { CheckCircle2, MessageCircle, Phone } from "lucide-react";
import { ActionMenu } from "@/components/action-menu";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { isLegacyImportedCustomerEmail } from "@/lib/customer/email";
import { initials, telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { formatCpf } from "@/lib/ui/labels";
import "./contatos-invalidos.css";

type Row = { customer_id: string; cpf: string; full_name: string; phone: string; email: string | null; store_name: string; problems: string[] };
const PROBLEMS: Record<string, string> = { telefone: "Telefone incompleto", celular: "Celular sem o 9", email: "Sem e-mail válido" };

/** Customers that can't receive reminders or collection messages, as an attention list: summary, causes, stores that need to update, and a card per customer. */
export default async function InvalidContactsPage({ searchParams }: { searchParams: Promise<{ q?: string; problema?: string }> }) {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("operator_invalid_contacts");
  const rows = (data ?? []) as Row[];
  const params = await searchParams;
  const query = typeof params.q === "string" ? params.q.trim().slice(0, 100) : "";
  const normalize = (value: string) => value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR");
  const term = normalize(query);
  const problem = typeof params.problema === "string" && Object.hasOwn(PROBLEMS, params.problema) ? params.problema : "";
  const visible = rows.filter((row) => (!problem || row.problems.includes(problem))
    && (!term || normalize(row.full_name + " " + row.store_name).includes(term)));
  const byProblem = Object.entries(PROBLEMS).map(([key, label]) => ({ key, label, value: rows.filter((row) => row.problems.includes(key)).length }));
  const byStore = [...rows.reduce((map, row) => map.set(row.store_name, (map.get(row.store_name) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const storeMax = Math.max(1, ...byStore.map((item) => item[1]));

  return <div className="page-content ob-page ci-page">
    <header className="ob-hello">
      <h1>Contatos inválidos</h1>
    </header>
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}

    {!error && rows.length > 0 && <section className="ob-card" aria-label="Filtrar contatos inválidos">
      <ListToolbar action="/operador/contatos-invalidos" label="Buscar cadastro" hidden={{ problema: problem }}
        search={{ name: "q", value: query, maxLength: 100, placeholder: "Cliente ou loja", id: "invalid-contact-q" }}
        active={query ? [{ label: `Busca: ${query}`, removeHref: problem ? `/operador/contatos-invalidos?problema=${problem}` : "/operador/contatos-invalidos" }] : []}
        tabs={[{ label: "Todos os problemas", href: query ? `/operador/contatos-invalidos?q=${encodeURIComponent(query)}` : "/operador/contatos-invalidos", current: !problem },
          ...byProblem.map((item) => ({ label: item.label, href: `/operador/contatos-invalidos?${new URLSearchParams({ ...(query ? { q: query } : {}), problema: item.key })}`, count: item.value, current: problem === item.key }))]} tabsLabel="Problema" />
      <div className="ob-list-meta">
        <span>{visible.length} {visible.length === 1 ? "cadastro" : "cadastros"}{rows.length >= 500 && " no recorte dos primeiros 500"}</span>
        {(query || problem) && <Link href="/operador/contatos-invalidos">Limpar filtros</Link>}
      </div>
    </section>}
    {!error && rows.length > 0 && visible.length === 0 && <p className="ob-card ob-quiet">Nenhum cadastro com estes filtros.</p>}
    {!error && rows.length === 0 ? <section className="ob-card ci-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nenhum contato inválido.</strong><span>Cadastros sem e-mail válido ou com telefone incompleto aparecem aqui para conferência.</span><Link className="ob-btn is-dark" href="/operador/clientes">Ver clientes</Link></section> : visible.length > 0 && <ul className="ci-cards om-stagger" aria-label="Clientes com contato inválido">{visible.map((row) => {
      const noEmail = !row.email || isLegacyImportedCustomerEmail(row.cpf, row.email);
      return <li key={row.customer_id} className="ob-card ci-card">
        <div className="ci-id"><span className="ob-ico" aria-hidden="true">{initials(row.full_name)}</span><div><Link className="row-title" href={cpfHref(row.cpf)}>{row.full_name}</Link><small>{formatCpf(row.cpf)} · {row.store_name}</small></div></div>
        <div className="ob-chips">{row.problems.map((problem) => <span key={problem} className="tag-pill">{PROBLEMS[problem] ?? problem}</span>)}</div>
        <dl className="ci-data"><div><dt>Telefone</dt><dd>{row.phone ? maskPhone(row.phone) : "—"}</dd></div><div><dt>E-mail</dt><dd>{noEmail ? "—" : row.email}</dd></div></dl>
        <div className="ci-acts">
          <Link className="ob-btn is-dark" href={`/operador/clientes/${row.customer_id}/editar`}>Corrigir cadastro</Link>
          <ActionMenu label="Mais opções" title={row.full_name}>
            <Link className="button-secondary" href="/operador/suporte?novo=1#novo">Avisar a loja</Link>
          {telHref(row.phone) && !row.problems.includes("telefone") && <a className="button-secondary" href={telHref(row.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
          {whatsappHref(row.phone) && !row.problems.includes("telefone") && !row.problems.includes("celular") && <a className="button-secondary" href={whatsappHref(row.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
          </ActionMenu>
        </div>
      </li>;
    })}</ul>}
    {!error && byStore.length > 0 && <details className="ob-card ob-fold">
        <summary>Lojas com mais pendências</summary>
        <ul className="ob-bars">{byStore.map(([name, value]) => <li key={name}><div><span>{name}</span><span className="ob-track"><i className="om-grow" style={{ width: `${value / storeMax * 100}%` }} /></span><b>{value}</b></div></li>)}</ul>
      </details>}
  </div>;
}
