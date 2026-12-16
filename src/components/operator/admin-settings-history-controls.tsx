"use client";

import { useSearchParams } from "next/navigation";
import { useRef, type ReactNode } from "react";

export function AdminConfirmFormButton({ children, confirmation }: { children: ReactNode; confirmation: string }) {
  const ref = useRef<HTMLButtonElement>(null);
  return <button ref={ref} type="button" className="a2-button is-secondary" onClick={() => {
    if (window.confirm(confirmation)) ref.current?.form?.requestSubmit();
  }}>{children}</button>;
}

export function AdminUndoFlash() {
  const params = useSearchParams();
  if (params.get("desfeito")) return <p className="a2-alert is-success" role="status">A configuração anterior foi restaurada.</p>;
  if (params.get("erro") === "desfazer") return <p className="a2-alert is-danger" role="alert">Não foi possível restaurar. Atualize a tela e tente novamente.</p>;
  return null;
}
