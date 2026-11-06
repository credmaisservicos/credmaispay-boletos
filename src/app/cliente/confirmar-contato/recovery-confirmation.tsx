"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import { confirmCustomerContactRecovery, type ContactChangeState } from "@/app/actions/customer-contacts";

export function RecoveryContactConfirmation() {
  const [credentials, setCredentials] = useState<{ id: string; token: string } | null | undefined>(undefined);
  const [state, action, pending] = useActionState<ContactChangeState, FormData>(confirmCustomerContactRecovery, {});
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.slice(1));
    const id = params.get("id") ?? "", token = params.get("token") ?? "";
    const timer = window.setTimeout(() => {
      setCredentials(/^[0-9a-f-]{36}$/i.test(id) && /^[A-Za-z0-9_-]{43}$/.test(token) ? { id, token } : null);
      window.history.replaceState(null, "", window.location.pathname);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  if (state.complete) return <><p className="capp-toast is-good" role="status">{state.message}</p><Link className="capp-button" href="/cliente">Ir para meu acesso</Link></>;
  if (credentials === undefined) return <p className="capp-muted" role="status">Abrindo a confirmação…</p>;
  if (!credentials) return <><p className="capp-toast is-bad" role="alert">Link inválido. Abra o link completo recebido no novo contato ou procure o atendimento.</p><Link className="capp-button is-secondary" href="/cliente">Voltar ao acesso</Link></>;
  return <>
    <p className="capp-muted">Seu atendimento solicitou uma troca de contato. Ao confirmar, ela valerá em todas as lojas; os aparelhos, acessos por biometria e links antigos de carnê e pagamento serão desativados. Suas compras e contratos continuam disponíveis no app. Confira que este pedido é seu.</p>
    <form action={action} className="capp-form">
      <input type="hidden" name="change_id" value={credentials?.id ?? ""} /><input type="hidden" name="recovery_token" value={credentials?.token ?? ""} />
      <label htmlFor="recovery-code">Código recebido neste contato</label><input id="recovery-code" name="code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="one-time-code" required disabled={!credentials || pending} />
      <button className="capp-button" disabled={!credentials || pending} type="submit">{pending ? "Conferindo…" : "Confirmar meu novo contato"}</button>
      <button className="capp-button is-secondary" disabled={!credentials || pending} type="submit" name="operation" value="cancel" formNoValidate>Não pedi esta troca · cancelar</button>
      {state.message && <p className="capp-toast is-bad" role="alert">{state.message}</p>}
    </form>
    <p className="capp-muted">Abra o link completo recebido. Ele vale por 10 minutos, tem até cinco tentativas e não deve ser compartilhado. Se não reconhece o pedido, fale com o atendimento.</p>
    <Link className="capp-link-button" href="/cliente">Voltar ao acesso</Link>
  </>;
}
