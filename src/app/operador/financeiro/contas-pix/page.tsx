import Link from "next/link";
import { z } from "zod";
import { reviewStorePixChange } from "@/app/actions/store-pix-change";
import { AdminAlert, AdminEmpty, AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { PIX_KEY_TYPES } from "@/lib/store/registration";
import { PIX_CHANGE_STATUS } from "@/lib/store/pix-change";
import { formatDateTime } from "@/lib/ui/labels";

const requests = z.array(z.object({
  id: z.uuid(), store_id: z.uuid(), store_name: z.string(), requested_at: z.string(), status: z.string(), key_type: z.string(),
  previous_mask: z.string().nullable(), requested_mask: z.string(), hold_until: z.string().nullable(), requested_by_me: z.boolean(),
  email_status: z.string().nullable(), whatsapp_status: z.string().nullable(),
}));
const DELIVERY = { pending: "Pendente", sending: "Em envio", accepted: "Aceito pelo provedor", failed: "Falha no envio", unknown: "Envio sem confirmação" } as const;
const RESPONSES: Record<string, string> = {
  activated: "Nova chave ativada. As próximas antecipações podem usar o novo destino.", awaiting_second: "Primeiro aval registrado. Outro operador precisa confirmar.",
  notices_pending: "Confira a situação dos avisos. O prazo começa depois da confirmação dos dois provedores.", contest_period: "Aguarde o fim do prazo de contestação para liberar a nova chave.",
  ownership_pending: "O Asaas ainda precisa confirmar que a chave pertence ao titular cadastrado.", transfer_in_progress: "Há antecipações ou transferências em andamento na matriz ou nas filiais.",
  own_request: "O primeiro operador não pode dar o segundo aval.", changed: "O pedido ou os dados mudaram. Atualize a tela e confira a situação.",
  protected_terms: "A troca precisa ser conciliada com as condições de credenciamento da matriz ou filial.", unavailable: "Não foi possível concluir. Atualize a tela e confira o pedido.",
};

export default async function OperatorPixChangePage({ searchParams }: { searchParams: Promise<{ pagina?: string; resultado?: string }> }) {
  const { client } = await requireOperatorPermission("finance");
  const params = await searchParams;
  const page = Math.min(100000, Math.max(0, Math.floor(Number(params.pagina) || 1) - 1));
  const { data, error } = await client.rpc("pending_store_pix_changes", { p_page: page });
  const parsed = requests.safeParse(data);
  const result = params.resultado && Object.hasOwn(RESPONSES, params.resultado) ? RESPONSES[params.resultado] : null;
  return <AdminScreen>
    <AdminHeading eyebrow="Financeiro · Destino dos repasses" title="Trocas de conta Pix" description="Confira titularidade, avisos e avais antes de liberar um novo destino." actions={<Link className="a2-button" href="/operador/financeiro/aprovacoes">Voltar às aprovações</Link>} />
    {result && <AdminAlert tone={params.resultado === "activated" ? "success" : params.resultado === "unavailable" || params.resultado === "changed" ? "danger" : "warning"}>{result}</AdminAlert>}
    <AdminPanel title="Pedidos pendentes" description="Até 40 pedidos por página. O segundo aval deve ser feito por outro operador.">
      {error || !parsed.success ? <AdminAlert tone="danger">Não foi possível consultar os pedidos de troca.</AdminAlert> : parsed.data.length === 0 ? <AdminEmpty title="Nenhum pedido nesta página" /> : <div className="a2-pix-requests">{parsed.data.slice(0, 40).map((row) => {
        const reviewing = ["ownership_pending", "awaiting_review", "awaiting_second"].includes(row.status);
        const delivery = [row.email_status, row.whatsapp_status];
        const canSendNotices = row.status === "notices_pending" && delivery.some((status) => status === "pending" || status === "failed");
        const mode = reviewing ? "review" : canSendNotices ? "notices" : row.status === "ready" ? "activate" : null;
        return <article className="a2-pix-request" key={row.id}>
          <header><div><h3><Link className="a2-text-link" href={`/operador/lojas/${row.store_id}`}>{row.store_name}</Link></h3><p>{PIX_CHANGE_STATUS[row.status] ?? "Em conferência"} · solicitado {formatDateTime(row.requested_at)}</p></div>{row.requested_by_me && <span className="a2-badge is-warning">Seu aval · aguardando outro operador</span>}</header>
          <dl><div><dt>Chave atual</dt><dd>{row.previous_mask ?? "Não informada"}</dd></div><div><dt>Nova chave</dt><dd>{PIX_KEY_TYPES[row.key_type] ?? row.key_type} · {row.requested_mask}</dd></div>{row.hold_until && <div><dt>Prazo de contestação</dt><dd>{formatDateTime(row.hold_until)}</dd></div>}</dl>
          {(row.email_status || row.whatsapp_status) && <div className="a2-pix-delivery"><span>E-mail: {DELIVERY[row.email_status as keyof typeof DELIVERY] ?? row.email_status ?? "—"}</span><span>WhatsApp: {DELIVERY[row.whatsapp_status as keyof typeof DELIVERY] ?? row.whatsapp_status ?? "—"}</span></div>}
          {delivery.includes("unknown") && <AdminAlert tone="warning">A confirmação do aviso está pendente. A loja ainda pode cancelar o pedido.</AdminAlert>}
          {row.requested_by_me ? <p className="a2-muted">Você registrou o primeiro aval. Um segundo operador deve confirmar.</p> : mode && <form action={reviewStorePixChange} className="a2-pix-action"><input type="hidden" name="id" value={row.id} /><input type="hidden" name="mode" value={mode} />
            <label className="a2-check-row"><input type="checkbox" name="confirm" value="yes" required /><span>Conferi a troca, a titularidade e a situação deste pedido.</span></label>
            <button className="a2-button is-primary" type="submit">{mode === "activate" ? "Ativar nova chave" : mode === "notices" ? "Enviar avisos pendentes" : row.status === "awaiting_second" ? "Registrar segundo aval" : "Conferir e registrar primeiro aval"}</button>
          </form>}
        </article>;
      })}</div>}
      {parsed.success && (page > 0 || parsed.data.length > 40) && <nav className="a2-pagination" aria-label="Páginas dos pedidos"><div>{page > 0 && <Link href={`?pagina=${page}`}>Página anterior</Link>}{parsed.data.length > 40 && <Link href={`?pagina=${page + 2}`}>Próxima página</Link>}</div></nav>}
    </AdminPanel>
  </AdminScreen>;
}
