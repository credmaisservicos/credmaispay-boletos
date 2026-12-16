"use client";

import { useActionState } from "react";
import { registerStore } from "@/app/actions/store-registration";
import { AdminAlert, AdminPanel } from "@/components/operator/admin-ui";
import { AdminSubmit } from "@/components/operator/admin-form-controls";
import { OPERATOR_CREATE_STORE_SEGMENTS, STORE_SEGMENTS, type RegistrationKey, type RegistrationValues } from "@/lib/store/registration";

const FIELDS: { key: RegistrationKey; label: string; type?: string; required?: boolean; maxLength?: number; inputMode?: "numeric" | "decimal" | "tel" | "email"; placeholder?: string }[] = [
  { key: "name", label: "Nome fantasia", required: true, maxLength: 120 }, { key: "legal_name", label: "Razão social ou nome do titular", required: true, maxLength: 180 },
  { key: "cnpj", label: "CNPJ", inputMode: "numeric" }, { key: "owner_cpf", label: "CPF do titular", inputMode: "numeric" }, { key: "segment_other", label: "Descreva o segmento", maxLength: 80 },
  { key: "state_registration", label: "Inscrição estadual", maxLength: 30 }, { key: "opening_date", label: "Início das atividades", type: "date" }, { key: "monthly_revenue", label: "Faturamento mensal aproximado (R$)", inputMode: "decimal" },
  { key: "responsible_name", label: "Nome do responsável", required: true, maxLength: 120 }, { key: "responsible_cpf", label: "CPF do responsável", inputMode: "numeric" }, { key: "responsible_phone", label: "Celular do responsável", type: "tel", inputMode: "tel", required: true }, { key: "responsible_email", label: "E-mail de acesso", type: "email", inputMode: "email" },
  { key: "phone", label: "Telefone da loja", type: "tel", inputMode: "tel", required: true }, { key: "whatsapp", label: "WhatsApp", type: "tel", inputMode: "tel" }, { key: "email", label: "E-mail da loja", type: "email", inputMode: "email", required: true }, { key: "website", label: "Site ou Instagram", maxLength: 160 },
  { key: "postal_code", label: "CEP", inputMode: "numeric", required: true }, { key: "address_line", label: "Rua ou avenida", required: true, maxLength: 180 }, { key: "address_number", label: "Número", required: true, maxLength: 30 }, { key: "address_complement", label: "Complemento", maxLength: 100 }, { key: "neighborhood", label: "Bairro", required: true, maxLength: 100 }, { key: "city", label: "Cidade", required: true, maxLength: 100 }, { key: "state", label: "UF", required: true, maxLength: 2, placeholder: "SP" },
];

function Field({ item, values, errors }: { item: typeof FIELDS[number]; values: RegistrationValues; errors: Partial<Record<RegistrationKey, string>> }) {
  return <label className="osc-field"><span>{item.label}{item.required && <b aria-hidden="true"> *</b>}</span><input name={item.key} type={item.type ?? "text"} inputMode={item.inputMode} required={item.required} maxLength={item.maxLength} placeholder={item.placeholder} defaultValue={values[item.key] ?? ""} aria-invalid={errors[item.key] ? true : undefined} />{errors[item.key] && <small>{errors[item.key]}</small>}</label>;
}

export function OperatorStoreCreateForm() {
  const [state, action] = useActionState(registerStore, {});
  const values = state.values ?? {};
  const errors = state.fieldErrors ?? {};
  return <form action={action} className="osc-form">
    {state.message && <AdminAlert tone="danger">{state.message}</AdminAlert>}
    <AdminPanel title="Identificação da loja" description="Dados fiscais e comerciais para criar a unidade."><div className="osc-grid"><label className="osc-field"><span>Tipo de cadastro *</span><select name="person_type" defaultValue={values.person_type ?? "pj"}><option value="pj">Pessoa jurídica</option><option value="pf">Pessoa física</option></select></label><Field item={FIELDS[0]} values={values} errors={errors} /><Field item={FIELDS[1]} values={values} errors={errors} /><Field item={FIELDS[2]} values={values} errors={errors} /><Field item={FIELDS[3]} values={values} errors={errors} /><label className="osc-field"><span>Segmento *</span><select name="segment" defaultValue={values.segment ?? "otica"}><option value="">Selecione</option>{OPERATOR_CREATE_STORE_SEGMENTS.map(key => <option key={key} value={key}>{STORE_SEGMENTS[key]}</option>)}</select>{errors.segment && <small>{errors.segment}</small>}</label><Field item={FIELDS[4]} values={values} errors={errors} /><Field item={FIELDS[5]} values={values} errors={errors} /><Field item={FIELDS[6]} values={values} errors={errors} /><Field item={FIELDS[7]} values={values} errors={errors} /><label className="osc-field"><span>Identificador interno</span><input name="slug" maxLength={120} placeholder="Gerado pelo nome da loja" defaultValue={values.slug ?? ""} aria-invalid={errors.slug ? true : undefined} />{errors.slug && <small>{errors.slug}</small>}</label></div></AdminPanel>
    <AdminPanel title="Responsável e contato" description="O responsável recebe o convite para criar o acesso à loja."><div className="osc-grid">{FIELDS.slice(8, 16).map(item => <Field key={item.key} item={item} values={values} errors={errors} />)}</div></AdminPanel>
    <AdminPanel title="Endereço comercial" description="Endereço de referência da loja."><div className="osc-grid">{FIELDS.slice(16).map(item => <Field key={item.key} item={item} values={values} errors={errors} />)}</div></AdminPanel>
    <div className="osc-submit"><AdminSubmit className="is-primary" pendingLabel="Cadastrando…">Criar cadastro</AdminSubmit></div>
  </form>;
}
