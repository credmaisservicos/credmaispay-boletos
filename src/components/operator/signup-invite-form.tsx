"use client";

import { useActionState, useState } from "react";
import { Link2, MessageCircle } from "lucide-react";
import { createStoreSignupInvite, type InviteState } from "@/app/actions/store-signup";
import { CopyButton } from "@/components/copy-button";
import { AUTOMOTIVE_STORE_SEGMENTS, STORE_SEGMENTS } from "@/lib/store/registration";

/** Generates a single-use signup link; the link is shown only here, right after it is created. */
export function SignupInviteForm({ stores, matrix }: { stores: { id: string; name: string }[]; matrix?: { id: string; name: string } }) {
  const [selectedKind, setKind] = useState("standard");
  const kind = matrix ? "branch" : selectedKind;
  const [state, action, pending] = useActionState<InviteState, FormData>(createStoreSignupInvite, {});
  const message = state.link ? `Olá! Segue o link para cadastrar sua loja no crediário CredMaisPay: ${state.link}` : "";
  return <div className="grid gap-3">
    <form action={action} className="decision-form">
      {matrix ? <>
        <input type="hidden" name="kind" value="branch" />
        <input type="hidden" name="parent_store_id" value={matrix.id} />
        <p><strong>Matriz</strong> · {matrix.name}</p>
      </> : <div className="form-field"><label htmlFor="invite-kind">Tipo de convite</label>
        <select id="invite-kind" name="kind" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="standard">Cadastro de ótica</option>
          <option value="celulares">{STORE_SEGMENTS.celulares}</option>
          {AUTOMOTIVE_STORE_SEGMENTS.map(segment => <option key={segment} value={segment}>{STORE_SEGMENTS[segment]}</option>)}
          <option value="branch">Filial de uma ótica</option><option value="commerce">Comércio variado · sem taxas da loja</option>
        </select></div>}
      <div className="rates-grid">
        <div className="form-field"><label htmlFor="invite-label">Nome do convite</label><input id="invite-label" name="label" maxLength={120} placeholder="Nome da loja" /></div>
        <div className="form-field"><label htmlFor="invite-days">Validade</label>
          <select id="invite-days" name="days" defaultValue="7"><option value="1">1 dia</option><option value="3">3 dias</option><option value="7">7 dias</option><option value="15">15 dias</option><option value="30">30 dias</option></select></div>
      </div>
      {kind !== "standard" && <div className="form-field"><label htmlFor="invite-email">E-mail que receberá o convite{kind !== "branch" ? " (opcional)" : ""}</label><input id="invite-email" name="target_email" type="email" maxLength={254} required={kind === "branch"} placeholder="nome@empresa.com.br" /></div>}
      {!matrix && kind === "branch" && <div className="form-field"><label htmlFor="invite-parent-store">Ótica principal da rede</label><select id="invite-parent-store" name="parent_store_id" required defaultValue=""><option value="">Selecione a loja principal</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}</select></div>}
      {kind === "branch" && <p className="form-microcopy">A filial terá login e clientes próprios. As antecipações usam a chave Pix da matriz.</p>}
      {kind === "commerce" && <p className="info-banner">O convite libera cadastro de produtos de vários segmentos e fixa comissão, mensalidade e setup da loja em R$ 0,00. As regras e os juros do crediário dos clientes continuam os da plataforma.</p>}
      <div><button className="button-primary" type="submit" disabled={pending}><Link2 size={14} /> {pending ? "Criando convite…" : kind === "branch" ? "Enviar convite da filial" : "Gerar link de cadastro"}</button></div>
      {state.error && <p className="form-error" role="alert">{state.error}</p>}
    </form>
    {state.link && <div className="info-banner" role="status">
      <p><strong>Convite criado{state.label ? ` para ${state.label}` : ""}.</strong> O link aparece só agora e vale para um cadastro.</p>
      {state.targetEmail && <p>{state.emailAccepted ? `O serviço de e-mail aceitou o envio para ${state.targetEmail}; isso não confirma entrega na caixa de entrada.` : `O envio para ${state.targetEmail} não foi confirmado. Copie o link e envie por outro canal.`}</p>}
      <p className="break-all"><code>{state.link}</code></p>
      <div className="inline-actions mt-2">
        <CopyButton value={state.link} label="Copiar link" />
        <a className="button-secondary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Enviar pelo WhatsApp</a>
      </div>
    </div>}
  </div>;
}
