import { getPreviewRole, isPreviewMode } from "@/lib/preview/client";

const STORE_OPTIONS = [
  { key: "loja", role: "store_admin", label: "Responsável" },
  { key: "funcionario", role: "store_staff", label: "Funcionário" },
] as const;

/** Server component: renders only inside a local or production read-only demo session. */
export async function PreviewStrip({ area }: { area: "store" | "operator" }) {
  if (!await isPreviewMode()) return null;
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
