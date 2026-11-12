import { cpfHref } from "@/lib/security/document-ref.mjs";
import { maskPhone } from "@/lib/ui/masks";
import Link from "next/link";
import { CheckCircle2, MessageCircle, Phone } from "lucide-react";
import { CountUp } from "@/components/operator/count-up";
import { ErrorNote } from "@/components/ui";
import { requireOperator } from "@/lib/operator/context";
import { initials, telHref, whatsappHref } from "@/lib/operator/sales-customers-view";
import { formatCpf } from "@/lib/ui/labels";
import "./contatos-invalidos.css";

type Row = { customer_id: string; cpf: string; full_name: string; phone: string; email: string; store_name: string; problems: string[] };
const PROBLEMS: Record<string, string> = { telefone: "Telefone incompleto", celular: "Celular sem o 9", email: "Sem e-mail válido" };

/** Customers that can't receive reminders or collection messages, as an attention list: summary, causes, stores that need to update, and a card per customer. */
export default async function InvalidContactsPage() {
  const { client } = await requireOperator();
  const { data, error } = await client.rpc("operator_invalid_contacts");
  const rows = (data ?? []) as Row[];
  const byProblem = Object.entries(PROBLEMS).map(([key, label]) => ({ key, label, value: rows.filter((row) => row.problems.includes(key)).length }));
  const byStore = [...rows.reduce((map, row) => map.set(row.store_name, (map.get(row.store_name) ?? 0) + 1), new Map<string, number>())].sort((a, b) => b[1] - a[1]).slice(0, 5);
  const problemMax = Math.max(1, ...byProblem.map((item) => item.value));
  const storeMax = Math.max(1, ...byStore.map((item) => item[1]));

  return <div className="page-content ob-page ci-page">
    <header className="ob-hello">
      <div><p>Clientes com telefone ou e-mail que não recebem lembretes nem cobrança. Corrija o cadastro ou peça à loja para atualizar na próxima visita.</p><h1>Contatos inválidos</h1></div>
    </header>
    {error && <ErrorNote retry>Não foi possível carregar a lista.</ErrorNote>}

    <div className="ci-top">
      <section className={`ob-card ob-dark ci-alert${rows.length ? " is-open" : ""}`} role="status">
        <div className="ob-head"><div><h2>{rows.length ? "Clientes sem como receber aviso" : "Todos os contatos estão válidos"}</h2><p>{rows.length ? "Sem telefone ou e-mail válido, o lembrete e a cobrança não chegam." : "Todos os clientes podem receber lembretes e cobrança."}</p></div></div>
        <strong className="ob-big"><CountUp value={rows.length} /></strong>
        <small className="ob-label">{rows.length >= 1000 ? "mostrando os primeiros 1000" : "cliente(s)"}</small>
      </section>
      <section className="ob-card" aria-label="O que impede o contato">
        <div className="ob-head"><div><h2>O que impede o contato</h2><p>Um cliente pode ter mais de um problema</p></div></div>
        <ul className="ob-bars">{byProblem.map((item) => <li key={item.key}><div><span>{item.label}</span><span className="ob-track"><i className="om-grow" style={{ width: `${item.value / problemMax * 100}%` }} /></span><b>{item.value}</b></div></li>)}</ul>
      </section>
      <section className="ob-card" aria-label="Lojas com mais cadastros a atualizar">
        <div className="ob-head"><div><h2>Lojas com mais pendências</h2><p>Quem mais precisa atualizar</p></div></div>
        {byStore.length === 0 ? <p className="ob-ghost">Nenhuma loja com pendência</p> : <ul className="ob-bars">{byStore.map(([name, value]) => <li key={name}><div><span>{name}</span><span className="ob-track"><i className="om-grow" style={{ width: `${value / storeMax * 100}%` }} /></span><b>{value}</b></div></li>)}</ul>}
      </section>
    </div>

    {!error && rows.length === 0 ? <section className="ob-card ci-empty"><CheckCircle2 size={26} aria-hidden="true" /><strong>Nenhum contato inválido.</strong><span>Quando um cliente for cadastrado com telefone curto, celular sem o 9 ou e-mail de enchimento, ele aparece aqui para você corrigir ou pedir à loja.</span><Link className="ob-btn is-dark" href="/operador/clientes">Ver clientes</Link></section> : <ul className="ci-cards om-stagger" aria-label="Clientes com contato inválido">{rows.map((row) => {
      const noEmail = row.email.endsWith("@cliente.invalid");
      return <li key={row.customer_id} className="ob-card ci-card">
        <div className="ci-id"><span className="ob-ico" aria-hidden="true">{initials(row.full_name)}</span><div><Link className="row-title" href={cpfHref(row.cpf)}>{row.full_name}</Link><small>{formatCpf(row.cpf)} · {row.store_name}</small></div></div>
        <div className="ob-chips">{row.problems.map((problem) => <span key={problem} className="tag-pill">{PROBLEMS[problem] ?? problem}</span>)}</div>
        <dl className="ci-data"><div><dt>Telefone</dt><dd>{row.phone ? maskPhone(row.phone) : "—"}</dd></div><div><dt>E-mail</dt><dd>{noEmail ? "—" : row.email}</dd></div></dl>
        <div className="ci-acts">
          <Link className="ob-btn is-dark" href={`/operador/clientes/${row.customer_id}/editar`}>Corrigir cadastro</Link>
          <Link className="ob-btn" href="/operador/suporte#novo">Avisar a loja</Link>
          {telHref(row.phone) && !row.problems.includes("telefone") && <a className="ob-btn" href={telHref(row.phone)!}><Phone size={14} aria-hidden="true" /> Ligar</a>}
          {whatsappHref(row.phone) && !row.problems.includes("telefone") && !row.problems.includes("celular") && <a className="ob-btn" href={whatsappHref(row.phone)!} target="_blank" rel="noreferrer"><MessageCircle size={14} aria-hidden="true" /> WhatsApp</a>}
        </div>
      </li>;
    })}</ul>}
  </div>;
}
