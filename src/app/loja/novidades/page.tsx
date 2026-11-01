import Link from "next/link";
import { Sparkles } from "lucide-react";
import { requireStore } from "@/lib/store/context";

const NEWS: { date: string; items: [string, string][] }[] = [
  { date: "Novembro de 2026", items: [
    ["Consulta rápida de CPF", "/loja/consulta"], ["Fichas online e cartaz com QR", "/loja/fichas"], ["Produtos e planos salvos", "/loja/produtos"],
    ["Recebíveis mês a mês", "/loja/recebiveis"], ["Saúde da carteira com indicadores", "/loja/relatorios"], ["Clientes para nova compra", "/loja/recompra"],
    ["Materiais de divulgação da CredMaisPay", "/loja/materiais"], ["Etiquetas de preço e simulador público", "/loja/etiquetas"], ["Mural da equipe", "/loja/mural"],
    ["Metas do mês por vendedor", "/loja/desempenho"], ["Avaliações dos clientes", "/loja/avaliacoes"], ["Notas e etiquetas na ficha do cliente", "/loja/clientes"],
  ] },
];

/** What changed in the store panel. */
export default async function StoreNewsPage() {
  await requireStore();
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Novidades</p><h1>O que mudou</h1><p>Novos recursos do painel da loja. Sugestões? Abra um chamado em Suporte com o assunto “Sugestão”.</p></div>
      <div className="inline-actions"><Link className="button-secondary" href="/loja/suporte#novo">Enviar sugestão</Link></div></div>
    {NEWS.map((group) => <section key={group.date} className="detail-card mb-3"><h2><Sparkles size={15} className="mr-1 inline" />{group.date}</h2>
      <ul className="news-list">{group.items.map(([label, href]) => <li key={href}><Link className="table-link" href={href}>{label}</Link></li>)}</ul></section>)}
  </div>;
}
