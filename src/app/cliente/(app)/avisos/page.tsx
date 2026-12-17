import Link from "next/link";
import { BadgeCheck, Bell, CheckCircle2, FileSignature, Gift, Headset, Megaphone, ShoppingBag } from "lucide-react";
import { customerAnnouncements, customerNotices, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { noticeText } from "@/lib/customer/notices";
import { dayLong, localDay, money } from "../format";
import { MarkNoticesSeen } from "../notice-dot";
import { SensitiveText } from "../sensitive-text";
import { customerRpc } from "@/lib/customer/session";
import { ActionMenu } from "@/components/action-menu";
import { manageCustomerActivity } from "@/app/actions/personal-organization";
import { BackToAccount } from "../back-to-account";
import { installmentActivityHref, requestThreadHref } from "../navigation.mjs";

type Event = { key: string; at: string; icon: typeof Bell; title: string; text: string; href: string };
type Preference = { event_key: string; event_at: string; read_at: string | null; archived_at: string | null };

function NoticeActions({ eventKey, at, preference, filter }: { eventKey: string; at: string; preference?: Preference; filter: string }) {
  return <ActionMenu title="Organizar aviso"><form action={manageCustomerActivity} className="capp-form"><input type="hidden" name="event_key" value={eventKey} /><input type="hidden" name="event_at" value={at} /><input type="hidden" name="filtro" value={filter} /><button className="capp-button is-secondary" type="submit" name="operation" value={preference?.read_at ? "unread" : "read"}>{preference?.read_at ? "Marcar como não lido" : "Marcar como lido"}</button><button className="capp-button is-secondary" type="submit" name="operation" value={preference?.archived_at ? "restore" : "archive"}>{preference?.archived_at ? "Restaurar aviso" : "Arquivar aviso"}</button></form></ActionMenu>;
}

/** Notification center: announcements from CredCompras and the latest events of the customer's purchases. */
export default async function CustomerNoticesPage({ searchParams }: { searchParams: Promise<{ filtro?: string; atualizado?: string; erro?: string }> }) {
  const params = await searchParams;
  const filter = params.filtro === "arquivadas" ? "arquivadas" : params.filtro === "nao-lidas" ? "nao-lidas" : "";
  const token = await customerToken();
  const [overview, announcementRows, noticeRows, preferences] = await Promise.all([
    requireCustomerOverview(),
    token ? customerAnnouncements(token) : null,
    token ? customerNotices(token) : null,
    token ? customerRpc<Preference[]>("customer_activity_preferences", { p_token: token }) : [],
  ]);
  const byKey = new Map((preferences ?? []).map((item) => [item.event_key, item]));
  const preferenceFor = (key: string, at: string) => {
    const preference = byKey.get(key);
    return preference && Date.parse(preference.event_at) === Date.parse(at) ? preference : undefined;
  };
  const visible = (key: string, at: string) => {
    const preference = preferenceFor(key, at);
    return filter === "arquivadas" ? Boolean(preference?.archived_at) : !preference?.archived_at && (filter !== "nao-lidas" || !preference?.read_at);
  };
  const announcements = (announcementRows ?? []).filter((item) => visible(`a-${item.id}`, item.visible_from));
  const notices = noticeRows ?? [];
  const events: Event[] = [
    ...overview.purchases.map((purchase) => ({ key: `c-${purchase.sale_id}`, at: purchase.created_at, icon: ShoppingBag, title: "Compra registrada", text: `${purchase.product} · ${purchase.store}`, href: `/cliente/compras/${purchase.sale_id}` })),
    ...overview.purchases.filter((purchase) => purchase.contract?.accepted_at).map((purchase) => ({ key: `k-${purchase.sale_id}`, at: purchase.contract!.accepted_at!, icon: FileSignature, title: "Contrato aceito", text: purchase.product, href: `/cliente/compras/${purchase.sale_id}#contrato` })),
    ...overview.purchases.flatMap((purchase) => purchase.installments.filter((item) => item.paid_at).map((item) => ({ key: `p-${purchase.sale_id}-${item.number}`, at: item.paid_at!, icon: CheckCircle2, title: `Parcela ${item.number} paga`, text: `${money(Number(item.paid_amount_cents ?? item.amount_cents))} · ${purchase.product}`, href: installmentActivityHref(purchase.sale_id, item.number) }))),
    ...notices.map((notice) => {
      const text = noticeText(notice.kind, notice.details);
      return { key: `n-${notice.id}`, at: notice.created_at, icon: notice.kind === "preapproval" ? BadgeCheck : Gift, title: text.title, text: text.body, href: text.url };
    }),
    ...overview.requests.filter((request) => request.responded_at).map((request) => ({ key: `r-${request.id}`, at: request.responded_at!, icon: Headset, title: "Seu pedido foi respondido", text: (request.response ?? "").slice(0, 120), href: requestThreadHref(request.id) })),
  ].sort((a, b) => b.at.localeCompare(a.at)).filter((event) => visible(event.key, event.at));
  const recent = events.slice(0, 200);
  const unavailable = Boolean(token && (noticeRows === null || announcementRows === null || preferences === null));

  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Avisos</h1><p>Respostas, pagamentos e novidades das suas compras.</p></div>
    {params.atualizado && <p className="capp-toast is-good" role="status">Aviso atualizado. O registro original permanece no histórico.</p>}
    {(params.erro || unavailable) && <p className="capp-toast is-bad" role="alert">Não foi possível carregar ou atualizar a organização dos avisos. Tente novamente.</p>}
    <nav className="chip-row" aria-label="Organização dos avisos"><Link className="capp-chip" href="/cliente/avisos" aria-current={!filter ? "page" : undefined}>Ativos</Link><Link className="capp-chip" href="/cliente/avisos?filtro=nao-lidas" aria-current={filter === "nao-lidas" ? "page" : undefined}>Não lidos</Link><Link className="capp-chip" href="/cliente/avisos?filtro=arquivadas" aria-current={filter === "arquivadas" ? "page" : undefined}>Arquivados</Link></nav>
    <MarkNoticesSeen />
    {announcements.length > 0 && <section className="capp-section">
      <div className="capp-section-head"><h2>Da CredCompras</h2></div>
      {announcements.map((item) => <article key={item.id} className={`capp-notice is-${item.tone}`}>
        <Megaphone size={18} /><div><strong><SensitiveText>{item.title}</SensitiveText></strong><small>{dayLong(localDay(item.visible_from))}</small><p><SensitiveText>{item.body}</SensitiveText></p></div>
        <NoticeActions eventKey={`a-${item.id}`} at={item.visible_from} preference={preferenceFor(`a-${item.id}`, item.visible_from)} filter={filter} />
      </article>)}
    </section>}
    <section className="capp-section">
      <div className="capp-section-head"><h2>Suas atividades</h2></div>
      {events.length > recent.length && <p className="capp-muted">Exibindo os 200 avisos mais recentes deste filtro.</p>}
    {!unavailable && recent.length === 0 && <div className="capp-empty"><span><Bell size={30} aria-hidden /></span><strong>{filter === "arquivadas" ? "Nenhum aviso arquivado" : filter === "nao-lidas" ? "Você leu tudo" : "Nada por aqui ainda"}</strong><small>{filter ? "Os avisos que combinam com este filtro aparecem aqui." : "Pagamentos, contratos, respostas, pré-aprovados e indicações aparecem aqui."}</small>{filter ? <Link href="/cliente/avisos" className="capp-button is-secondary">Ver avisos ativos</Link> : <Link href="/cliente/pagamentos" className="capp-button is-secondary">Ver minhas parcelas</Link>}</div>}
      <div className="capp-list">{recent.map(({ key, at, icon: Icon, title, text, href }) => <div key={key} className="capp-row">
        <span className="capp-row-icon"><Icon size={18} /></span>
        <Link href={href} className="capp-row-main"><strong><SensitiveText>{title}</SensitiveText></strong><small>{dayLong(localDay(at))}{!preferenceFor(key, at)?.read_at && " · Não lido"}{text && <> · <SensitiveText>{text}</SensitiveText></>}</small></Link>
        <NoticeActions eventKey={key} at={at} preference={preferenceFor(key, at)} filter={filter} />
      </div>)}</div>
    </section>
  </>;
}
