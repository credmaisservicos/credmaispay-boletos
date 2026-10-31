import { getPreviewRole, isPreviewMode } from "@/lib/preview/client";

const STORE_OPTIONS = [
  { key: "loja", role: "store_admin", label: "Responsável" },
  { key: "funcionario", role: "store_staff", label: "Funcionário" },
] as const;

/** Server component: renders nothing outside the local preview. Never links across panels. */
export async function PreviewStrip({ area }: { area: "store" | "operator" }) {
  if (!isPreviewMode()) return null;
  const current = await getPreviewRole();
  return <div className="preview-strip">
    <span>Pré-visualização local com dados fictícios. Nada é salvo; envios e gravações retornam erro.</span>
    {area === "store" && <nav aria-label="Perfil da loja na pré-visualização">
      <span>Perfil:</span>
      {STORE_OPTIONS.map((option) => <a key={option.key} href={`/previa?papel=${option.key}`} aria-current={option.role === current ? "true" : undefined}>{option.label}</a>)}
    </nav>}
  </div>;
}
