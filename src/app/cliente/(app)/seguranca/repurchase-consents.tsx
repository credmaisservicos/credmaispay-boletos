import { PendingSubmit } from "@/components/pending-submit";
import { customerRepurchaseConsentSchema, REPURCHASE_CONSENT_ANCHOR, REPURCHASE_CONSENT_VERSION } from "@/lib/customer/repurchase-consent";
import { setCustomerRepurchaseConsent } from "./repurchase-actions";

const feedback: Record<string, string> = {
  granted: "Autorização registrada para esta unidade.",
  revoked: "Autorização retirada para esta unidade.",
  stale: "A autorização mudou. Confira a situação atual.",
  unavailable: "Essa opção está indisponível para a unidade.",
  invalid: "Confira a opção e tente novamente.",
  error: "Não foi possível confirmar sua escolha. Tente novamente.",
};

export function CustomerRepurchaseConsents({ data, outcome }: { data: unknown; outcome?: string }) {
  const result = customerRepurchaseConsentSchema.safeParse(data);
  const message = outcome && Object.hasOwn(feedback, outcome) ? feedback[outcome] : null;
  const success = outcome === "granted" || outcome === "revoked";
  return <section className="capp-card" id={REPURCHASE_CONSENT_ANCHOR} aria-labelledby="repurchase-consent-title">
    <div className="capp-card-head"><h3 id="repurchase-consent-title" className="flex-1 text-[length:var(--c-text-lg)] font-bold leading-tight">Convites das lojas</h3></div>
    <p className="capp-muted">Escolha se cada unidade pode enviar ofertas de nova compra pelo WhatsApp. Você pode retirar a autorização aqui a qualquer momento. Os avisos de cobrança têm suas próprias preferências.</p>
    {message && <p className={`capp-toast ${success ? "is-good" : "is-bad"}`} role={success ? "status" : "alert"}>{message}</p>}
    {!result.success ? <p className="capp-muted" role="status">Não foi possível carregar suas autorizações. Atualize a página para tentar novamente.</p>
      : result.data.length === 0 ? <p className="capp-muted">As unidades onde você tem compras aparecem aqui.</p>
      : <ul className="grid gap-4">{result.data.map(unit => <li className="capp-form" key={unit.store_id}>
        <strong>{unit.store_label}</strong>
        {unit.allowed || unit.available ? <form action={setCustomerRepurchaseConsent} className="capp-form">
          <input type="hidden" name="unidade" value={unit.store_id} />
          <input type="hidden" name="versao" value={REPURCHASE_CONSENT_VERSION} />
          <input type="hidden" name="revisao" value={unit.revision} />
          <input type="hidden" name="decisao" value={unit.allowed ? "revoke" : "grant"} />
          {unit.allowed ? <p className="capp-muted">Autorização registrada.</p> : <label className="flex items-start gap-2">
            <input type="checkbox" name="aceite" value="sim" required />
            <span>Autorizo {unit.store_label} a usar meu número cadastrado para me enviar convites de nova compra pelo WhatsApp.</span>
          </label>}
          <PendingSubmit className={`capp-button ${unit.allowed ? "is-secondary" : "is-primary"}`}>
            {unit.allowed ? "Retirar autorização" : "Autorizar convites"}
          </PendingSubmit>
        </form> : <p className="capp-muted">Autorização indisponível nesta unidade.</p>}
      </li>)}</ul>}
  </section>;
}
