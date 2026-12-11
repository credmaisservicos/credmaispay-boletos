import { SettingsHeading } from "@/components/chronicle/page-header";
import { redirect } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import { contestStorePixChange, requestStorePixChange } from "@/app/actions/store-pix-change";
import { PendingSubmit } from "@/components/pending-submit";
import { ErrorNote } from "@/components/ui";
import { requireStoreCan } from "@/lib/store/context";
import { PIX_KEY_TYPES } from "@/lib/store/registration";
import { PIX_CHANGE_STATUS } from "@/lib/store/pix-change";
import { formatDateTime } from "@/lib/ui/labels";

const status = z.object({
  parent_required: z.boolean(), has_account: z.boolean(), id: z.uuid().nullable(), status: z.string().nullable(),
  key_type: z.string().nullable(), requested_mask: z.string().nullable(), hold_until: z.string().nullable(),
});
const responses: Record<string, string> = {
  requested: "Pedido enviado ao financeiro. A conta atual continua ativa durante a conferência.",
  contested: "Pedido interrompido. A conta atual continua ativa.",
  owner_mismatch: "A chave de documento deve pertencer ao titular cadastrado.",
  missing_account: "O cadastro da primeira conta de recebimento ainda está pendente.",
  missing_identity: "Confira o CPF ou CNPJ do titular com o atendimento.",
  missing_contacts: "Confira o e-mail e o telefone do responsável no cadastro antes de solicitar a troca.",
  invalid_key: "Confira o tipo, a chave e a confirmação do pedido.",
  pending_exists: "Já existe uma troca em andamento.",
  unchanged: "Esta chave já é a conta de recebimento atual.",
  unavailable: "Não foi possível registrar o pedido. Atualize e confira a situação.",
};

export default async function StorePixChangePage({ searchParams }: { searchParams: Promise<{ resultado?: string }> }) {
  const { client, membership, storeId } = await requireStoreCan("repasses_ler");
  if (membership.role !== "store_admin") redirect("/loja/repasses");
  const [{ data, error }, destination, params] = await Promise.all([
    client.rpc("store_pix_change_status", {}),
    client.rpc("store_payout_account", { p_store_id: storeId }).maybeSingle<{ payout_method: string | null; payout_destination: string | null }>(),
    searchParams,
  ]);
  const state = status.safeParse(data);
  const result = params.resultado && Object.hasOwn(responses, params.resultado) ? responses[params.resultado] : null;
  const current = state.data;
  const pending = current?.id && current.status && !["contested", "activated"].includes(current.status);

  return <div className="settings-stack">
    <SettingsHeading title="Conta Pix de recebimento" description="Solicite a troca da chave usada nas antecipações da loja." />
    {result && <div className={["requested", "contested", "unchanged"].includes(params.resultado ?? "") ? "info-banner" : "form-error"} role="status">{result}</div>}
    <section className="settings-card" aria-labelledby="payout-destination-heading">
      <h2 id="payout-destination-heading">Destino atual</h2>
      {error || !current ? <ErrorNote retry>Não foi possível consultar a conta de recebimento.</ErrorNote>
        : current.parent_required ? <p>Esta unidade recebe pela conta da matriz. O responsável pode pedir a troca com a matriz selecionada.</p>
          : !current.has_account ? <p>{responses.missing_account} <Link className="row-subtle-link" href="/loja/suporte?novo=1#novo">Falar com o suporte</Link></p>
            : destination.error || !destination.data?.payout_destination ? <ErrorNote retry>Não foi possível consultar o destino atual.</ErrorNote>
              : <p>{destination.data.payout_method === "pix" ? "Chave Pix da unidade" : "Conta de recebimento cadastrada"} · {destination.data.payout_destination}</p>}
      <p><Link className="row-subtle-link" href="/loja/repasses">Ver histórico de recebimentos</Link></p>
    </section>
    {!error && current?.has_account && !current.parent_required && <section className="settings-card">
      {current.status && <><h2>{PIX_CHANGE_STATUS[current.status] ?? "Pedido em conferência"}</h2>
        <p>Chave solicitada {PIX_KEY_TYPES[current.key_type ?? ""] ?? current.key_type} {current.requested_mask}.</p>
        {current.hold_until && <p>O prazo mínimo de contestação termina em {formatDateTime(current.hold_until)}.</p>}
      </>}
      {pending ? <form action={contestStorePixChange} className="decision-form">
        <p>A conta atual continua ativa até a conclusão da troca.</p>
        <input type="hidden" name="id" value={current.id ?? ""} />
        <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required />Confirmo que quero interromper este pedido.</label>
        <PendingSubmit className="button-secondary" pendingLabel="Registrando…">Contestar ou cancelar pedido</PendingSubmit>
      </form> : <form action={requestStorePixChange} className="decision-form">
        <h2>Pedir troca da chave Pix</h2>
        <p>Use uma chave do titular cadastrado. Após dois avais, o responsável recebe os avisos por e-mail e WhatsApp e pode contestar por pelo menos 24 horas.</p>
        <label>Tipo de chave<select name="pix_key_type" required defaultValue=""><option value="" disabled>Selecione</option>
          {Object.entries(PIX_KEY_TYPES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select></label>
        <label>Nova chave Pix<input name="pix_key" required maxLength={140} autoComplete="off" /></label>
        <label className="cancel-confirm"><input type="checkbox" name="confirm" value="yes" required />Confirmo que a chave pertence ao titular cadastrado.</label>
        <PendingSubmit className="button-primary" pendingLabel="Solicitando…">Solicitar troca</PendingSubmit>
      </form>}
    </section>}
  </div>;
}
