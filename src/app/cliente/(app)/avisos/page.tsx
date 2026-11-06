import Link from "next/link";
import { BadgeCheck, Bell, CheckCircle2, FileSignature, Gift, Headset, Megaphone, ShoppingBag } from "lucide-react";
import { customerRpc, customerToken, requireCustomerOverview } from "@/lib/customer/session";
import { noticeText, type CustomerNotice } from "@/lib/customer/notices";
import { dayLong, localDay, money } from "../format";
import { MarkNoticesSeen } from "../notice-dot";
import { SensitiveText } from "../sensitive-text";

type Announcement = { id: string; title: string; body: string; tone: "info" | "aviso" | "promo"; visible_from: string };
type Event = { key: string; at: string; icon: typeof Bell; title: string; text: string; href: string };

/** Notification center: announcements from CredMaisPay and the latest events of the customer's purchases. */
export default async function CustomerNoticesPage() {
  const overview = await requireCustomerOverview();
  const token = (await customerToken())!;
  const [announcements, notices] = await Promise.all([
    customerRpc<Announcement[]>("customer_announcements_list", { p_token: token }).then((rows) => rows ?? []),
    customerRpc<CustomerNotice[]>("customer_notices_list", { p_token: token }).then((rows) => rows ?? []),
  ]);
  const events: Event[] = [
    ...overview.purchases.map((purchase) => ({ key: `c-${purchase.sale_id}`, at: purchase.created_at, icon: ShoppingBag, title: "Compra registrada", text: `${purchase.product} · ${purchase.store}`, href: `/cliente/compras/${purchase.sale_id}` })),
    ...overview.purchases.filter((purchase) => purchase.contract?.accepted_at).map((purchase) => ({ key: `k-${purchase.sale_id}`, at: purchase.contract!.accepted_at!, icon: FileSignature, title: "Contrato aceito", text: purchase.product, href: `/cliente/compras/${purchase.sale_id}` })),
    ...overview.purchases.flatMap((purchase) => purchase.installments.filter((item) => item.paid_at).map((item) => ({ key: `p-${purchase.sale_id}-${item.number}`, at: item.paid_at!, icon: CheckCircle2, title: `Parcela ${item.number} paga`, text: `${money(Number(item.paid_amount_cents ?? item.amount_cents))} · ${purchase.product}`, href: `/cliente/compras/${purchase.sale_id}` }))),
    ...notices.map((notice) => {
      const text = noticeText(notice.kind, notice.details);
      return { key: `n-${notice.id}`, at: notice.created_at, icon: notice.kind === "preapproval" ? BadgeCheck : Gift, title: text.title, text: text.body, href: text.url };
    }),
    ...overview.requests.filter((request) => request.responded_at).map((request) => ({ key: `r-${request.id}`, at: request.responded_at!, icon: Headset, title: "Seu pedido foi respondido", text: (request.response ?? "").slice(0, 120), href: "/cliente/atendimento" })),
  ].sort((a, b) => b.at.localeCompare(a.at)).slice(0, 40);

  return <>
    <h1 className="capp-title">Avisos</h1>
    <MarkNoticesSeen />
    {announcements.length > 0 && <section className="capp-section">
      <div className="capp-section-head"><h2>Da CredMaisPay</h2></div>
      {announcements.map((item) => <article key={item.id} className={`capp-notice is-${item.tone}`}>
        <Megaphone size={18} /><div><strong><SensitiveText>{item.title}</SensitiveText></strong><small>{dayLong(localDay(item.visible_from))}</small><p><SensitiveText>{item.body}</SensitiveText></p></div>
      </article>)}
    </section>}
    <section className="capp-section">
      <div className="capp-section-head"><h2>Suas atividades</h2></div>
      {events.length === 0 && <div className="capp-empty"><span><Bell size={30} aria-hidden /></span><strong>Nada por aqui ainda</strong><small>Pagamentos, contratos, respostas, pré-aprovados e indicações aparecem aqui.</small></div>}
      <div className="capp-list">{events.map(({ key, at, icon: Icon, title, text, href }) => <Link key={key} href={href} className="capp-row">
        <span className="capp-row-icon"><Icon size={18} /></span>
        <span className="capp-row-main"><strong><SensitiveText>{title}</SensitiveText></strong><small>{dayLong(localDay(at))}{text && <> · <SensitiveText>{text}</SensitiveText></>}</small></span>
      </Link>)}</div>
    </section>
  </>;
}
