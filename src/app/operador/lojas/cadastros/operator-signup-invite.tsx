"use client";

import { useActionState, useState } from "react";
import { Check, Copy, Link2, MessageCircle } from "lucide-react";
import { createStoreSignupInvite, type InviteState } from "@/app/actions/store-signup";
import { AdminAlert, AdminPanel } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { STORE_SEGMENTS, STORE_SIGNUP_TARGETED_SEGMENTS } from "@/lib/store/registration";

export function OperatorSignupInvite({ stores, matrix }: { stores: { id: string; name: string }[]; matrix?: { id: string; name: string } }) {
  const [kind, setKind] = useState(matrix ? "branch" : "standard");
  const [state, action] = useActionState<InviteState, FormData>(createStoreSignupInvite, {});
  const [copied, setCopied] = useState(false);
  const selectedKind = matrix ? "branch" : kind;
  async function copyLink() {
    if (!state.link) return;
    await navigator.clipboard.writeText(state.link);
    setCopied(true);
  }
  return <div className="osi-root">
    <form action={action} className="osi-form">
      {matrix ? <><input type="hidden" name="kind" value="branch" /><input type="hidden" name="parent_store_id" value={matrix.id} /><p><strong>Matriz:</strong> {matrix.name}</p></> : <label>Tipo de convite<select name="kind" value={kind} onChange={event => setKind(event.target.value)}><option value="standard">Cadastro de ótica</option>{STORE_SIGNUP_TARGETED_SEGMENTS.map(segment => <option key={segment} value={segment}>{STORE_SEGMENTS[segment]}</option>)}<option value="branch">Filial de uma rede</option><option value="commerce">Comércio variado sem taxas da loja</option></select></label>}
      <div className="osi-fields"><label>Nome para identificar<input name="label" maxLength={120} placeholder="Nome da loja" /></label><label>Validade<select name="days" defaultValue="7"><option value="1">1 dia</option><option value="3">3 dias</option><option value="7">7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option></select></label></div>
      {selectedKind !== "standard" && <label>E-mail do responsável<input name="target_email" type="email" maxLength={254} required={selectedKind === "branch"} placeholder="nome@empresa.com.br" /></label>}
      {!matrix && selectedKind === "branch" && <label>Loja principal<select name="parent_store_id" required defaultValue=""><option value="">Selecione a matriz</option>{stores.map(store => <option key={store.id} value={store.id}>{store.name}</option>)}</select></label>}
      {selectedKind === "branch" && <p className="osi-note">A filial tem acesso e clientes próprios. Os repasses usam a conta da matriz.</p>}
      {selectedKind === "commerce" && <p className="osi-note">Este convite configura comissão, mensalidade e taxa de adesão da loja em R$ 0,00.</p>}
      <AdminSubmit className="is-primary" pendingLabel="Criando convite…"><Link2 size={15} aria-hidden="true" /> {selectedKind === "branch" ? "Enviar convite da filial" : "Gerar link"}</AdminSubmit>
      {state.error && <AdminAlert tone="danger">{state.error}</AdminAlert>}
    </form>
    {state.link && <AdminPanel title={`Link criado${state.label ? ` · ${state.label}` : ""}`} description={`Uso único${state.targetEmail ? ` · destinatário ${state.targetEmail}` : ""}`}>
      {state.targetEmail && <AdminAlert tone={state.emailAccepted ? "success" : "warning"}>{state.emailAccepted ? "O serviço de e-mail aceitou o envio; isso não confirma a entrega." : "O envio não foi confirmado. Copie o link e compartilhe por outro canal."}</AdminAlert>}
      <code className="osi-link">{state.link}</code><div className="osi-actions"><button type="button" className="a2-button is-secondary" onClick={copyLink}>{copied ? <Check size={15} /> : <Copy size={15} />} {copied ? "Copiado" : "Copiar link"}</button><a className="a2-button is-secondary" href={`https://wa.me/?text=${encodeURIComponent(`Olá! Segue o link para cadastrar sua loja no crediário CredCompras: ${state.link}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} /> WhatsApp</a></div>
    </AdminPanel>}
  </div>;
}
