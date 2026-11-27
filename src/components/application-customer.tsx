import { useState, type ChangeEvent } from "react";
import { AlertCircle, CheckCircle2, LoaderCircle } from "lucide-react";
import { addDays } from "@/lib/ui/dates";
import { maskCep, maskCpf, maskPhone } from "@/lib/ui/masks";
import { fillAddressFromCep, UFS } from "@/lib/ui/cep";
import { customerFieldError, type CheckedField } from "@/lib/ui/field-checks";
import { BuyerCompanyFields } from "@/components/buyer-company-fields";

const EXPENSE_FIELDS: [string, string][] = [
  ["moradia", "Moradia (aluguel, condomínio, financiamento)"], ["alimentacao", "Alimentação"], ["servicos", "Água, luz, internet e telefone"], ["transporte", "Transporte"],
  ["saude", "Saúde"], ["educacao", "Educação"], ["pensao", "Pensão"], ["cartoes", "Cartões de crédito"], ["emprestimos", "Empréstimos e consignados"], ["outros", "Outras despesas fixas"],
];

const masked = (mask: (value: string) => string) => (event: ChangeEvent<HTMLInputElement>) => {
  event.currentTarget.value = mask(event.currentTarget.value);
};

export function ApplicationCustomer({ initialValues, today, buyerType, allowCompanyBuyer, resubmission, onBuyerTypeChange, onIncomeChange, onEdit, onAddressChange }: {
  initialValues: Record<string, string | undefined>;
  today: string;
  buyerType: string;
  allowCompanyBuyer: boolean;
  resubmission: boolean;
  onBuyerTypeChange: (type: string) => void;
  onIncomeChange: (income: string) => void;
  onEdit: () => void;
  onAddressChange: () => void;
}) {
  const company = buyerType === "company";
  const v = (key: string) => initialValues[key] ?? "";
  const [emailHint, setEmailHint] = useState("");
  // Inline checks of CPF, phone and CEP: shown after the first blur, then updated while typing.
  const [checks, setChecks] = useState<Partial<Record<CheckedField, string>>>({});
  const [cepLookup, setCepLookup] = useState<"" | "loading" | "found" | "missing">("");
  function checkField(field: HTMLInputElement, blurred: boolean) {
    const name = field.name as CheckedField;
    if (!blurred && checks[name] === undefined) return;
    const error = customerFieldError(name, field.value);
    field.setCustomValidity(error);
    setChecks((current) => current[name] === error ? current : { ...current, [name]: error });
  }
  const describedBy = (name: CheckedField, extra?: string) => [extra, `${name}-check`].filter(Boolean).join(" ");
  const ariaInvalid = (name: CheckedField) => checks[name] ? true : undefined;
  return <>
    <section className="form-panel">
      <div className="form-panel-heading"><span className="form-step">01</span><div><h2>{company ? "Empresa compradora e representante" : "Dados do cliente"}</h2><p>Use os dados que constam nos documentos apresentados.</p></div></div>
      <div className="form-grid">
        {allowCompanyBuyer && <>
          <div className="form-field form-field-wide"><label htmlFor="buyer-type">Tipo de comprador</label>
            <select id="buyer-type" name="buyer_type" value={buyerType} disabled={resubmission} onChange={event => onBuyerTypeChange(event.currentTarget.value)}>
              <option value="company">Empresa compradora</option><option value="individual">Pessoa física</option>
            </select>
            {resubmission && <input type="hidden" name="buyer_type" value={buyerType} />}
          </div>
          {company && <BuyerCompanyFields prefix="buyer-company" values={initialValues} readOnly={resubmission} />}
        </>}
        <div className="form-field form-field-wide"><label htmlFor="full_name">{company ? "Nome completo do representante" : "Nome completo"}</label><input id="full_name" name="full_name" defaultValue={v("full_name")} required minLength={2} maxLength={180} autoComplete="name" /></div>
        <div className="form-field"><label htmlFor="cpf">{company ? "CPF do representante" : "CPF"}</label><input id="cpf" name="cpf" defaultValue={maskCpf(v("cpf"))} onChange={(event) => { event.currentTarget.value = maskCpf(event.currentTarget.value); event.currentTarget.setCustomValidity(""); checkField(event.currentTarget, false); }} onBlur={(event) => checkField(event.currentTarget, true)} required inputMode="numeric" autoComplete="off" placeholder="000.000.000-00" maxLength={14} aria-invalid={ariaInvalid("cpf")} aria-describedby={describedBy("cpf")} /><FieldCheck id="cpf-check" error={checks.cpf} ok="CPF válido" /></div>
        <div className="form-field"><label htmlFor="birth_date">Data de nascimento</label><input id="birth_date" name="birth_date" type="date" defaultValue={v("birth_date")} max={addDays(today, -18 * 365 - 4)} min="1900-01-01" required /></div>
        <div className="form-field"><label htmlFor="phone">Celular com DDD</label><input id="phone" name="phone" type="tel" defaultValue={maskPhone(v("phone"))} onChange={(event) => { event.currentTarget.setCustomValidity(""); masked(maskPhone)(event); checkField(event.currentTarget, false); }} onBlur={(event) => checkField(event.currentTarget, true)} required autoComplete="tel" placeholder="(00) 00000-0000" minLength={14} maxLength={15} aria-invalid={ariaInvalid("phone")} aria-describedby={describedBy("phone", "phone-hint")} /><FieldCheck id="phone-check" error={checks.phone} ok="Celular válido" /><small id="phone-hint">Usado pela CredMaisPay para os lembretes de cobrança.</small></div>
        <div className="form-field"><label htmlFor="email">E-mail</label><input id="email" name="email" type="email" defaultValue={v("email")} required autoComplete="email" onBlur={(event) => setEmailHint(emailSuggestion(event.currentTarget.value))} />{emailHint && <small className="field-warning">Quis dizer <button type="button" className="table-link" onClick={(event) => { const input = event.currentTarget.form?.elements.namedItem("email"); if (input instanceof HTMLInputElement) input.value = emailHint; setEmailHint(""); onEdit(); }}>{emailHint}</button>?</small>}</div>
        {!company && <>
          <div className="form-field"><label htmlFor="occupation">Profissão</label><input id="occupation" name="occupation" defaultValue={v("occupation")} maxLength={120} autoComplete="organization-title" list="occupation-options" /><datalist id="occupation-options">{OCCUPATIONS.map((item) => <option key={item} value={item} />)}</datalist></div>
          <div className="form-field"><label htmlFor="monthly_income">Renda mensal (R$)</label><input id="monthly_income" name="monthly_income" type="text" placeholder="1.500,00" defaultValue={v("monthly_income")} onChange={(event) => onIncomeChange(event.target.value)} inputMode="decimal" /></div>
        </>}
      </div>
      {!company && <details className="form-field" open={Object.keys(initialValues).some((key) => key.startsWith("exp_"))}>
        <summary>Despesas mensais do cliente (opcional)</summary>
        <p className="status-explainer">O que o cliente declara pagar por mês. A análise usa o maior valor entre o declarado e o que aparece nos extratos de cada categoria, sem somar os dois. Deixe em branco o que não existe.</p>
        <div className="form-grid">
          {EXPENSE_FIELDS.map(([key, label]) => <div className="form-field" key={key}><label htmlFor={`exp_${key}`}>{label} (R$)</label><input id={`exp_${key}`} name={`exp_${key}`} type="text" inputMode="decimal" defaultValue={initialValues[`exp_${key}`] ?? ""} /></div>)}
        </div>
      </details>}
    </section>

    <section className="form-panel">
      <div className="form-panel-heading"><span className="form-step">02</span><div><h2>{company ? "Endereço do representante" : "Endereço"}</h2><p>Informe o endereço atual.</p></div></div>
      <div className="form-grid form-grid-address">
        <div className="form-field"><label htmlFor="postal_code">CEP</label><input id="postal_code" name="postal_code" defaultValue={maskCep(v("postal_code"))} onChange={(event) => {
          masked(maskCep)(event);
          const field = event.currentTarget, cep = field.value.replace(/\D/g, "");
          checkField(field, false);
          if (cep.length !== 8) { setCepLookup(""); return; }
          if (field.dataset.cepLookup !== cep) setCepLookup("loading");
          void fillAddressFromCep(field, { street: "address_line", neighborhood: "neighborhood", city: "city", state: "state" }).then((found) => {
            // A newer CEP typed meanwhile owns the hint.
            if (found !== null && field.value.replace(/\D/g, "") === cep) setCepLookup(found ? "found" : "missing");
            onAddressChange();
          });
        }} onBlur={(event) => checkField(event.currentTarget, true)} required inputMode="numeric" autoComplete="postal-code" placeholder="00000-000" minLength={9} maxLength={9} aria-invalid={ariaInvalid("postal_code")} aria-describedby={describedBy("postal_code")} aria-busy={cepLookup === "loading" || undefined} />
          {cepLookup === "loading" && !checks.postal_code
            ? <small id="postal_code-check" className="field-check" aria-live="polite"><LoaderCircle size={13} className="spin" aria-hidden /> Buscando o endereço…</small>
            : <FieldCheck id="postal_code-check" error={checks.postal_code ?? (cepLookup ? "" : undefined)} ok={cepLookup === "found" ? "CEP encontrado. Confira o endereço." : "CEP válido"} hint={cepLookup === "missing" ? "Não achamos este CEP na consulta. Preencha o endereço." : undefined} />}</div>
        <div className="form-field"><label htmlFor="address_line">Rua ou avenida</label><input id="address_line" name="address_line" defaultValue={v("address_line")} required maxLength={180} autoComplete="address-line1" /></div>
        <div className="form-field"><label htmlFor="address_number">Número</label><input id="address_number" name="address_number" defaultValue={v("address_number")} required maxLength={30} /></div>
        <div className="form-field"><label htmlFor="address_complement">Complemento</label><input id="address_complement" name="address_complement" defaultValue={v("address_complement")} maxLength={100} autoComplete="address-line2" /></div>
        <div className="form-field"><label htmlFor="neighborhood">Bairro</label><input id="neighborhood" name="neighborhood" defaultValue={v("neighborhood")} required maxLength={100} /></div>
        <div className="form-field"><label htmlFor="city">Cidade</label><input id="city" name="city" defaultValue={v("city")} required maxLength={100} autoComplete="address-level2" /></div>
        <div className="form-field"><label htmlFor="state">UF</label><select id="state" name="state" defaultValue={v("state")} required autoComplete="address-level1"><option value="">UF</option>{UFS.map((uf) => <option key={uf}>{uf}</option>)}</select></div>
      </div>
    </section>
  </>;
}

const OCCUPATIONS = ["Assalariado(a) CLT", "Autônomo(a)", "Aposentado(a)", "Pensionista", "Servidor(a) público(a)", "Empresário(a)", "MEI", "Comerciante", "Vendedor(a)", "Motorista", "Professor(a)", "Enfermeiro(a)", "Pedreiro", "Eletricista", "Diarista", "Cozinheiro(a)", "Estudante", "Do lar"];
const EMAIL_DOMAINS = ["gmail.com", "hotmail.com", "outlook.com", "yahoo.com.br", "yahoo.com", "icloud.com", "live.com", "bol.com.br", "uol.com.br"];

/** Suggests the right domain for common typos (gmial.com → gmail.com). */
function emailSuggestion(value: string) {
  const [user, domain] = value.trim().toLowerCase().split("@");
  if (!user || !domain || EMAIL_DOMAINS.includes(domain)) return "";
  const distance = (a: string, b: string) => {
    const rows = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
    for (let j = 1; j <= b.length; j++) rows[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    return rows[a.length][b.length];
  };
  const best = EMAIL_DOMAINS.map((item) => ({ item, score: distance(domain, item) })).sort((a, b) => a.score - b.score)[0];
  return best && best.score > 0 && best.score <= 2 ? `${user}@${best.item}` : "";
}

/** Inline result of a field check (always rendered, so aria-describedby points to it): nothing before the first blur. */
function FieldCheck({ id, error, ok, hint }: { id: string; error?: string; ok: string; hint?: string }) {
  return <small id={id} className={`field-check${error ? " field-error" : hint ? " field-warning" : error === "" ? " is-ok" : ""}`} aria-live="polite">
    {error === undefined ? null : error ? <><AlertCircle size={13} aria-hidden /> {error}</> : hint ? hint : <><CheckCircle2 size={13} aria-hidden /> {ok}</>}
  </small>;
}
