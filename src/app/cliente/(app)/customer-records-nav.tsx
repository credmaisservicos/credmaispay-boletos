import Link from "next/link";

const views = {
  historico: { label: "Histórico", href: "/cliente/historico", description: "Acompanhe interesses de compra, pedidos e pós-venda em ordem de data." },
  pagos: { label: "Pagamentos realizados", href: "/cliente/pagamentos?status=pagos", description: "Consulte pagamentos confirmados e comprovantes em análise." },
  documentos: { label: "Documentos", href: "/cliente/documentos", description: "Baixe contratos, recibos e declarações." },
};

export function CustomerRecordsNav({ current }: { current: keyof typeof views }) {
  return <div className="capp-section">
    <nav className="capp-segments" aria-label="Registros da sua conta">
      {Object.entries(views).map(([key, view]) => <Link key={key} href={view.href} aria-current={key === current ? "page" : undefined}>{view.label}</Link>)}
    </nav>
    <p className="capp-muted">{views[current].description}</p>
  </div>;
}
