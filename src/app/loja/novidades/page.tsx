import Link from "next/link";
import { ArrowRight } from "lucide-react";
import "../loja-mais.css";
import "./novidades.css";
import { requireStore } from "@/lib/store/context";
import { storeCan, type StoreCapability } from "@/lib/store/permissions";

type Item = { title: string; href: string; cap?: StoreCapability };
const GROUPS: { title: string; description: string; items: Item[] }[] = [
  { title: "Atendimento e vendas", description: "Do primeiro contato ao acompanhamento da proposta.", items: [
    { title: "Visão geral e tarefas", href: "/loja" }, { title: "Clientes e cadastro", href: "/loja/clientes", cap: "vender" }, { title: "Fichas recebidas pelo link", href: "/loja/fichas", cap: "vender" }, { title: "Solicitações e contratos", href: "/loja/solicitacoes", cap: "vender" }, { title: "Consultar CPF", href: "/loja/consulta", cap: "vender" }, { title: "Clientes para nova compra", href: "/loja/recompra", cap: "vender" }, { title: "Avaliações da loja", href: "/loja/avaliacoes" },
  ] },
  { title: "Financeiro e acompanhamento", description: "Filtros, extratos e detalhes para conferir os valores.", items: [
    { title: "Caixa diário", href: "/loja/caixa", cap: "financeiro" }, { title: "Antecipações e comprovantes", href: "/loja/repasses", cap: "financeiro" }, { title: "Consultas de crédito e saldo", href: "/loja/consultas", cap: "vender" }, { title: "Recargas e Pix", href: "/loja/consultas/recarga", cap: "financeiro" }, { title: "Histórico da loja", href: "/loja/historico" },
  ] },
  { title: "Divulgação e equipe", description: "Ferramentas para organizar a rotina e preparar materiais.", items: [
    { title: "Produtos salvos", href: "/loja/produtos", cap: "vender" }, { title: "Link e cartaz da loja", href: "/loja/divulgacao" }, { title: "Materiais de divulgação", href: "/loja/materiais" }, { title: "Etiquetas de preço", href: "/loja/etiquetas" }, { title: "Mural da equipe", href: "/loja/mural" }, { title: "Treinamento", href: "/loja/treinamento" },
  ] },
];
export default async function StoreNewsPage() {
  const { membership } = await requireStore();
  return <div className="page-content store-list-page store-complete store-news ob-page lm-page"><header className="ob-hello om-rise"><div><p>Painel · Conforme o seu perfil</p><h1>Recursos do painel</h1><p>Tudo o que o painel da loja faz, agrupado por rotina. Toque para abrir.</p></div><div className="ob-acts"><Link className="ob-btn" href="/loja/ajuda">Como funciona</Link><Link className="ob-btn is-dark" href="/loja/suporte#novo">Enviar sugestão</Link></div></header><div className="nv-groups om-stagger">{GROUPS.map((group, groupIndex) => {
    const items = group.items.filter(item => !item.cap || storeCan(membership, item.cap));
    return items.length ? <section key={group.title} className="ob-card nv-group"><div className="ob-head"><div><h2><span className="nv-num" aria-hidden>{groupIndex + 1}</span>{group.title}</h2><p>{group.description}</p></div><span className="ob-label">{items.length}</span></div><ul className="nv-tiles">{items.map(item => <li key={item.href}><Link className="nv-tile om-lift" href={item.href}><span>{item.title}</span><ArrowRight size={16} aria-hidden /></Link></li>)}</ul></section> : null;
  })}</div>
    <section className="ob-card nv-tour om-rise"><div className="ob-head"><div><h2>Quer o passo a passo?</h2><p>O tutorial explica cada tela, quem pode usar e os cuidados de cada tarefa.</p></div></div><div className="ob-acts"><Link className="ob-btn is-dark" href="/loja/tutorial">Abrir tutorial</Link><Link className="ob-btn" href="/loja/tutorial/visao-geral">Visão geral do painel</Link></div></section>
  </div>;
}
