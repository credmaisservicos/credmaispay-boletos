import "./ajuda.css";
import Link from "next/link";
import { Calculator, FileText, Megaphone, ScanSearch, Search } from "lucide-react";
import { HelpPage, type HelpSection } from "@/components/help-page";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents } from "@/lib/ui/labels";
import { findGuide, guideForPath, START_HERE } from "@/lib/store/tutorial";
import { EmptyGuide } from "@/components/store/empty-guide";
import { RestartTourButton } from "@/components/store/store-tour-launcher";
import { InstallApp } from "@/app/cliente/install-app";
import { helpGuidesForPath } from "@/lib/support-knowledge.mjs";

export default async function StoreHelpPage({ searchParams }: { searchParams: Promise<{ q?: string; tela?: string }> }) {
  const params = await searchParams;
  const term = String(params.q ?? "").trim().slice(0, 80);
  const guide = typeof params.tela === "string" ? guideForPath(params.tela.slice(0, 200)) : undefined;
  const { client, membership } = await requireStore(true);
  const relatedHelp = typeof params.tela === "string" ? helpGuidesForPath(params.tela.slice(0, 200), {
    finance: storeCan(membership, "financeiro"), sales: storeCan(membership, "vender"),
  }) : [];
  const canReadSupport = storeCan(membership, "suporte_ler");
  const newTicketHref = canReadSupport && storeCan(membership, "suporte_editar") ? "/loja/suporte?novo=1#novo" : undefined;
  const [{ data: settings, error: settingsError }, { data: storeFees, error: feesError }] = await Promise.all([
    client.from("platform_settings").select("commission_rate_bps, monthly_fee_cents, setup_fee_cents, trial_days, hours_start, hours_end, support_phone, support_email").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null; monthly_fee_cents: number | null }>(),
  ]);
  const ready = !settingsError && !feesError && Boolean(settings && storeFees);
  const commission = ready ? `${(Number(storeFees?.commission_rate_bps ?? settings!.commission_rate_bps) / 100).toFixed(2).replace(".", ",")}%` : null;
  const monthly = ready ? Number(storeFees?.monthly_fee_cents ?? settings!.monthly_fee_cents) : null;
  const sections: HelpSection[] = [
    { title: "Comece por aqui", items: [{ q: "Roteiro do primeiro dia", a: "Ative o acesso, confira a conta de recebimento e acompanhe sua primeira solicitação.", href: "/loja/tutorial/primeiro-dia", link: "Abrir roteiro" }] },
    { title: "Venda no crediário", items: [
      { q: "1. Simule", a: "Mostre as parcelas ao cliente antes de preencher a solicitação. A aprovação depende da análise.", href: "/loja/simulador", link: "Simular parcelas" },
      { q: "2. Envie a solicitação", a: "Confira os dados, RG/CNH, endereço, extratos de três meses e comprovante de renda. Você pode reunir meses no mesmo PDF.", href: "/loja/solicitacoes/nova", link: "Nova solicitação" },
      { q: "3. Aguarde a análise", a: `A equipe CredMaisPay toma a decisão. ${settings && !settingsError ? `Atendimento informado: das ${settings.hours_start}h às ${settings.hours_end}h.` : "Confira os horários no suporte."} Marque cliente aguardando somente quando ele estiver na loja.` },
      { q: "4. Conclua a venda", a: "Respeite a validade da aprovação e envie o link do contrato. Depois do aceite, registre a entrega e acompanhe a antecipação.", href: "/loja/solicitacoes", link: "Acompanhar solicitações" },
    ] },
    { title: "Dinheiro e condições da loja", items: [
      { q: "Quem cobra o cliente?", a: "A CredMaisPay cobra as parcelas. A loja não recebe parcelas no caixa nem emite boletos por conta própria." },
      { q: "Quanto a loja recebe?", a: commission ? `Após o aceite do contrato e a confirmação da entrada, quando houver, o valor da venda menos a comissão de ${commission} entra como antecipação para aprovação do financeiro da CredMaisPay.` : "Não foi possível conferir sua comissão. Consulte o suporte antes de considerar um valor de antecipação.", href: "/loja/repasses", link: "Consultar antecipações" },
      { q: "Como faço o envio da entrada?", a: "Se o cliente pagou em dinheiro na loja, use o Pix de envio da entrada para transferir o valor à CredMaisPay.", href: "/loja/solicitacoes", link: "Ver venda" },
      { q: "Adesão e mensalidade", a: ready && monthly !== null ? `Período inicial: ${settings!.trial_days} dias. Adesão: ${formatCents(Number(settings!.setup_fee_cents))}. ${monthly > 0 ? `Mensalidade: ${formatCents(monthly)}.` : "Sem mensalidade."} Confira vencimentos e cobranças na tela de mensalidade.` : "As condições financeiras não puderam ser carregadas. Abra Mensalidade ou confirme com o suporte; nenhum valor padrão foi presumido.", href: "/loja/mensalidade", link: "Ver mensalidade" },
      { q: "Integração bancária", a: "Disponibilidade de Pix e confirmação automática depende da configuração do Asaas. O sistema deve informar indisponibilidade; não considere pagamento confirmado somente por um comprovante enviado." },
    ] },
    { title: "Vender mais", items: [
      { q: "Ficha pelo link", a: "O cliente envia os dados e as fotos. Revise a ficha recebida e abra a solicitação para análise; cadastro pelo link não significa crédito aprovado.", href: "/loja/fichas", link: "Revisar fichas online" },
      { q: "Divulgação", a: "Use o link exclusivo e o QR da loja. Links com origem ajudam a identificar vendedor ou rede social.", href: "/loja/divulgacao", link: "Link e cartaz" },
      { q: "Nova compra", a: "A lista usa histórico de pagamentos. O convite é comercial e a nova solicitação passa pela análise normal.", href: "/loja/recompra", link: "Clientes para nova compra" },
    ] },
    { title: "Equipe, segurança e suporte", items: [
      { q: "Treinamento", a: "Leia os três módulos e responda os quizzes. A conclusão só aparece após o resultado ser salvo.", href: "/loja/treinamento", link: "Abrir treinamento" },
      { q: "Tutorial", a: "Guias passo a passo de cada tela do painel da loja, com busca e botões para abrir a tela certa.", href: "/loja/tutorial", link: "Abrir tutorial" },
      { q: "Contato", a: settings && !settingsError ? [settings.support_phone, settings.support_email].filter(Boolean).join(" · ") || "Use o suporte no sistema." : "Contatos indisponíveis agora. Use o suporte no sistema.", href: newTicketHref, link: "Abrir chamado" },
      { q: "Segurança", a: "Cada pessoa deve ter seu próprio acesso. Ative a verificação em duas etapas e proteja os documentos dos clientes.", href: "/loja/conta", link: "Minha conta" },
    ] },
  ];
  const sellingRoutes = ["/loja/simulador", "/loja/solicitacoes", "/loja/recompra", "/loja/fichas"];
  const visible = sections.map(section => ({ ...section, items: section.items.map(item => {
    const forbidden = item.href && ((sellingRoutes.some(route => item.href!.startsWith(route)) && !storeCan(membership, "vender")) || (["/loja/repasses", "/loja/mensalidade"].some(route => item.href!.startsWith(route)) && !storeCan(membership, "financeiro")));
    return forbidden ? { ...item, href: undefined, link: undefined } : item;
  }) }));
  const needle = term.toLocaleLowerCase("pt-BR");
  const found = needle ? visible.map(section => ({ ...section, items: section.items.filter(item => `${item.q} ${item.a}`.toLocaleLowerCase("pt-BR").includes(needle)) })).filter(section => section.items.length > 0) : visible;
  const desk = [
    { href: "/loja/consulta", label: "Buscar cliente pelo CPF", Icon: ScanSearch, visible: storeCan(membership, "clientes_ler") && storeCan(membership, "propostas_criar") },
    { href: "/loja/solicitacoes/nova", label: "Nova solicitação", Icon: FileText, visible: storeCan(membership, "propostas_criar") },
    { href: "/loja/simulador", label: "Simular parcelas", Icon: Calculator, visible: storeCan(membership, "propostas_criar") },
    { href: "/loja/divulgacao", label: "Divulgar meu link", Icon: Megaphone, visible: true },
  ].filter(item => item.visible);
  return <div className="page-content ob-page ls-help">
    <header className="ob-hello om-rise"><div><h1>Central de ajuda</h1><p>Busque uma dúvida ou comece pelos guias.</p></div><div className="ob-acts"><RestartTourButton /><Link className="ob-btn" href="/loja/tutorial">Tutorial</Link><Link className="ob-btn" href="/loja/treinamento">Treinamento</Link>{canReadSupport && <Link className="ob-btn is-dark" href="/loja/suporte">Suporte</Link>}</div></header>
    {guide && <div className="info-banner"><strong>Guia da tela anterior</strong> <Link className="table-link" href={`/loja/tutorial/${guide.slug}`}>{guide.title}</Link></div>}
    {relatedHelp.length > 0 && <section className="detail-card mb-3" aria-label="Respostas sobre a tela anterior">
      <h2>Dúvidas desta tela</h2>
      {relatedHelp.map(item => <details key={item.id}><summary className="disclosure-button">{item.title}</summary><p>{item.answer}</p></details>)}
    </section>}
    <div className="ls-help-top">
      <section className="ob-card ob-dark ls-help-hero om-rise" aria-label="Buscar na ajuda">
        <h2>Qual é a sua dúvida?</h2>
        <form role="search" className="ls-help-search" action="/loja/ajuda">
          <label htmlFor="help-search" className="screen-reader-only">Buscar na ajuda</label>
          <input id="help-search" name="q" type="search" defaultValue={term} maxLength={80} placeholder="Antecipação, solicitação, mensalidade…" />
          <button className="ob-btn is-dark" type="submit"><Search size={16} aria-hidden="true" /> Buscar</button>
        </form>
        <div className="ob-chips">{["antecipação", "solicitação", "mensalidade", "cancelar", "duas etapas"].map(word => <Link key={word} className="ob-chip" href={`/loja/ajuda?q=${encodeURIComponent(word)}`} aria-current={term === word ? "true" : undefined}>{word}</Link>)}</div>
        <h3>Atalhos do balcão</h3>
        <div className="ls-help-shortcuts om-stagger">{desk.map(({ href, label, Icon }) => <Link key={href} href={href} className="ls-help-shortcut om-lift"><Icon size={18} aria-hidden="true" />{label}</Link>)}</div>
      </section>
      {!term && <section className="ob-card ls-help-start om-rise" aria-labelledby="help-start"><div className="ob-head"><div><h2 id="help-start">Comece por aqui</h2><p>Os guias que toda loja nova lê primeiro.</p></div></div>
        <ol className="ob-list om-stagger">{START_HERE.slice(0, 6).map((slug, index) => { const guide = findGuide(slug); return guide ? <li key={slug}><Link href={`/loja/tutorial/${slug}`}><span className="ob-ico" aria-hidden>{index + 1}</span><span className="ob-txt"><strong>{guide.title}</strong><small>{guide.summary}</small></span></Link></li> : null; })}</ol>
        <Link className="ob-chip" href="/loja/tutorial">Ver todos os guias</Link>
      </section>}
    </div>
    {term && found.length === 0 && <section className="ob-card" id="ajuda-resultados"><EmptyGuide title={`Nada encontrado para “${term}”`} text="Tente outra palavra ou procure no tutorial completo.">{newTicketHref && <Link className="ob-btn is-dark" href={newTicketHref}>Abrir chamado</Link>}<Link className="ob-btn" href={`/loja/tutorial/central-de-ajuda?ajuda=${encodeURIComponent(term)}`}>Ver guia da ajuda</Link><Link className="ob-btn" href="/loja/ajuda">Limpar busca</Link></EmptyGuide></section>}
    {(!term || found.length > 0) && <HelpPage linkClassName="button-secondary" className="store-list-page store-complete store-help" eyebrow="" title={term ? "Resultados da busca" : "Perguntas e respostas"} intro="" embedded shortcuts={["No celular, use o menu inferior para as tarefas principais e Mais para as demais áreas.", "Tab percorre os controles; Enter abre um link ou aciona um botão; Espaço marca uma opção.", "Escape fecha o menu lateral. Use o zoom e as opções de acessibilidade do seu navegador para ajustar a leitura."]} sections={found} />}
    {/* Shows only when the browser offers installation (or on iPhone, with the steps); hidden once installed. */}
    <InstallApp title="Instale o painel da loja" text="Abra o CredMaisPay Loja direto da tela inicial do celular ou do computador, como um aplicativo." />
  </div>;
}
