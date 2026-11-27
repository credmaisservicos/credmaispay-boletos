import Link from "next/link";
import { z } from "zod";
import { reviewStorePixChange } from "@/app/actions/store-pix-change";
import { FinanceHeading } from "@/components/finance-workspace";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { PIX_KEY_TYPES } from "@/lib/store/registration";
import { PIX_CHANGE_STATUS } from "@/lib/store/pix-change";
import { formatDateTime } from "@/lib/ui/labels";

const requests = z.array(z.object({
  id: z.uuid(), store_id: z.uuid(), store_name: z.string(), requested_at: z.string(), status: z.string(),
  key_type: z.string(), previous_mask: z.string().nullable(), requested_mask: z.string(),
  hold_until: z.string().nullable(), requested_by_me: z.boolean(), email_status: z.string().nullable(), whatsapp_status: z.string().nullable(),
}));
const notice: Record<string, string> = { pending: "Pendente", sending: "Em envio", accepted: "Aceito pelo provedor", failed: "Falha no envio", unknown: "Envio sem confirmação" };
const responses: Record<string, string> = {
  activated: "Nova chave ativada. As próximas antecipações podem usar o novo destino.",
  awaiting_second: "Primeiro aval registrado. Outro operador precisa confirmar.",
  notices_pending: "Confira a situação de cada aviso. O prazo só começa depois da aceitação dos dois provedores.",
  contest_period: "Aguarde o fim do prazo de contestação para liberar a nova chave.",
  ownership_pending: "O Asaas ainda precisa confirmar que a chave pertence ao titular cadastrado.",
  transfer_in_progress: "Ainda há antecipações pendentes ou transferências em andamento na matriz ou nas filiais.",
  own_request: "O primeiro operador não pode dar o segundo aval.",
  changed: "O pedido ou os dados da loja mudaram. Atualize e confira a situação.",
  protected_terms: "A troca precisa ser conciliada com as condições de credenciamento da matriz ou de uma filial.",
  unavailable: "Não foi possível concluir a operação. Atualize e confira o pedido.",
};

export default async function OperatorPixChangePage({ searchParams }: { searchParams: Promise<{ pagina?: string; resultado?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const params = await searchParams;
  const page = Math.min(100000, Math.max(0, Math.floor(Number(params.pagina) || 1) - 1));
  const { data, error } = await client.rpc("pending_store_pix_changes", { p_page: page });
  const parsed = requests.safeParse(data);
  const result = params.resultado && Object.hasOwn(responses, params.resultado) ? responses[params.resultado] : null;
  return <div className="page-content ob-page">
    <FinanceHeading title="Trocas de conta Pix" description="Confira o titular, os avais e os avisos antes da liberação." backHref="/operador/financeiro/aprovacoes" />
    {result && <p className="info-banner" role="status">{result}</p>}
    {error || !parsed.success ? <ErrorNote retry>Não foi possível consultar os pedidos de troca.</ErrorNote> : <section className="detail-card">
      <h2>Pedidos pendentes</h2>
      {parsed.data.length === 0 ? <p>Nenhum pedido nesta página.</p> : <ul className="is-list">
        {parsed.data.slice(0, 40).map(row => {
          const reviewing = ["ownership_pending", "awaiting_review", "awaiting_second"].includes(row.status);
          const notices = [row.email_status, row.whatsapp_status];
          const canSendNotices = row.status === "notices_pending" && notices.some(status => status === "pending" || status === "failed");
          const mode = reviewing ? "review" : canSendNotices ? "notices" : row.status === "ready" ? "activate" : null;
          return <li key={row.id} className="py-4">
            <h3><Link href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link></h3>
            <p>{PIX_CHANGE_STATUS[row.status] ?? "Em conferência"} · {formatDateTime(row.requested_at)}</p>
            <p>Conta atual {row.previous_mask ?? "pendente"} · Nova chave {PIX_KEY_TYPES[row.key_type] ?? row.key_type} {row.requested_mask}</p>
            {row.email_status && <p>E-mail · {notice[row.email_status]} · WhatsApp · {notice[row.whatsapp_status ?? "pending"]}</p>}
            {notices.includes("unknown") && <p>Conferência do aviso pendente. A loja pode cancelar o pedido no painel.</p>}
            {row.hold_until && <p>Prazo mínimo até {formatDateTime(row.hold_until)}.</p>}
            {row.requested_by_me ? <small>Você deu o primeiro aval. Outro operador precisa confirmar.</small>
              : mode && <form action={reviewStorePixChange} className="decision-form">
                <input type="hidden" name="id" value={row.id} /><input type="hidden" name="mode" value={mode} />
                <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required />Conferi a troca e a situação deste pedido.</label>
                <PendingSubmit className="button-primary" pendingLabel="Conferindo…">
                  {mode === "activate" ? "Ativar nova chave" : mode === "notices" ? "Enviar avisos pendentes" : row.status === "awaiting_second" ? "Dar segundo aval" : "Conferir e dar primeiro aval"}
                </PendingSubmit>
              </form>}
          </li>;
        })}
      </ul>}
      {(page > 0 || parsed.data.length > 40) && <nav aria-label="Páginas dos pedidos" className="inline-actions">
        {page > 0 && <Link href={`?pagina=${page}`}>Página anterior</Link>}
        {parsed.data.length > 40 && <Link href={`?pagina=${page + 2}`}>Próxima página</Link>}
      </nav>}
    </section>}
  </div>;
}
