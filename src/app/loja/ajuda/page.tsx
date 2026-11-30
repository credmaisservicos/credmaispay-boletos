import "./ajuda.css";
import Link from "next/link";
import { BookOpen, Calculator, Clock, FileText, GraduationCap, LifeBuoy, Mail, Megaphone, MessageCircle, Phone, ScanSearch, Sparkles } from "lucide-react";
import { requireStore } from "@/lib/store/context";
import { storeCan } from "@/lib/store/permissions";
import { formatCents } from "@/lib/ui/labels";
import { findGuide, guideForPath, START_HERE } from "@/lib/store/tutorial";
import { RestartTourButton } from "@/components/store/store-tour-launcher";
import { InstallApp } from "@/app/cliente/install-app";
import { helpGuidesForPath } from "@/lib/support-knowledge.mjs";
import { storeAssistantConfigured } from "@/lib/ai/store-assistant";
import { isPreviewMode } from "@/lib/preview/client";
import { HelpCenterQuestions, OpenAssistantButton, type HelpTopic } from "./help-center";

export default async function StoreHelpPage({ searchParams }: { searchParams: Promise<{ q?: string; tela?: string }> }) {
  const params = await searchParams;
  const term = String(params.q ?? "").trim().slice(0, 80);
  const guide = typeof params.tela === "string" ? guideForPath(params.tela.slice(0, 200)) : undefined;
  const [{ client, membership }, preview] = await Promise.all([requireStore(true), isPreviewMode()]);
  const relatedHelp = typeof params.tela === "string" ? helpGuidesForPath(params.tela.slice(0, 200), {
    finance: storeCan(membership, "financeiro"), sales: storeCan(membership, "vender"),
  }) : [];
  const canReadSupport = storeCan(membership, "suporte_ler");
  const newTicketHref = canReadSupport && storeCan(membership, "suporte_editar") ? "/loja/suporte?novo=1#novo" : undefined;
  const assistant = !preview && storeAssistantConfigured();
  const [{ data: settings, error: settingsError }, { data: storeFees, error: feesError }] = await Promise.all([
    client.from("platform_settings").select("commission_rate_bps, monthly_fee_cents, setup_fee_cents, trial_days, hours_start, hours_end, support_phone, support_email").eq("singleton", true).maybeSingle(),
    client.rpc("store_effective_fees").maybeSingle<{ commission_rate_bps: number | null; monthly_fee_cents: number | null }>(),
  ]);
  const ready = !settingsError && !feesError && Boolean(settings && storeFees);
  const commission = ready ? `${(Number(storeFees?.commission_rate_bps ?? settings!.commission_rate_bps) / 100).toFixed(2).replace(".", ",")}%` : null;
  const monthly = ready ? Number(storeFees?.monthly_fee_cents ?? settings!.monthly_fee_cents) : null;
  const hours = settings && !settingsError ? `Segunda a sexta, das ${settings.hours_start}h às ${settings.hours_end}h` : null;

  const topics: HelpTopic[] = [
    { id: "comecar", title: "Primeiros passos", items: [
      { q: "Por onde começo?", a: "Siga o roteiro do primeiro dia: ative o acesso, confira a conta de recebimento e acompanhe sua primeira solicitação.", href: "/loja/tutorial/primeiro-dia", link: "Abrir roteiro" },
      { q: "Onde aprendo a usar cada tela?", a: "O tutorial tem guias passo a passo de cada tela do painel, com busca e botões que abrem a tela certa.", href: "/loja/tutorial", link: "Abrir tutorial" },
      { q: "Como treino a equipe?", a: "Leia os três módulos e responda os quizzes. A conclusão só aparece depois que o resultado é salvo.", href: "/loja/treinamento", link: "Abrir treinamento" },
    ] },
    { id: "vender", title: "Vender no crediário", items: [
      { q: "Como simulo as parcelas?", a: "Mostre as parcelas ao cliente antes de preencher a solicitação. A aprovação depende da análise.", href: "/loja/simulador", link: "Simular parcelas" },
      { q: "Como envio uma solicitação de crédito?", a: "Confira os dados, RG ou CNH, comprovante de endereço, extratos dos últimos três meses e comprovante de renda. Vários meses podem ir no mesmo PDF.", href: "/loja/solicitacoes/nova", link: "Nova solicitação" },
      { q: "Quanto tempo demora a análise?", a: `A equipe CredMaisPay toma a decisão${hours ? ` (${hours.toLocaleLowerCase("pt-BR")})` : ""}. Marque "cliente aguardando" somente quando ele estiver na loja.` },
      { q: "Aprovou. E agora?", a: "Respeite a validade da aprovação e envie o link do contrato. O cliente confirma a identidade com documento e selfie e assina pelo celular. Depois do aceite, registre a entrega e acompanhe a antecipação.", href: "/loja/solicitacoes", link: "Acompanhar solicitações" },
    ] },
    { id: "dinheiro", title: "Dinheiro e condições", items: [
      { q: "Quem cobra o cliente?", a: "A CredMaisPay cobra as parcelas por boleto e Pix. A loja não recebe parcelas no caixa nem emite boletos por conta própria." },
      { q: "Quanto e quando a loja recebe?", a: commission ? `A partir de 24 horas depois do aceite do contrato (e da entrada, quando houver), o valor da venda menos a comissão de ${commission} é enviado por Pix na chave cadastrada da loja, depois da aprovação do financeiro. Valores menores podem ser aprovados automaticamente.` : "Não foi possível conferir sua comissão agora. Consulte o suporte antes de considerar um valor.", href: "/loja/repasses", link: "Consultar antecipações" },
      { q: "O cliente pagou a entrada em dinheiro. Como envio?", a: "Use o Pix de envio da entrada, na página da venda, para transferir o valor à CredMaisPay.", href: "/loja/solicitacoes", link: "Ver vendas" },
      { q: "Quais são a adesão e a mensalidade?", a: ready && monthly !== null ? `Período inicial: ${settings!.trial_days} dias. Adesão: ${formatCents(Number(settings!.setup_fee_cents))}. ${monthly > 0 ? `Mensalidade: ${formatCents(monthly)}.` : "Sem mensalidade."} Confira vencimentos e cobranças na tela de mensalidade.` : "As condições não puderam ser carregadas agora. Abra Mensalidade ou confirme com o suporte.", href: "/loja/mensalidade", link: "Ver mensalidade" },
      { q: "Um comprovante enviado pelo cliente vale como pagamento?", a: "Não. O pagamento só conta depois que o banco confirma. O painel mostra a situação de cada parcela." },
    ] },
    { id: "divulgar", title: "Vender mais", items: [
      { q: "Como o cliente preenche a ficha sozinho?", a: "Envie o link da loja. O cliente manda os dados e as fotos, você revisa a ficha e abre a solicitação. Ficha enviada não significa crédito aprovado.", href: "/loja/fichas", link: "Revisar fichas online" },
      { q: "Como divulgo a loja?", a: "Use o link exclusivo e o QR da loja. Links com origem mostram qual vendedor ou rede social trouxe o cliente.", href: "/loja/divulgacao", link: "Link e cartaz" },
      { q: "Quem pode comprar de novo?", a: "A lista mostra clientes com bom histórico de pagamento. O convite é comercial: a nova solicitação passa pela análise normal.", href: "/loja/recompra", link: "Clientes para nova compra" },
    ] },
    { id: "equipe", title: "Equipe e segurança", items: [
      { q: "Cada vendedor precisa do próprio acesso?", a: "Sim. Cada pessoa tem seu acesso e suas permissões. Nunca compartilhe senha.", href: "/loja/equipe", link: "Ver equipe" },
      { q: "Como protejo a conta?", a: "Ative a verificação em duas etapas e proteja os documentos dos clientes.", href: "/loja/conta", link: "Minha conta" },
      { q: "Como integro o sistema da loja (ERP, PDV)?", a: "Crie uma chave de API em Integrações e siga a documentação para enviar produtos, serviços e clientes.", href: "/loja/integracoes", link: "Integrações" },
    ] },
  ];
  // Links to screens this profile cannot open are dropped; the answer stays.
  const sellingRoutes = ["/loja/simulador", "/loja/solicitacoes", "/loja/recompra", "/loja/fichas"];
  const adminRoutes = ["/loja/equipe", "/loja/integracoes"];
  const visible = topics.map(topic => ({ ...topic, items: topic.items.map(item => {
    const forbidden = item.href && ((sellingRoutes.some(route => item.href!.startsWith(route)) && !storeCan(membership, "vender"))
      || (["/loja/repasses", "/loja/mensalidade"].some(route => item.href!.startsWith(route)) && !storeCan(membership, "financeiro"))
      || (adminRoutes.some(route => item.href!.startsWith(route)) && membership.role !== "store_admin"));
    return forbidden ? { ...item, href: undefined, link: undefined } : item;
  }) }));
  const desk = [
    { href: "/loja/consulta", label: "Buscar cliente pelo CPF", Icon: ScanSearch, visible: storeCan(membership, "clientes_ler") && storeCan(membership, "propostas_criar") },
    { href: "/loja/solicitacoes/nova", label: "Nova solicitação", Icon: FileText, visible: storeCan(membership, "propostas_criar") },
    { href: "/loja/simulador", label: "Simular parcelas", Icon: Calculator, visible: storeCan(membership, "propostas_criar") },
    { href: "/loja/divulgacao", label: "Divulgar meu link", Icon: Megaphone, visible: true },
  ].filter(item => item.visible);
  const startGuides = START_HERE.slice(0, 5).flatMap(slug => { const item = findGuide(slug); return item ? [item] : []; });

  return <div className="page-content ob-page hc">
    <header className="hc-hero">
      <div>
        <p className="hc-eyebrow">Central de ajuda</p>
        <h1>Como podemos ajudar?</h1>
        <p>Busque uma dúvida, pergunte ao assistente ou fale com a equipe CredMaisPay.</p>
      </div>
    </header>

    <nav className="hc-actions" aria-label="Formas de ajuda">
      {assistant && <OpenAssistantButton className="hc-action is-primary"><Sparkles size={22} aria-hidden="true" /><span><strong>Perguntar ao assistente</strong><small>Resposta na hora, a qualquer momento</small></span></OpenAssistantButton>}
      {newTicketHref && <Link className="hc-action" href={newTicketHref}><MessageCircle size={22} aria-hidden="true" /><span><strong>Abrir chamado</strong><small>Fale com a equipe CredMaisPay</small></span></Link>}
      <Link className="hc-action" href="/loja/tutorial"><BookOpen size={22} aria-hidden="true" /><span><strong>Tutorial</strong><small>Passo a passo de cada tela</small></span></Link>
      <Link className="hc-action" href="/loja/treinamento"><GraduationCap size={22} aria-hidden="true" /><span><strong>Treinamento</strong><small>Módulos e quizzes para a equipe</small></span></Link>
    </nav>

    {(guide || relatedHelp.length > 0) && <section className="hc-card hc-context" aria-label="Ajuda da tela anterior">
      <h2>Sobre a tela que você estava</h2>
      {guide && <Link className="hc-link" href={`/loja/tutorial/${guide.slug}`}>Guia: {guide.title}</Link>}
      {relatedHelp.map(item => <details key={item.id}><summary>{item.title}</summary><p>{item.answer}</p></details>)}
    </section>}

    <div className="hc-layout">
      <HelpCenterQuestions topics={visible} initialTerm={term} newTicketHref={newTicketHref} />
      <aside className="hc-aside" aria-label="Atalhos e contato">
        {startGuides.length > 0 && <section className="hc-card">
          <h2>Comece por aqui</h2>
          <ol className="hc-steps">{startGuides.map((item, index) => <li key={item.slug}>
            <Link href={`/loja/tutorial/${item.slug}`}><span className="hc-step-number" aria-hidden="true">{index + 1}</span><span><strong>{item.title}</strong><small>{item.summary}</small></span></Link>
          </li>)}</ol>
          <div className="hc-row"><Link className="hc-link" href="/loja/tutorial">Ver todos os guias</Link><RestartTourButton /></div>
        </section>}
        {desk.length > 0 && <section className="hc-card">
          <h2>Atalhos do balcão</h2>
          <div className="hc-shortcuts">{desk.map(({ href, label, Icon }) => <Link key={href} href={href}><Icon size={17} aria-hidden="true" />{label}</Link>)}</div>
        </section>}
        <section className="hc-card hc-contact">
          <h2><LifeBuoy size={18} aria-hidden="true" /> Fale com a gente</h2>
          {hours && <p><Clock size={15} aria-hidden="true" />{hours}</p>}
          {settings?.support_phone && <p><Phone size={15} aria-hidden="true" /><a href={`tel:${String(settings.support_phone).replace(/\D/g, "")}`}>{settings.support_phone}</a></p>}
          {settings?.support_email && <p><Mail size={15} aria-hidden="true" /><a href={`mailto:${settings.support_email}`}>{settings.support_email}</a></p>}
          {canReadSupport && <Link className="ob-btn is-dark" href="/loja/suporte">Meus chamados</Link>}
        </section>
        <InstallApp title="Instale o painel da loja" text="Abra o CredMaisPay Loja direto da tela inicial do celular ou do computador." />
      </aside>
    </div>
  </div>;
}
