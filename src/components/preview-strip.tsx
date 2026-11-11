import { getPreviewRole, isPreviewMode } from "@/lib/preview/client";
import { getBankConfig } from "@/lib/bank/asaas-api";

const STORE_OPTIONS = [
  { key: "loja", role: "store_admin", label: "Responsável" },
  { key: "funcionario", role: "store_staff", label: "Funcionário" },
] as const;

/** Server component: renders inside a read-only demo session, or warns that Asaas runs in its test (sandbox) account. */
export async function PreviewStrip({ area }: { area: "store" | "operator" }) {
  if (!await isPreviewMode()) {
    if (getBankConfig()?.environment !== "sandbox") return null;
    return <div className="preview-strip" role="status"><span><strong>AMBIENTE DE TESTE</strong> — boletos, Pix e antecipações usam o sandbox do Asaas: nenhuma cobrança ou transferência é real.</span></div>;
  }
  const current = await getPreviewRole();
  return <div className="preview-strip">
    <span><strong>DEMONSTRAÇÃO</strong> — dados fictícios; gravações e operações financeiras desativadas.</span>
    {area === "store" && <nav aria-label="Perfil da loja na pré-visualização">
      <span>Perfil:</span>
      {STORE_OPTIONS.map((option) => <a key={option.key} href={`/previa?papel=${option.key}`} aria-current={option.role === current ? "true" : undefined}>{option.label}</a>)}
    </nav>}
    <a href="/previa?sair=1">Sair da demonstração</a>
  </div>;
}
