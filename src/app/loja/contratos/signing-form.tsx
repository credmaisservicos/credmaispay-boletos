"use client";

import { useActionState } from "react";
import { confirmStoreTermsCodes, requestStoreTermsCodes } from "@/app/actions/store-terms-signing";

export function StoreTermsSigningForm({ offerId, existingChallenge, storeName }: { offerId: string; existingChallenge: string | null; storeName: string }) {
  const [request, sendCodes, sending] = useActionState(requestStoreTermsCodes, {});
  const [confirmation, sign, signing] = useActionState(confirmStoreTermsCodes, {});
  const challenge = request.challenge === undefined ? existingChallenge : request.challenge;
  return <section className="settings-card settings-signing" aria-labelledby="store-terms-confirm-heading">
    <header>
      <h2 id="store-terms-confirm-heading">Confirmar o aceite</h2>
      <p>{challenge ? "Confirme os códigos para registrar sua assinatura eletrônica." : "Leia o contrato e confirme que você representa a unidade."}</p>
    </header>
    {!challenge && <form action={sendCodes} className="decision-form">
      <input type="hidden" name="offer" value={offerId} />
      <label className="cancel-confirm"><input type="checkbox" name="authority" value="yes" required /> Declaro que tenho poderes para representar {storeName}. Li e aceito o contrato e seus anexos.</label>
      <div><button type="submit" className="button-primary" disabled={sending}>{sending ? "Enviando…" : "Pedir códigos por WhatsApp e e-mail"}</button></div>
    </form>}
    {request.message && <p role={request.success ? "status" : "alert"}>{request.message}</p>}
    {challenge && <form action={sign} className="decision-form">
      <input type="hidden" name="offer" value={offerId} />
      <input type="hidden" name="challenge" value={challenge} />
      <div className="settings-signing-codes">
      <div className="form-field"><label htmlFor="store-terms-phone-code">Código do WhatsApp</label>
        <input id="store-terms-phone-code" name="phone_code" type="text" inputMode="numeric" autoComplete="one-time-code" minLength={6} maxLength={6} pattern="[0-9]{6}" required />
      </div>
      <div className="form-field"><label htmlFor="store-terms-email-code">Código do e-mail</label>
        <input id="store-terms-email-code" name="email_code" type="text" inputMode="numeric" autoComplete="off" minLength={6} maxLength={6} pattern="[0-9]{6}" required />
      </div>
      </div>
      {confirmation.message && <p className="form-error" role="alert">{confirmation.message}</p>}
      <div><button type="submit" className="button-primary" disabled={signing}>{signing ? "Confirmando…" : "Assinar contrato"}</button></div>
    </form>}
    {challenge && <form action={sendCodes} className="mt-3">
      <input type="hidden" name="offer" value={offerId} />
      <input type="hidden" name="intent" value="status" />
      <button type="submit" className="button-secondary" disabled={sending || signing}>{sending ? "Consultando…" : "Consultar disponibilidade de novos códigos"}</button>
    </form>}
  </section>;
}
