import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { AdminHeading, AdminPanel, AdminScreen } from "@/components/operator/admin-ui";
import { requireOperatorPermission } from "@/lib/operator/context";
import { STORE_SEGMENTS, OPERATOR_CREATE_STORE_SEGMENTS } from "@/lib/store/registration";
import { OperatorStoreCreateForm } from "./operator-store-create-form";
import "./operator-store-create.css";

export default async function NewStorePage() {
  await requireOperatorPermission("admin");
  return <AdminScreen>
    <AdminHeading eyebrow="Lojas" title="Cadastrar loja" description="Pesquise o CNPJ na lista de lojas antes de criar. Preencha os dados. A loja começa a operar depois da conferência e ativação." actions={<Link href="/operador/lojas" className="a2-button is-secondary"><ArrowLeft size={15} aria-hidden="true" /> Voltar às lojas</Link>} />
    <div className="osc-create-layout"><main><OperatorStoreCreateForm /></main><aside className="osc-create-aside">
      <AdminPanel title="Antes de começar" description="Tenha à mão os dados necessários para evitar correções depois."><ul className="osc-create-checklist"><li>Documento e razão social ou nome do titular.</li><li>Nome, CPF e celular do responsável.</li><li>Endereço e contatos da loja.</li><li>E-mail válido do responsável, para o convite de acesso.</li></ul></AdminPanel>
      <AdminPanel title="Segmentos disponíveis"><ul className="osc-create-segments">{OPERATOR_CREATE_STORE_SEGMENTS.map(key => <li key={key}><strong>{STORE_SEGMENTS[key]}</strong></li>)}</ul><p>Para outras categorias, use <Link href="/operador/lojas/cadastros?ver=links#novo-link">um link de cadastro</Link>.</p></AdminPanel>
      <AdminPanel title="Depois do cadastro"><p>Confira a conta de recebimento e envie o convite de acesso ao responsável. As cobranças começam conforme as condições cadastradas.</p></AdminPanel>
    </aside></div>
  </AdminScreen>;
}
