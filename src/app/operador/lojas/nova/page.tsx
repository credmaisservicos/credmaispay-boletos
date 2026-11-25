import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { requireOperatorPermission } from "@/lib/operator/context";
import "./nova.css";

/** Assistant for a new store: the full registration form with what to have at hand and what comes next beside it. */
export default async function NewStorePage() {
  await requireOperatorPermission("admin");
  return <div className="page-content ob-page nv-page">
    <header className="ob-hello task-workspace">
      <div><p>Lojas</p><h1>Cadastrar loja</h1></div>
      <div className="ob-acts"><Link href="/operador/lojas" className="ob-btn"><ArrowLeft size={14} aria-hidden="true" /> Voltar às lojas</Link></div>
    </header>
    <div className="task-workspace">
      <div className="task-split">
        <div className="nv-main"><StoreRegistrationForm mode="create" /></div>
        <aside className="nv-side" aria-label="Antes e depois do cadastro">
          <details className="ob-card"><summary className="disclosure-button">Tenha em mãos</summary>
            <ol className="nv-steps">
              <li><b>1</b><span>CNPJ (ou CPF do titular) e razão social</span></li>
              <li><b>2</b><span>Nome, CPF e celular do responsável</span></li>
              <li><b>3</b><span>E-mail do responsável: ele recebe o convite para criar a senha</span></li>
              <li><b>4</b><span>Endereço e contatos da loja</span></li>
              <li><b>5</b><span>Chave Pix da loja ou do titular, para as antecipações</span></li>
            </ol>
          </details>
          <details className="ob-card"><summary className="disclosure-button">O que conferir por segmento</summary>
            <dl className="nv-segments">
              <div><dt>Ótica</dt><dd>Catálogo de armações, lentes e acessórios. O pós-venda acompanha laboratório e retirada.</dd></div>
              <div><dt>Pneus</dt><dd>Catálogo por medida, índice e aplicação. A ficha B2B identifica a empresa compradora e quem pode assinar por ela.</dd></div>
              <div><dt>Oficina mecânica</dt><dd>Peças e serviços no catálogo, com descrição do trabalho no registro da venda.</dd></div>
            </dl>
          </details>
          <section className="ob-card">
            <h2>Depois de cadastrar</h2>
            <p className="ob-quiet">Convide os usuários da loja e confira a conta de recebimento na ficha. Sem conta de recebimento, as antecipações da loja falham.</p>
            <p className="ob-quiet">Prefere que a loja preencha sozinha? <Link href="/operador/lojas/cadastros?ver=links#novo-link">Gere um link de cadastro</Link> e analise o envio depois.</p>
          </section>
        </aside>
      </div>
    </div>
  </div>;
}
