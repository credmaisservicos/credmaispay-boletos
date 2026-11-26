import { PendingSubmit } from "@/components/pending-submit";
import { FileSignature } from "lucide-react";
import { regenerateSaleContract } from "@/app/actions/contracts";
import { formatDateTime } from "@/lib/ui/labels";

export type SaleContract = {
  status: string; template_version: number; body: string; body_sha256: string; created_at: string;
  accepted_at: string | null; accepted_name: string | null; accepted_ip: string | null; accepted_user_agent: string | null; accepted_pdf_sha256: string | null; accepted_channel: string | null;
};

/** Contract status on the sale page. Operators with finance/admin may (re)generate a pending one. */
export function ContractCard({ contract, area, saleId, applicationId, canManage }: {
  contract: SaleContract | null; area: "operator" | "store"; saleId: string; applicationId: string; canManage: boolean;
}) {
  const regenerate = canManage && area === "operator" && contract?.status !== "accepted"
    ? <form action={regenerateSaleContract} className="mt-2"><input type="hidden" name="sale_id" value={saleId} /><input type="hidden" name="application_id" value={applicationId} /><PendingSubmit className="button-secondary">{contract ? "Gerar de novo com o modelo atual" : "Gerar contrato"}</PendingSubmit></form>
    : null;
  return <section className="detail-card">
    <h2><FileSignature size={15} className="mr-1 inline" />Contrato do cliente</h2>
    {!contract ? <>
      <p className="status-explainer">Nenhum contrato gerado. {area === "operator" ? "Cadastre o modelo em Configurações → Contrato do cliente e use “Gerar contrato”; vendas novas recebem o contrato automaticamente." : "A CredMaisPay ainda não gerou o contrato desta venda."}</p>
      {regenerate}
    </> : <>
      <p className="status-explainer">
        {contract.status === "accepted"
          ? <>Aceito em {formatDateTime(contract.accepted_at!)} por <strong>{contract.accepted_name}</strong>{area === "operator" && contract.accepted_ip ? ` · IP ${contract.accepted_ip}` : ""}.</>
          : contract.status === "cancelled" ? "Cancelado junto com a venda." : "Aguardando aceite do cliente pelo link do cliente (portal)."}
      </p>
      <details className="mt-2"><summary className="cursor-pointer text-[11px] font-semibold text-brand disclosure-button">Ver texto (versão {contract.template_version})</summary>
        <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-white p-3 text-[11px] leading-relaxed">{contract.body}</pre>
        <p className="mt-1 break-all text-[11px] text-muted">SHA-256 do texto: {contract.body_sha256}{area === "operator" && contract.accepted_user_agent ? ` · navegador: ${contract.accepted_user_agent}` : ""}</p>
        {contract.accepted_pdf_sha256 && <p className="mt-1 break-all text-[11px] text-muted">SHA-256 do PDF aceito: {contract.accepted_pdf_sha256}</p>}
        {contract.accepted_channel && <p className="mt-1 text-[11px] text-muted">Canal: {({ portal_link: "link do cliente", customer_session: "sessão do cliente", counter_verified: "balcão após verificação" } as Record<string, string>)[contract.accepted_channel] ?? "aceite registrado"}</p>}
      </details>
      <a className="button-secondary mt-2" href={`/api/contratos/${saleId}`}>Baixar contrato em PDF</a>
      {regenerate}
    </>}
  </section>;
}
