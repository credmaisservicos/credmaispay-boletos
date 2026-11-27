import Link from "next/link";
import { z } from "zod";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { requireOperatorPermission } from "@/lib/operator/context";
import { isPreviewMode } from "@/lib/preview/client";
import { APPLICATION_STATUS_LABELS } from "@/lib/ui/labels";
import type { SettingsSearchParams } from "../../settings-page-heading";

const path = "/operador/configuracoes/contratos-loja";
const counts = z.record(z.string(), z.number().int().nonnegative());
const closurePreviewSchema = z.object({
  store_name: z.string(),
  pre_applications: counts,
  applications: counts,
  sales: counts,
  advances: counts,
});

const groups = [
  { key: "pre_applications", title: "Pré-fichas", labels: { new: "Nova", opened: "Aberta", converted: "Convertida", discarded: "Descartada" } },
  { key: "applications", title: "Solicitações", labels: APPLICATION_STATUS_LABELS },
  { key: "sales", title: "Vendas", labels: { active: "Ativa", paid: "Quitada", cancelled: "Cancelada" } },
  { key: "advances", title: "Antecipações", labels: {
    awaiting_approval: "Aguardando aprovação", pending: "Aguardando envio", processing: "Em processamento",
    completed: "Paga", failed: "Falha no envio", cancelled: "Cancelada",
  } },
] as const;

function OperationCounts({ title, values, labels }: { title: string; values: Record<string, number>; labels: Record<string, string> }) {
  const rows = Object.entries(values);
  return <section className="detail-card">
    <h2>{title}</h2>
    {rows.length ? <dl>{rows.map(([status, total]) => <div key={status} className="flex justify-between gap-4">
      <dt>{Object.hasOwn(labels, status) ? labels[status] : status}</dt><dd className="tabular-nums">{total.toLocaleString("pt-BR")}</dd>
    </div>)}</dl> : <p>Nenhum registro nesta unidade.</p>}
  </section>;
}

export default async function StoreTermsClosurePreview({ searchParams }: { searchParams: SettingsSearchParams }) {
  const { client } = await requireOperatorPermission("admin");
  const params = await searchParams;
  const publication = z.uuid().safeParse(params.versao);
  const store = z.uuid().safeParse(params.loja);
  const back = publication.success ? `${path}?versao=${publication.data}#pedidos-encerramento` : path;
  let snapshot: z.infer<typeof closurePreviewSchema> | null = null;
  if (publication.success && store.success && !await isPreviewMode()) {
    await requireFreshMfa(client, `${path}/encerramento?versao=${publication.data}&loja=${store.data}`);
    const { data, error } = await client.rpc("store_terms_closure_preview", { p_publication_id: publication.data, p_store_id: store.data });
    const validated = closurePreviewSchema.safeParse(data);
    if (!error && validated.success) snapshot = validated.data;
  }
  return <>
    <div className="page-heading">
      <div>
        <h1 tabIndex={-1}>Prévia do encerramento</h1>
        {snapshot && <p>{snapshot.store_name}</p>}
      </div>
      <Link className="button-secondary" href={back}>Voltar aos contratos</Link>
    </div>
    {snapshot ? <>
      <p className="info-banner">Estas contagens mostram a situação atual das operações. A apuração de valores pendentes é feita pelo Financeiro.</p>
      <div className="grid gap-4 md:grid-cols-2">{groups.map(group => <OperationCounts
        key={group.key} title={group.title} values={snapshot[group.key]} labels={group.labels}
      />)}</div>
    </> : <p className="form-error" role="alert">Não foi possível consultar a prévia. Confira a versão e o pedido de encerramento.</p>}
  </>;
}
