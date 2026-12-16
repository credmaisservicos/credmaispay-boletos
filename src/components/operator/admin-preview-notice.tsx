import Link from "next/link";
import { getBankConfig } from "@/lib/bank/asaas-api";
import { getPreviewRole, isPreviewMode } from "@/lib/preview/client";

export async function AdminPreviewNotice() {
  if (!await isPreviewMode()) {
    if (getBankConfig()?.environment !== "sandbox") return null;
    return <aside className="a2-preview-notice" role="status"><strong>Ambiente de teste</strong><span>Boletos, Pix e antecipações usam o sandbox do Asaas.</span></aside>;
  }
  await getPreviewRole();
  return <aside className="a2-preview-notice" role="status"><strong>Demonstração</strong><span>Dados fictícios; gravações e operações financeiras estão desativadas.</span><Link href="/previa?sair=1">Sair</Link></aside>;
}
