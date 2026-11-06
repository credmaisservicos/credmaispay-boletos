"use client";

import Link from "next/link";
import { useTransition } from "react";
import { AlertCircle, RotateCw } from "lucide-react";

export default function SettingsError({ retry }: { error: unknown; retry: () => void }) {
  const [pending, start] = useTransition();
  return <section className="detail-card settings-load-error" role="alert">
    <AlertCircle size={25} aria-hidden="true" />
    <h1>Não foi possível carregar esta seção</h1>
    <p>Os valores atuais não puderam ser consultados. Para evitar alterações incorretas, a edição fica indisponível até os dados carregarem.</p>
    <div className="settings-error-actions">
      <button type="button" className="button-primary" disabled={pending} onClick={() => start(() => retry())}><RotateCw size={14} aria-hidden="true" />{pending ? "Tentando…" : "Tentar novamente"}</button>
      <Link className="button-secondary" href="/operador/fila">Voltar ao painel</Link>
    </div>
  </section>;
}
