import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { requireStore } from "@/lib/store/context";
import { storeCan, type StoreCapability } from "@/lib/store/permissions";

type Item = { title: string; href: string; cap?: StoreCapability };
const GROUPS: { title: string; description: string; items: Item[] }[] = [
  { title: "Atendimento e vendas", description: "Do primeiro contato ao acompanhamento da proposta.", items: [
    { title: "Visão geral e tarefas", href: "/loja" }, { title: "Clientes e cadastro", href: "/loja/clientes", cap: "vender" }, { title: "Fichas recebidas pelo link", href: "/loja/fichas", cap: "vender" }, { title: "Solicitações e contratos", href: "/loja/solicitacoes", cap: "vender" }, { title: "Consultar CPF", href: "/loja/consulta", cap: "vender" }, { title: "Clientes para nova compra", href: "/loja/recompra", cap: "vender" }, { title: "Avaliações da loja", href: "/loja/avaliacoes" },
  ] },
  { title: "Financeiro e acompanhamento", description: "Filtros, extratos e detalhes para conferir os valores.", items: [
    { title: "Caixa diário", href: "/loja/caixa", cap: "financeiro" }, { title: "Recebíveis por mês", href: "/loja/recebiveis", cap: "financeiro" }, { title: "Repasses e comprovantes", href: "/loja/repasses", cap: "financeiro" }, { title: "Consultas de crédito e saldo", href: "/loja/consultas", cap: "vender" }, { title: "Recargas e Pix", href: "/loja/consultas/recarga", cap: "financeiro" }, { title: "Histórico da loja", href: "/loja/historico" },
  ] },
  { title: "Divulgação e equipe", description: "Ferramentas para organizar a rotina e preparar materiais.", items: [
    { title: "Produtos salvos", href: "/loja/produtos", cap: "vender" }, { title: "Link e cartaz da loja", href: "/loja/divulgacao" }, { title: "Materiais de divulgação", href: "/loja/materiais" }, { title: "Etiquetas de preço", href: "/loja/etiquetas" }, { title: "Mural da equipe", href: "/loja/mural" }, { title: "Treinamento", href: "/loja/treinamento" },
  ] },
];
export default async function StoreNewsPage() {
  const { membership } = await requireStore();
  return <div className="page-content store-list-page store-complete store-news"><div className="page-heading"><div><p className="eyebrow">Novidades</p><h1>Recursos do painel</h1><p>Acesso às áreas organizadas por tarefa. As opções respeitam as permissões do seu perfil.</p></div><div className="inline-actions"><Link className="button-primary" href="/loja/suporte#novo">Enviar sugestão</Link><Link className="button-secondary" href="/loja/ajuda">Como funciona</Link></div></div>{GROUPS.map(group => {
    const items = group.items.filter(item => !item.cap || storeCan(membership, item.cap));
    return items.length ? <section key={group.title} className="detail-card complete-card"><h2>{group.title}</h2><p>{group.description}</p><div className="complete-link-grid">{items.map(item => <Link className="button-secondary" key={item.href} href={item.href}>{item.title}<ArrowRight size={16} aria-hidden /></Link>)}</div></section> : null;
  })}</div>;
}
