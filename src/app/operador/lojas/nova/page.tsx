import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { requireOperatorPermission } from "@/lib/operator/context";

export default async function NewStorePage() {
  await requireOperatorPermission("admin");
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Gestão de lojas</p><h1>Cadastrar loja</h1><p>Cadastro completo: identificação, responsável, contatos e endereço. Depois você convida os usuários.</p></div>
      <Link href="/operador/lojas" className="button-secondary"><ArrowLeft size={14} /> Voltar às lojas</Link></div>
    <StoreRegistrationForm mode="create" />
  </div>;
}
