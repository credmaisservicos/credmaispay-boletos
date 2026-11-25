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
  const storeHelp = <p className="capp-hint">Se o link ou o código venceu, <Link className="table-link action-control" href="/lojas">localize a loja onde comprou</Link> e peça uma nova recuperação de acesso.</p>;
  if (state.complete) return <><p className="capp-toast is-good" role="status">{state.message}</p><Link className="capp-button" href="/cliente">Ir para a tela de entrada</Link></>;
  if (credentials === undefined) return <p className="capp-muted" role="status">Abrindo a confirmação…</p>;
  if (!credentials) return <><p className="capp-toast is-bad" role="alert">Link inválido ou incompleto. Abra o link completo que chegou ao seu novo contato.</p>{storeHelp}<Link className="capp-button is-secondary" href="/cliente">Voltar à tela de entrada</Link></>;
  return <>
    <p className="capp-muted">Se você pediu a troca, digite o código que chegou ao novo contato. A troca vale para todas as lojas e desativa os acessos anteriores, inclusive biometria e links de carnê e pagamento.</p>
    <form action={action} className="capp-form">
      <input type="hidden" name="change_id" value={credentials?.id ?? ""} /><input type="hidden" name="recovery_token" value={credentials?.token ?? ""} />
      <label htmlFor="recovery-code">Código de 6 números</label><input id="recovery-code" name="code" inputMode="numeric" pattern="[0-9]{6}" minLength={6} maxLength={6} autoComplete="one-time-code" required disabled={!credentials || pending} />
      <button className="capp-button" disabled={!credentials || pending} type="submit">{pending ? "Conferindo…" : "Confirmar meu novo contato"}</button>
      {state.message && <p className="capp-toast is-bad" role="alert">{state.message}</p>}
      <div className="capp-recovery-cancel"><p className="capp-hint">Se você não solicitou a troca de contato, cancele este pedido.</p>
        <button className="capp-button is-secondary" disabled={!credentials || pending} type="submit" name="operation" value="cancel" formNoValidate>Não pedi a troca. Cancelar pedido</button>
      </div>
    </form>
    <p className="capp-muted">O link vale por 10 minutos e permite até cinco tentativas. Não compartilhe o link nem o código.</p>
    {storeHelp}
    <Link className="table-link action-control" href="/cliente">Voltar à tela de entrada</Link>
  </>;
}
