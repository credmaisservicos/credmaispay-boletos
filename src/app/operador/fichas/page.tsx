import { PageHeader } from "@/components/chronicle/page-header";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";

const STATUS_LABELS: Record<string, string> = { new: "Nova", opened: "Em atendimento" };

export default async function OperatorOnlineFormsPage() {
  const { client } = await requireOperatorPermission("credit");
  const { data: forms, error } = await client.from("pre_applications")
    .select("id, store_id, full_name, phone, product, amount_cents, status, created_at")
    .in("status", ["new", "opened"])
    .order("created_at", { ascending: false })
    .limit(100);
  const storeIds = [...new Set((forms ?? []).map((form) => form.store_id))];
  const { data: stores } = storeIds.length
    ? await client.from("stores").select("id, name").in("id", storeIds)
    : { data: [] as { id: string; name: string }[] };
  const storeNames = new Map((stores ?? []).map((store) => [store.id, store.name]));

  return <main className="page-content">
    <PageHeader title="Fichas online" description="Fichas recebidas diretamente dos formulários das lojas. Elas aparecem aqui sem aguardar a loja abrir uma solicitação de crédito." />
    {error ? <ErrorNote retry>Não foi possível carregar as fichas online.</ErrorNote> : <>
      <p className="ob-label">{forms?.length ?? 0} fichas aguardando encaminhamento{(forms?.length ?? 0) === 100 ? " · mostrando as 100 mais recentes" : ""}</p>
      {forms?.length ? <ul className="ob-list" aria-label="Fichas online aguardando encaminhamento">
        {forms.map((form) => <li key={form.id}><div>
          <span className="ob-txt"><strong>{form.full_name}</strong>
            <small>{storeNames.get(form.store_id) ?? "Loja"} · {formatDateTime(form.created_at)} · {STATUS_LABELS[form.status] ?? form.status}</small>
            <small>{form.product || "Produto não informado"}{form.amount_cents != null ? ` · ${formatCents(Number(form.amount_cents))}` : ""} · Telefone: {form.phone}</small>
          </span>
        </div></li>)}
      </ul> : <p className="ob-ghost">Nenhuma ficha online aguardando encaminhamento.</p>}
      <p className="ob-label">A ficha online é uma pré-ficha. Para iniciar a análise de crédito, a loja ainda precisa completar e enviar a solicitação com as condições da venda.</p>
    </>}
  </main>;
}
