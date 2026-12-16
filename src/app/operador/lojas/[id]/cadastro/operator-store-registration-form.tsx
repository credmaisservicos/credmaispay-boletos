"use client";

import { useActionState } from "react";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { AdminAlert, AdminPanel } from "@/components/operator/admin-ui";
import { updateStoreRegistration } from "@/app/actions/store-registration";
import { STORE_SEGMENTS, type RegistrationKey, type RegistrationValues, type StoreRegistrationRow, registrationValues } from "@/lib/store/registration";

const FIELDS: { key: RegistrationKey; label: string; type?: string; inputMode?: "text" | "numeric" | "decimal" | "email" | "tel"; required?: boolean; maxLength?: number; placeholder?: string }[] = [
  { key: "name", label: "Nome da loja", required: true, maxLength: 120 },
  { key: "legal_name", label: "Razão social ou nome do titular", required: true, maxLength: 180 },
  { key: "cnpj", label: "CNPJ", inputMode: "numeric" },
  { key: "owner_cpf", label: "CPF do titular", inputMode: "numeric" },
  { key: "state_registration", label: "Inscrição estadual", maxLength: 30 },
  { key: "opening_date", label: "Início das atividades", type: "date" },
  { key: "monthly_revenue", label: "Faturamento mensal aproximado (R$)", inputMode: "decimal", placeholder: "Ex.: 50.000,00" },
  { key: "responsible_name", label: "Nome do responsável", required: true, maxLength: 120 },
  { key: "responsible_cpf", label: "CPF do responsável", inputMode: "numeric" },
  { key: "responsible_phone", label: "Celular do responsável", type: "tel", inputMode: "tel", required: true },
  { key: "responsible_email", label: "E-mail do responsável", type: "email", inputMode: "email", maxLength: 254 },
  { key: "phone", label: "Telefone da loja", type: "tel", inputMode: "tel", required: true },
  { key: "whatsapp", label: "WhatsApp", type: "tel", inputMode: "tel" },
  { key: "email", label: "E-mail da loja", type: "email", inputMode: "email", required: true, maxLength: 254 },
  { key: "website", label: "Site ou Instagram", maxLength: 160 },
  { key: "postal_code", label: "CEP", inputMode: "numeric", required: true },
  { key: "address_line", label: "Rua ou avenida", required: true, maxLength: 180 },
  { key: "address_number", label: "Número", required: true, maxLength: 30 },
  { key: "address_complement", label: "Complemento", maxLength: 100 },
  { key: "neighborhood", label: "Bairro", required: true, maxLength: 100 },
  { key: "city", label: "Cidade", required: true, maxLength: 100 },
  { key: "state", label: "UF", required: true, maxLength: 2, placeholder: "SP" },
];

function Field({ item, values, errors }: { item: typeof FIELDS[number]; values: RegistrationValues; errors: Partial<Record<RegistrationKey, string>> }) {
  return <label className="osr-field"><span>{item.label}{item.required && <b aria-hidden="true"> *</b>}</span><input name={item.key} type={item.type ?? "text"} inputMode={item.inputMode} required={item.required} maxLength={item.maxLength} placeholder={item.placeholder} defaultValue={values[item.key] ?? ""} aria-invalid={errors[item.key] ? true : undefined} />{errors[item.key] && <small>{errors[item.key]}</small>}</label>;
}

export function OperatorStoreRegistrationForm({ storeId, voltar, initial }: { storeId: string; voltar: string; initial: StoreRegistrationRow }) {
  const [state, action] = useActionState(updateStoreRegistration, {});
  const values = { ...registrationValues(initial), ...(state.values ?? {}) };
  const errors = state.fieldErrors ?? {};
  return <form action={action} className="osr-form">
    <input type="hidden" name="store_id" value={storeId} /><input type="hidden" name="voltar" value={voltar} />
    {state.message && <AdminAlert tone="danger">{state.message}</AdminAlert>}
    <AdminPanel title="Identificação da loja" description="Dados fiscais e comerciais usados no cadastro da unidade.">
      <div className="osr-grid"><label className="osr-field"><span>Tipo de cadastro *</span><select name="person_type" defaultValue={values.person_type ?? "pj"}><option value="pj">Pessoa jurídica</option><option value="pf">Pessoa física</option></select></label><Field item={FIELDS[0]} values={values} errors={errors} /><Field item={FIELDS[1]} values={values} errors={errors} /><Field item={FIELDS[2]} values={values} errors={errors} /><Field item={FIELDS[3]} values={values} errors={errors} /><label className="osr-field"><span>Segmento *</span><select name="segment" defaultValue={values.segment ?? ""}><option value="">Selecione</option>{Object.entries(STORE_SEGMENTS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select>{errors.segment && <small>{errors.segment}</small>}</label><Field item={{ key: "segment_other", label: "Outro segmento", maxLength: 80 }} values={values} errors={errors} /><Field item={FIELDS[4]} values={values} errors={errors} /><Field item={FIELDS[5]} values={values} errors={errors} /><Field item={FIELDS[6]} values={values} errors={errors} /><label className="osr-field"><span>Identificador interno</span><input name="slug" defaultValue={values.slug ?? ""} maxLength={120} /></label></div>
    </AdminPanel>
    <AdminPanel title="Responsável e contato" description="Canais usados pela equipe para falar com a loja e seu representante."><div className="osr-grid">{FIELDS.slice(7, 15).map(item => <Field key={item.key} item={item} values={values} errors={errors} />)}</div></AdminPanel>
    <AdminPanel title="Endereço comercial" description="Endereço de referência cadastrado para a loja."><div className="osr-grid">{FIELDS.slice(15).map(item => <Field key={item.key} item={item} values={values} errors={errors} />)}</div></AdminPanel>
    <div className="osr-submit"><AdminSubmit className="is-primary" pendingLabel="Salvando…">Salvar cadastro</AdminSubmit></div>
  </form>;
}
