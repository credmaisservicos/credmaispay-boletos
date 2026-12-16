import { requireOperatorPermission } from "@/lib/operator/context";
import { formatCents, formatDateTime } from "@/lib/ui/labels";
import { AdminAlert, AdminBadge, AdminEmpty, AdminHeading, AdminPanel, AdminScreen, AdminTable } from "@/components/operator/admin-ui";
import Link from "next/link";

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

  return <AdminScreen>
    <AdminHeading title="Fichas online" description="Pré-cadastros recebidos dos formulários das lojas. A loja ainda precisa enviar a proposta completa para iniciar a análise." />
    {error ? <AdminAlert tone="danger">Não foi possível carregar as fichas. <Link href="/operador/fichas">Tentar novamente</Link></AdminAlert> : <AdminPanel title="Aguardando envio da proposta" description={`${forms?.length ?? 0} fichas${(forms?.length ?? 0) === 100 ? " · mostrando as 100 mais recentes" : ""}`}>
      {forms?.length ? <AdminTable label="Fichas online aguardando proposta da loja">
        <thead><tr><th>Cliente</th><th>Loja</th><th>Produto e valor</th><th>Contato</th><th>Recebida</th><th>Situação</th></tr></thead>
        <tbody>{forms.map((form) => <tr key={form.id}>
          <td><strong>{form.full_name}</strong></td>
          <td>{storeNames.get(form.store_id) ?? "Loja"}</td>
          <td>{form.product || "Produto não informado"}{form.amount_cents != null ? ` · ${formatCents(Number(form.amount_cents))}` : ""}</td>
          <td>{form.phone}</td>
          <td>{formatDateTime(form.created_at)}</td>
          <td><AdminBadge tone={form.status === "opened" ? "info" : "neutral"}>{STATUS_LABELS[form.status] ?? form.status}</AdminBadge></td>
        </tr>)}</tbody>
      </AdminTable> : <AdminEmpty title="Nenhuma ficha aguardando" description="As pré-fichas aparecem aqui quando um cliente preenche o formulário de uma loja." />}
    </AdminPanel>}
  </AdminScreen>;
}
