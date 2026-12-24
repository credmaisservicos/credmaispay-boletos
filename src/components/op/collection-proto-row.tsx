import Link from "next/link";
import { sendCollectionNow } from "@/app/actions/collection-send";
import { writeOffInstallment } from "@/app/actions/compliance";
import { reverseWriteOff } from "@/app/actions/operator-edits";
import {
  CorrectInstallmentBoleto,
  IssueInstallmentBoleto,
  RecordInstallmentPayment,
  RegisterManualBoleto,
  ReverseInstallmentPayment,
} from "@/app/operador/cobrancas/operator-billing-controls";
import { OperatorCollectionContact, OperatorManualPayment } from "@/app/operador/cobranca-hoje/operator-collection-interactions";
import { CancelForm } from "@/components/cancel-form";
import { ConfirmAction } from "@/components/confirm-action";
import { Icon } from "@/components/op/icon";
import { formatCents, formatDateTime, formatDay } from "@/lib/ui/labels";
import type { CollectionProtoInstallment, CollectionProtoRow, Props } from "./collection-proto";

export const openHref = (base: string, id: string) => `${base}${base.includes("?") ? "&" : "?"}abrir=${encodeURIComponent(id)}`;

/** Earliest open installment of the row: the one whose due date the row talks about. */
export function firstOpen(row: CollectionProtoRow, props: Props) {
  return (props.bySale.get(row.sale_id) ?? [])
    .filter((item) => item.status !== "paid" && item.status !== "cancelled")
    .sort((a, b) => a.due_on.localeCompare(b.due_on))[0];
}

/** Days late from the real due date; a future due date is "em dia", never "vence hoje". */
export function Sla({ days, due, today }: { days: number; due?: string; today: string }) {
  if (due && due > today) return <span className="sla sla-ok">Vence {formatDay(due)}</span>;
  if (due === today || (!due && days === 0)) return <span className="sla sla-warn">Vence hoje</span>;
  const cls = days >= 31 ? "sla-bad" : days >= 8 ? "sla-warn" : "sla-ok";
  return (
    <span className={`sla ${cls}`}>
      {days} {days === 1 ? "dia" : "dias"} de atraso
    </span>
  );
}

export function BillingActions({ item, props }: { item: CollectionProtoInstallment; props: Props }) {
  const status = item.status ?? "";
  const hasBoleto = Boolean(item.boleto_url);
  return (
    <>
      {props.canSend && !hasBoleto && ["scheduled", "overdue", "failed"].includes(status) && <IssueInstallmentBoleto id={item.id} />}
      {props.canSend && !hasBoleto && ["scheduled", "overdue", "failed"].includes(status) && (
        <RegisterManualBoleto id={item.id} returnTo={props.returnTo} />
      )}
      {props.canSend && hasBoleto && !["paid", "cancelled"].includes(status) && (
        <CorrectInstallmentBoleto id={item.id} url={item.boleto_url!} line={item.digitable_line} />
      )}
      {props.canSend && status === "paid" && item.paid_method === "manual" && (
        <ReverseInstallmentPayment id={item.id} returnTo={props.returnTo} />
      )}
      {props.canSend && status !== "paid" && status !== "cancelled" && (
        <RecordInstallmentPayment id={item.id} returnTo={props.returnTo} today={props.today} title={`Parcela ${item.installment_number}`} />
      )}
    </>
  );
}

export function CollectionDrawer({ row, props }: { row: CollectionProtoRow; props: Props }) {
  const items = props.bySale.get(row.sale_id) ?? [];
  const close = props.returnTo || "/operador/cobranca-hoje";
  return (
    <>
      <Link className="overlay open" href={close} aria-label="Fechar ficha" />
      <aside className="drawer open" role="dialog" aria-modal="true" aria-label={`Cobrança de ${row.customer_name}`}>
        <div className="drawer-head">
          <div>
            <h2>{row.customer_name}</h2>
            <p>
              {row.store_name} · {row.phone || "Sem telefone"}
            </p>
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              <Sla days={Number(row.max_days_late)} due={firstOpen(row, props)?.due_on} today={props.today} />
              <span className="badge b-navy">Total aberto {formatCents(Number(row.overdue_cents))}</span>
            </div>
          </div>
          <Link className="btn btn-ghost" href={close} aria-label="Fechar">
            ×
          </Link>
        </div>
        <div className="drawer-body">
          <div className="d-section">
            <h3>Conversa</h3>
            <div className="chat">
              <p className="small muted">
                {row.last_contact_at ? `Contato registrado em ${formatDateTime(row.last_contact_at)}.` : "Nenhum contato registrado."}
              </p>
              {row.promised_on && (
                <div className="msg note">
                  <b>Registro interno:</b> Promessa para {formatDay(row.promised_on)}
                </div>
              )}
            </div>
          </div>
          <div className="d-section">
            <h3>Parcelas</h3>
            <div className="mini-list">
              {items.length ? (
                items.map((item) => (
                  <div className="mini-row" key={item.id}>
                    <span>
                      Parcela {item.installment_number} · Vencimento contratado: {formatDay(item.contractual_due_on ?? item.due_on)} ·
                      Vencimento efetivo: {formatDay(item.due_on)}
                    </span>
                    <strong>{formatCents(Number(item.amount_cents))}</strong>
                  </div>
                ))
              ) : (
                <div className="mini-row muted">Parcelas indisponíveis</div>
              )}
            </div>
          </div>
          <div className="d-section">
            <h3>Boleto e acordo</h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link className="btn btn-sm" href={`/operador/solicitacoes/${row.application_id}#acordo`}>
                Fazer acordo
              </Link>
              {items[0] && <BillingActions item={items[0]} props={props} />}
            </div>
          </div>
          <div className="d-section">
            <h3>Registrar</h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link className="btn btn-sm" href={`/operador/clientes?q=${encodeURIComponent(row.customer_name)}`}>
                Linha do tempo do cliente
              </Link>
              {props.canSend && <Contact row={row} props={props} items={items} />}
            </div>
          </div>
          <div className="d-section">
            <h3>Histórico de contatos</h3>
            <p className="small muted">
              {row.last_contact_at ? `Último contato: ${formatDateTime(row.last_contact_at)}` : "Nenhum contato registrado"}
            </p>
          </div>
        </div>
        <div className="drawer-foot">
          <Link className="btn" href={close}>
            Fechar
          </Link>
        </div>
      </aside>
    </>
  );
}

export function MoreMenu({ row, item, props }: { row: CollectionProtoRow; item?: CollectionProtoInstallment; props: Props }) {
  const phone = row.phone.replace(/\D/g, "");
  const text = `Olá, ${row.customer_name.split(" ")[0]}! Aqui é da CredCompras, sobre o crediário da ${row.store_name}.`;
  const overdue = props.tabs.some((tab) => tab.active && tab.label === "Atrasados e acordos");
  const all = props.tabs.some((tab) => tab.active && tab.label === "Todas as parcelas");
  const channel =
    props.canSend && props.whatsappOpen && phone.length >= 10 ? "whatsapp" : props.canSend && props.emailReady ? "email" : null;
  return (
    <details className="op-menu">
      <summary className="btn btn-sm">
        Mais <Icon name="chevD" size={13} />
      </summary>
      <div className="menu">
        {channel && (
          <form action={sendCollectionNow}>
            <input type="hidden" name="sale_id" value={row.sale_id} />
            <input type="hidden" name="return_to" value={props.returnTo} />
            <button type="submit" name="channel" value={channel}>
              <Icon name={channel === "whatsapp" ? "chat" : "mail"} size={14} />
              Cobrar {channel === "whatsapp" ? "no WhatsApp" : "por e-mail"}
            </button>
          </form>
        )}
        {phone.length >= 10 && (
          <a href={`https://wa.me/55${phone}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">
            <Icon name="chat" size={14} />
            Abrir WhatsApp
          </a>
        )}
        <Link href={`/operador/solicitacoes/${row.application_id}#acordo`}>
          <Icon name="handshake" size={14} />
          Fazer acordo
        </Link>
        <Link href="/operador/cobrancas/lembretes">
          <Icon name="bell" size={14} />
          Ver lembretes
        </Link>
        {props.canSend && (
          <>
            <div className="menu-sep" />
            <a href={`/operador/cobranca/carta?venda=${row.sale_id}`}>
              <Icon name="download" size={14} />
              Carta de cobrança (PDF)
            </a>
            <a href={`/operador/cobranca/carta?venda=${row.sale_id}&tipo=notificacao`}>
              <Icon name="download" size={14} />
              Notificação (PDF)
            </a>
          </>
        )}
        {props.savedFilters && (
          <>
            <div className="menu-sep" />
            {props.savedFilters}
          </>
        )}
        {overdue && item && !item.written_off_at && row.max_days_late >= 90 && (
          <CancelForm
            action={writeOffInstallment}
            hidden={{ installment_id: item.id, return_to: props.returnTo }}
            summary="Baixar como perda"
            warning="Marca contábil para parcela vencida há 90 dias ou mais."
            button="Baixar como perda"
          />
        )}
        {overdue && item?.written_off_at && (
          <ConfirmAction
            action={reverseWriteOff}
            hidden={{ installment_id: item.id, return_to: props.returnTo }}
            label="Desfazer perda"
            warning="A parcela continua em aberto na cobrança."
            confirmLabel="Confirmo desfazer a perda"
          >
            <label>
              Motivo (obrigatório)
              <input name="reason" required minLength={3} maxLength={300} />
            </label>
          </ConfirmAction>
        )}
        {all && item && (
          <>
            <div className="menu-sep" />
            <BillingActions item={item} props={props} />
          </>
        )}
      </div>
    </details>
  );
}

export function Contact({ row, props, items }: { row: CollectionProtoRow; props: Props; items: CollectionProtoInstallment[] }) {
  return (
    <OperatorCollectionContact
      saleId={row.sale_id}
      installmentId={items[0]?.id}
      returnTo={props.returnTo}
      today={props.today}
      channels={{ phone: "Ligação", whatsapp: "WhatsApp", email: "E-mail", other: "Outro" }}
      outcomes={{
        no_answer: "Não atendeu",
        promised: "Prometeu pagar",
        callback: "Pediu retorno",
        refused: "Recusou pagar",
        wrong_contact: "Contato errado",
        paid_reported: "Diz que já pagou",
        other: "Outro",
      }}
      summaryLabel="Registrar contato"
    />
  );
}

export function Actions({ row, props, items }: { row: CollectionProtoRow; props: Props; items: CollectionProtoInstallment[] }) {
  const phone = row.phone.replace(/\D/g, "");
  return (
    <div className="row-actions">
      <Link className="btn btn-sm btn-primary" href={openHref(props.returnTo, row.sale_id)}>
        Abrir conversa
      </Link>
      {phone.length >= 10 && (
        <a className="btn btn-sm" href={`tel:+55${phone}`}>
          <Icon name="phone" size={13} />
          Ligar
        </a>
      )}
      {props.canSend && <Contact row={row} props={props} items={items} />}
      {props.canSend && items[0] && (
        <OperatorManualPayment
          id={items[0].id}
          returnTo={props.returnTo}
          today={props.today}
          updatedCents={props.updatedAmount(items[0])}
          summaryLabel="Dar baixa"
        />
      )}
      <MoreMenu row={row} item={items[0]} props={props} />
    </div>
  );
}
