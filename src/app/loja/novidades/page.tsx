import Link from "next/link";
import { PageHeader } from "@/components/chronicle/page-header";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";

export default async function StoreResourcesPage() {
  const { membership } = await requireStore();
  return <div className="chronicle-page">
    <PageHeader title="Recursos do painel" description="Encontre ferramentas, guias e comunicados para a loja."
      actions={<Link className="chronicle-button" data-primary href="/loja/modulos">Ver todos os módulos</Link>} />
    <section className="chronicle-widget" aria-labelledby="resource-guides">
      <div className="chronicle-widget-header"><h2 id="resource-guides">Guias do painel</h2></div>
      <div className="chronicle-header-actions">
        <Link className="chronicle-button" href="/loja/tutorial/visao-geral">Visão geral</Link>
        <Link className="chronicle-button" href="/loja/tutorial">Guias por tarefa</Link>
        <Link className="chronicle-button" href="/loja/ajuda">Central de ajuda</Link>
        {storeCan(membership, "suporte_editar") && <Link className="chronicle-button" href="/loja/suporte?novo=1#novo">Enviar sugestão</Link>}
      </div>
    </section>
    <section className="chronicle-widget" aria-labelledby="resource-updates">
      <div className="chronicle-widget-header"><h2 id="resource-updates">Avisos da CredMaisPay</h2><Link className="chronicle-button" href="/loja/comunicados">Ler comunicados</Link></div>
      <p>Campanhas, horários e mudanças no crediário.</p>
    </section>
  </div>;
}
