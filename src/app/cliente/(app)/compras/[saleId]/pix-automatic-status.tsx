const states: Record<string, { label: string; detail: string; tone?: "is-info" | "is-good" }> = {
  created: { label: "Aguardando confirmação", detail: "A autorização depende de confirmação do banco.", tone: "is-info" },
  active: { label: "Autorização ativa", detail: "O banco confirmou a autorização. Consulte a situação de cada parcela antes de pagar.", tone: "is-good" },
  refused: { label: "Autorização recusada", detail: "Os pagamentos já recebidos continuam registrados no histórico da compra." },
  cancelled: { label: "Autorização cancelada", detail: "Confira os pagamentos em aberto desta compra." },
  expired: { label: "Autorização vencida", detail: "Confira os pagamentos em aberto desta compra." },
};

export function PixAutomaticStatus({ status }: { status: unknown }) {
  if (typeof status !== "string" || !Object.hasOwn(states, status)) return null;
  const { label, detail, tone } = states[status];
  return <section className="capp-finance-feature" aria-labelledby="purchase-pix-automatic-title">
    <div className="capp-finance-feature-head">
      <h2 id="purchase-pix-automatic-title">Pix Automático</h2>
      <span className={tone ? `capp-pill ${tone}` : "capp-pill"}>{label}</span>
    </div>
    <p className="capp-muted">{detail}</p>
  </section>;
}
