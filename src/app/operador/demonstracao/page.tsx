import { MessageCircle } from "lucide-react";
import { createDemoLink } from "@/app/actions/demo";
import { CopyButton } from "@/components/copy-button";
import { requireOperator } from "@/lib/operator/context";
import { DEMO_LINK_DAYS, demoTokenSecondsLeft } from "@/lib/preview/demo-link";
import { formatDateTime } from "@/lib/ui/labels";
import "./demonstracao.css";

const TILES = [["Início", "Vendas do mês, fichas e atalhos"], ["Nova ficha", "Ficha do cliente em passos"], ["Venda em uma tela", "Entrada, contrato e carnê"], ["Antecipações", "Valor da venda menos 5% em até 24 h"]];

/** Demo link for prospective stores: opens the store panel with simulated data, read-only. The link is signed and expires. */
export default async function DemoLinkPage({ searchParams }: { searchParams: Promise<{ link?: string; dias?: string; erro?: string }> }) {
  await requireOperator();
  const params = await searchParams;
  const left = demoTokenSecondsLeft(params.link);
  const host = process.env.STORE_HOST ?? "crediario.sejacredmais.com";
  const url = left ? `https://${host}/previa?link=${params.link}` : null;
  const message = url ? `Olá! Veja como funciona o crediário CredMaisPay para a sua loja. É uma demonstração com dados fictícios: ${url}` : "";
  const hoursLeft = Math.floor(left / 3600);
  const expires = url ? formatDateTime(new Date(Number(params.link?.split(".")[0]) * 1000).toISOString()) : null;

  return <div className="page-content ob-page dm-page">
    <header className="ob-hello">
      <div><p>Mande para uma loja interessada. O link abre o painel da loja com dados simulados. Nada pode ser salvo e nenhum dado real aparece.</p><h1>Link de demonstração</h1></div>
    </header>
    {params.erro && <div className="form-error" role="alert">Não foi possível gerar o link agora. Tente de novo; se continuar, avise o administrador.</div>}
    {params.link && !url && <div className="form-error" role="alert">Este link expirou ou é inválido. Gere um novo abaixo.</div>}

    <div className="dm-steps om-stagger">
      <section className="ob-card dm-step" aria-labelledby="dm-1">
        <div className="ob-head"><div><h2 id="dm-1"><span className="dm-num">1</span> Gerar o link</h2><p>Escolha por quanto tempo ele vale. Depois disso a loja não abre mais.</p></div></div>
        <form action={createDemoLink} className="dm-days">
          {DEMO_LINK_DAYS.map((days) => <button key={days} className={`ob-btn${days === 3 ? " is-dark" : ""}`} type="submit" name="days" value={days}>Válido por {days} dia{days > 1 ? "s" : ""}</button>)}
        </form>
        <p className="ob-quiet">Para revogar todos os links de uma vez, o administrador troca a chave da demonstração.</p>
      </section>

      <section className={`ob-card dm-step${url ? " dm-ready" : ""}`} aria-labelledby="dm-2">
        <div className="ob-head"><div><h2 id="dm-2"><span className="dm-num">2</span> Enviar para a loja</h2><p>{url ? `Vale até ${expires} (mais ${hoursLeft >= 24 ? `${Math.floor(hoursLeft / 24)} dia(s)` : `${Math.max(1, hoursLeft)} h`}).` : "O link aparece aqui depois de gerado."}</p></div>{url && <span className="ob-chip"><span className="om-live" aria-hidden="true" /> ativo</span>}</div>
        {url ? <>
          <label className="screen-reader-only" htmlFor="dm-url">Link de demonstração</label>
          <input id="dm-url" readOnly value={url} className="dm-url" />
          <div className="dm-acts">
            <CopyButton value={url} label="Copiar link" className="ob-btn is-dark" />
            <a className="ob-btn" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer"><MessageCircle size={15} aria-hidden="true" /> Enviar no WhatsApp</a>
            <a className="ob-btn" href={url} target="_blank" rel="noreferrer">Abrir para conferir</a>
          </div>
          <blockquote className="dm-msg">{message}</blockquote>
        </> : <div className="ob-ghost">Gere o link no passo 1 para copiar ou mandar pelo WhatsApp.</div>}
      </section>
    </div>

    <section className="ob-card" aria-labelledby="dm-3">
      <div className="ob-head"><div><h2 id="dm-3"><span className="dm-num">3</span> O que a loja vai ver</h2><p>O painel completo da loja, com dados fictícios e a faixa “Demonstração” no topo. Para sair, a loja toca em “Sair da demonstração”.</p></div></div>
      <ul className="dm-tiles">{TILES.map(([title, text]) => <li key={title}><span aria-hidden="true"><i /><i /><i /></span><b>{title}</b><small>{text}</small></li>)}</ul>
    </section>
  </div>;
}
