import Link from "next/link";
import { requireStore } from "@/lib/store/context";

export default async function StoreResourcesPage() {
  await requireStore();

  return <div className="page-content ob-page">
    <header className="ob-hello">
      <div><h1>Recursos do painel</h1><p>Encontre uma ferramenta ou consulte o passo a passo das rotinas da loja.</p></div>
      <div className="ob-acts"><Link className="ob-btn is-dark" href="/loja/modulos">Ver todos os módulos</Link></div>
    </header>
    <section className="ob-card">
      <h2>Aprender a usar o painel</h2>
      <div className="inline-actions">
        <Link className="ob-btn" href="/loja/tutorial/visao-geral">Visão geral</Link>
        <Link className="ob-btn" href="/loja/tutorial">Guias por tarefa</Link>
        <Link className="ob-btn" href="/loja/ajuda">Central de ajuda</Link>
        <Link className="ob-btn" href="/loja/suporte#novo">Enviar sugestão</Link>
      </div>
    </section>
    <section className="ob-card">
      <h2>Avisos da CredMaisPay</h2>
      <p>Campanhas, horários e mudanças no crediário.</p>
      <Link className="ob-btn" href="/loja/comunicados">Ler comunicados</Link>
    </section>
  </div>;
}
