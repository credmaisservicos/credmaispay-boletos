import { MessageCircle, Sparkles } from "lucide-react";
import { createDemoLink } from "@/app/actions/demo";
import { CopyButton } from "@/components/copy-button";
import { requireOperator } from "@/lib/operator/context";
import { DEMO_LINK_DAYS, demoTokenSecondsLeft } from "@/lib/preview/demo-link";
import { formatDateTime } from "@/lib/ui/labels";

/** Demo link for prospective stores: opens the store panel with simulated data, read-only. */
export default async function DemoLinkPage({ searchParams }: { searchParams: Promise<{ link?: string; dias?: string; erro?: string }> }) {
  await requireOperator();
  const params = await searchParams;
  const left = demoTokenSecondsLeft(params.link);
  const host = process.env.STORE_HOST ?? "crediario.sejacredmais.com";
  const url = left ? `https://${host}/previa?link=${params.link}` : null;
  const message = url ? `Olá! Veja como funciona o crediário CredMaisPay para a sua loja. É uma demonstração com dados fictícios: ${url}` : "";

  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Captação</p><h1>Link de demonstração</h1><p>Mande para uma loja interessada. O link abre o painel da loja com dados simulados: vendas, clientes, fichas, parcelas e antecipações fictícias. Nada pode ser salvo e nenhum dado real aparece.</p></div></div>
    {params.erro && <div className="form-error mb-4" role="alert">Não foi possível gerar o link agora.</div>}

    <div className="detail-main">
      <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step"><Sparkles size={15} /></span><div><h2>1. Gerar link</h2><p>Escolha por quanto tempo o link vale.</p></div></div>
        <form action={createDemoLink} className="inline-actions flex-wrap">
          {DEMO_LINK_DAYS.map((days) => <button key={days} className={days === 3 ? "button-primary" : "button-secondary"} type="submit" name="days" value={days}>Válido por {days} dia{days > 1 ? "s" : ""}</button>)}
        </form>
      </section>

      {url && <section className="detail-card">
        <div className="form-panel-heading"><span className="form-step">2</span><div><h2>Enviar para a loja</h2><p>Vale até {formatDateTime(new Date(Number(params.link?.split(".")[0]) * 1000).toISOString())}.</p></div></div>
        <input readOnly value={url} aria-label="Link de demonstração" className="w-full" />
        <div className="inline-actions mt-2 flex-wrap">
          <CopyButton value={url} label="Copiar link" className="button-primary" />
          <a className="button-secondary" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} /> Enviar no WhatsApp</a>
          <a className="button-secondary" href={url} target="_blank" rel="noreferrer">Abrir para conferir</a>
        </div>
        <p className="status-explainer">Quem abrir o link vê o painel da loja como um lojista veria, com a faixa “Demonstração” no topo. Para sair, basta tocar em “Sair da demonstração”.</p>
      </section>}
      <section className="detail-card demo-preview">
        <div className="form-panel-heading"><span className="form-step">{url ? 3 : 2}</span><div><h2>O que a loja vai ver</h2><p>O painel completo da loja, com dados fictícios e a faixa Demonstração no topo.</p></div></div>
        <ul className="demo-tiles">{[["Início", "Vendas do mês, fichas e atalhos"], ["Nova ficha", "Ficha do cliente em passos"], ["Venda em uma tela", "Entrada, contrato e carnê"], ["Antecipações", "Valor da venda menos 5% em até 24 h"]].map(([title, text]) => <li key={title}><span aria-hidden="true"><i /><i /><i /></span><b>{title}</b><small>{text}</small></li>)}</ul>
      </section>
    </div>
  </div>;
}
