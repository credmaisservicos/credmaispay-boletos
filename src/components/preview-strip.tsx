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
    const sandbox = "Boletos, Pix e antecipações usam o sandbox do Asaas: nenhuma cobrança ou transferência é real.";
    // Store: a compact chip that opens the explanation (the wide band stays in the operator panel).
    if (area === "store") return <details className="preview-chip"><summary>Ambiente de teste</summary><div className="preview-chip-panel"><p>{sandbox}</p></div></details>;
    return <div className="preview-strip" role="status"><span><strong>AMBIENTE DE TESTE</strong> — {sandbox.charAt(0).toLowerCase() + sandbox.slice(1)}</span></div>;
  }
  const current = await getPreviewRole();
  if (area === "store") {
    const profile = STORE_OPTIONS.find((option) => option.role === current)?.label;
    return <details className="preview-chip">
      <summary>Demonstração{profile ? ` · ${profile}` : ""}</summary>
      <div className="preview-chip-panel">
        <p>Dados fictícios; gravações e operações financeiras desativadas.</p>
        <nav aria-label="Perfil da loja na pré-visualização">
          <span>Ver como:</span>
          {STORE_OPTIONS.map((option) => <a key={option.key} href={`/previa?papel=${option.key}`} aria-current={option.role === current ? "true" : undefined}>{option.label}</a>)}
        </nav>
        <a className="preview-chip-exit" href="/previa?sair=1">Sair da demonstração</a>
      </div>
    </details>;
  }
  return <div className="preview-strip">
    <span><strong>DEMONSTRAÇÃO</strong> — dados fictícios; gravações e operações financeiras desativadas.</span>
    <a href="/previa?sair=1">Sair da demonstração</a>
  </div>;
}
