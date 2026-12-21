import Link from "next/link";
import { Icon } from "@/components/op/icon";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, waitLabel } from "@/lib/ui/labels";
import { hideCpf } from "@/lib/ui/masks";

const STATUS_LABELS: Record<string, string> = { new: "Nova", opened: "Em atendimento" };

export default async function OperatorOnlineFormsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  const { client } = await requireOperatorPermission("credit");
  const params = await searchParams;
  const query = (params.q ?? "").trim().toLocaleLowerCase("pt-BR");
  const { data: forms, error } = await client.from("pre_applications").select("id, store_id, full_name, cpf, phone, product, amount_cents, status, created_at").in("status", ["new", "opened"]).order("created_at", { ascending: false }).limit(100);
  const storeIds = [...new Set((forms ?? []).map(form => form.store_id))];
  const { data: stores } = storeIds.length ? await client.from("stores").select("id, name").in("id", storeIds) : { data: [] as { id: string; name: string }[] };
  const storeNames = new Map((stores ?? []).map(store => [store.id, store.name]));
  const visible = (forms ?? []).filter(form => !query || [form.full_name, form.phone, form.product, storeNames.get(form.store_id)].some(value => String(value ?? "").toLocaleLowerCase("pt-BR").includes(query)));
  return <><div className="screen-head"><div className="titles"><h1>Fichas online</h1><div className="lede">Cadastros que o cliente começou pela internet, sem estar na loja. Quando os documentos chegam, a ficha entra na fila de análise.</div></div></div>
    {error ? <div className="card"><div className="empty"><h3>Não foi possível carregar as fichas</h3><p>Atualize a página para tentar novamente.</p></div></div> : visible.length === 0 ? <div className="card"><div className="empty"><Icon name="checkCircle" size={26} /><h3>Nenhuma ficha online</h3><p>Quando um cliente começar o cadastro pelo site ou pelo link da loja, ele aparece aqui.</p></div></div> : <div className="card"><div className="toolbar"><form className="search-box" method="get"><Icon name="search" size={15} /><input className="input" type="search" name="q" defaultValue={params.q ?? ""} placeholder="Cliente ou origem" aria-label="Buscar cliente ou origem" /></form><span style={{ flex: 1 }} /><span className="muted small">{visible.length} ficha(s) online em andamento</span></div><div className="table-wrap"><table className="tbl"><caption className="screen-reader-only">Fichas online aguardando proposta da loja</caption><thead><tr><th className="check-cell"><span className="screen-reader-only">Selecionar</span></th><th>Cliente</th><th>Origem</th><th className="r">Valor pretendido</th><th>Etapa</th><th className="r">Ação</th></tr></thead><tbody>{visible.map(form => <tr key={form.id}><td className="check-cell"><input type="checkbox" name="ids" aria-label={`Selecionar ${form.full_name}`} /></td><td><div className="cell-main">{form.full_name}</div><div className="cell-sub">CPF {form.cpf ? hideCpf(form.cpf) : "—"}</div></td><td><div>{storeNames.get(form.store_id) ?? "Loja"}</div><div className="cell-sub">{form.product || "Produto não informado"}</div></td><td className="r money">{form.amount_cents != null ? formatCents(Number(form.amount_cents)) : "—"}</td><td><span className={`badge ${form.status === "opened" ? "b-orange" : "b-blue"}`}>{STATUS_LABELS[form.status] ?? form.status}</span><div style={{ marginTop: 4 }}><span className="sla sla-ok"><Icon name="clock" size={12} />começou há {waitLabel(form.created_at)}</span></div></td><td><div className="row-actions"><Link className="btn btn-sm btn-primary" href={`/operador/solicitacoes?abrir=${form.id}`}>Analisar</Link><details className="op-menu"><summary className="btn btn-sm">Mais <Icon name="chevD" size={13} /></summary><div className="menu"><Link href={`/operador/solicitacoes?abrir=${form.id}`}>Abrir ficha</Link><Link href={`/operador/fila?q=${encodeURIComponent(form.full_name)}`}>Ver na fila</Link></div></details></div></td></tr>)}</tbody></table></div><div className="table-foot"><span>Fichas novas entram na análise após a proposta completa da loja.</span></div></div>}
  </>;
}

