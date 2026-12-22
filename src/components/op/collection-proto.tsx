import Link from "next/link";
import type { ReactNode } from "react";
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

export type CollectionProtoRow = {
  sale_id: string;
  application_id: string;
  store_name: string;
  customer_name: string;
  phone: string;
  overdue_cents: number;
  overdue_count: number;
  max_days_late: number;
  last_contact_at: string | null;
  promised_on: string | null;
  broken_promise: boolean;
};
export type CollectionProtoInstallment = {
  id: string;
  sale_id: string;
  installment_number: number;
  due_on: string;
  amount_cents: number;
  boleto_url: string | null;
  digitable_line: string | null;
  written_off_at?: string | null;
  status?: string;
  paid_method?: string | null;
};
type Tab = { href: string; label: string; count?: number; active?: boolean };
type Props = {
  rows: CollectionProtoRow[];
  bySale: Map<string, CollectionProtoInstallment[]>;
  today: string;
  returnTo: string;
  openId?: string;
  canSend: boolean;
  whatsappOpen: boolean;
  emailReady: boolean;
  updatedAmount: (item: CollectionProtoInstallment) => number;
  reasonLabel: (row: CollectionProtoRow) => string;
  tabs: Tab[];
  searchPlaceholder?: string;
  searchValue?: string;
  savedFilters?: ReactNode;
};

const openHref = (base: string, id: string) => `${base}${base.includes("?") ? "&" : "?"}abrir=${encodeURIComponent(id)}`;

/** Earliest open installment of the row: the one whose due date the row talks about. */
function firstOpen(row: CollectionProtoRow, props: Props) {
  return (props.bySale.get(row.sale_id) ?? [])
    .filter((item) => item.status !== "paid" && item.status !== "cancelled")
    .sort((a, b) => a.due_on.localeCompare(b.due_on))[0];
}

/** Days late from the real due date; a future due date is "em dia", never "vence hoje". */
function Sla({ days, due, today }: { days: number; due?: string; today: string }) {
  if (due && due > today) return <span className="sla sla-ok">Vence {formatDay(due)}</span>;
  if (due === today || (!due && days === 0)) return <span className="sla sla-warn">Vence hoje</span>;
  const cls = days >= 31 ? "sla-bad" : days >= 8 ? "sla-warn" : "sla-ok";
  return (
    <span className={`sla ${cls}`}>
      {days} {days === 1 ? "dia" : "dias"} de atraso
    </span>
  );
}

function BillingActions({ item, props }: { item: CollectionProtoInstallment; props: Props }) {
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

function CollectionDrawer({ row, props }: { row: CollectionProtoRow; props: Props }) {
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
                      Parcela {item.installment_number} · {formatDay(item.due_on)}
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

export function CollectionProtoTable(props: Props) {
  const opened = props.openId ? props.rows.find((row) => row.sale_id === props.openId) : undefined;
  const activeTab = props.tabs.find((tab) => tab.active)?.label;
  const emptyTitle =
    activeTab === "Hoje"
      ? "Nenhuma cobrança para hoje"
      : activeTab === "Atrasados e acordos"
        ? "Nenhuma parcela vencida"
        : "Nenhuma parcela neste filtro";
  const emptyDescription =
    activeTab === "Hoje"
      ? "Não há parcelas vencidas nem vencendo hoje."
      : activeTab === "Atrasados e acordos"
        ? "Não há parcelas em atraso nesta carteira."
        : "As parcelas futuras sem boleto aparecem aqui para emissão antes do vencimento.";
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <nav className="tabs" aria-label="Abas de cobrança">
            {props.tabs.map((tab) => (
              <Link className={`tab${tab.active ? " active" : ""}`} href={tab.href} key={tab.href}>
                {tab.label}
                {tab.count != null && <span className="t-count">{tab.count}</span>}
              </Link>
            ))}
          </nav>
          <span style={{ flex: 1 }} />
          <form className="search-box" method="get">
            <Icon name="search" size={15} />
            <input
              className="input"
              type="search"
              name="q"
              defaultValue={props.searchValue}
              placeholder={props.searchPlaceholder ?? "Cliente, CPF ou loja"}
              aria-label="Buscar cobrança"
            />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </div>
        {props.rows.length === 0 ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="checkCircle" size={26} />
            </div>
            <h3>{emptyTitle}</h3>
            <p>{emptyDescription}</p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="tbl">
              <caption className="screen-reader-only">Fila de cobrança</caption>
              <thead>
                <tr>
                  <th>Cliente</th>
                  <th>Parcela</th>
                  <th className="r">Valor</th>
                  <th>Situação</th>
                  <th className="r">Ação</th>
                </tr>
              </thead>
              <tbody>
                {props.rows.map((row) => {
                  const items = props.bySale.get(row.sale_id) ?? [];
                  const first = firstOpen(row, props);
                  const late =
                    first && first.due_on < props.today
                      ? Math.round((Date.parse(`${props.today}T12:00:00Z`) - Date.parse(`${first.due_on}T12:00:00Z`)) / 86_400_000)
                      : Number(row.max_days_late);
                  return (
                    <tr key={row.sale_id}>
                      <td>
                        <div className="cell-main">{row.customer_name}</div>
                        <div className="cell-sub">
                          {row.store_name} · {row.phone || "sem telefone"}
                        </div>
                      </td>
                      <td>
                        {first ? `Parcela ${first.installment_number}` : `${row.overdue_count} parcela(s)`}
                        <div className="cell-sub">
                          {row.promised_on
                            ? `promessa para ${formatDay(row.promised_on)}`
                            : first && first.due_on > props.today
                              ? `vence ${formatDay(first.due_on)}`
                              : first?.due_on === props.today
                                ? "vence hoje"
                                : `venceu há ${late} ${late === 1 ? "dia" : "dias"}`}
                        </div>
                      </td>
                      <td className="r">
                        <span className="strong">{formatCents(Number(row.overdue_cents))}</span>
                        <div className="cell-sub">total aberto {formatCents(Number(row.overdue_cents))}</div>
                      </td>
                      <td>
                        <Sla days={late} due={first?.due_on} today={props.today} />
                        {row.broken_promise && <div className="cell-sub">Promessa não cumprida</div>}
                      </td>
                      <td className="r">
                        <Actions row={row} props={props} items={items} />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
      {opened && <CollectionDrawer row={opened} props={props} />}
    </>
  );
}

function MoreMenu({ row, item, props }: { row: CollectionProtoRow; item?: CollectionProtoInstallment; props: Props }) {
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

function Contact({ row, props, items }: { row: CollectionProtoRow; props: Props; items: CollectionProtoInstallment[] }) {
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

function Actions({ row, props, items }: { row: CollectionProtoRow; props: Props; items: CollectionProtoInstallment[] }) {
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

function LegacyDrawer({ row, props }: { row: CollectionProtoRow; props: Props }) {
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
            <Contact row={row} props={props} items={items} />
          </div>
          <div className="d-section">
            <h3>Parcelas</h3>
            <div className="mini-list">
              {items.length ? (
                items.map((item) => (
                  <div className="mini-row" key={item.id}>
                    <span>
                      Parcela {item.installment_number} · {formatDay(item.due_on)}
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
              <Link className="btn btn-sm" href="/operador/cobrancas/lembretes">
                Ver lembretes
              </Link>
              <a className="btn btn-sm" href={`/operador/cobranca/carta?venda=${row.sale_id}`}>
                Carta de cobrança (PDF)
              </a>
              <a className="btn btn-sm" href={`/operador/cobranca/carta?venda=${row.sale_id}&tipo=notificacao`}>
                Notificação (PDF)
              </a>
              {items[0] && <BillingActions item={items[0]} props={props} />}
            </div>
          </div>
          <div className="d-section">
            <h3>Registrar</h3>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Link className="btn btn-sm" href={`/operador/clientes?q=${encodeURIComponent(row.customer_name)}`}>
                <Icon name="clock" size={14} />
                Linha do tempo do cliente
              </Link>
              <Contact row={row} props={props} items={items} />
            </div>
          </div>
          {props.savedFilters && (
            <div className="d-section">
              <h3>Filtros salvos</h3>
              {props.savedFilters}
            </div>
          )}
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

const Drawer = LegacyDrawer;

// The legacy renderer remains below for rollback comparison while callers use CollectionProtoTable.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function LegacyCollectionProtoTable(props: Props) {
  const opened = props.openId ? props.rows.find((row) => row.sale_id === props.openId) : undefined;
  const activeTab = props.tabs.find((tab) => tab.active)?.label;
  const emptyTitle =
    activeTab === "Hoje"
      ? "Nenhuma cobrança para hoje"
      : activeTab === "Atrasados e acordos"
        ? "Nenhuma parcela vencida"
        : "Nenhuma parcela neste filtro";
  const emptyDescription =
    activeTab === "Hoje"
      ? "Não há parcelas vencidas nem vencendo hoje. Confira Todas as parcelas para emitir os boletos futuros que ainda faltam."
      : activeTab === "Atrasados e acordos"
        ? "Não há parcelas em atraso nesta carteira. As parcelas futuras ficam em Todas as parcelas."
        : "As parcelas futuras sem boleto aparecem aqui para emissão antes do vencimento.";
  return (
    <>
      <div className="card">
        <div className="toolbar">
          <nav className="tabs" aria-label="Abas de cobrança">
            {props.tabs.map((tab) => (
              <Link className={`tab${tab.active ? " active" : ""}`} href={tab.href} key={tab.href}>
                {tab.label}
                {tab.count != null && <span className="t-count">{tab.count}</span>}
              </Link>
            ))}
          </nav>
          <span style={{ flex: 1 }} />
          <form className="search-box" method="get">
            <Icon name="search" size={15} />
            <input
              className="input"
              type="search"
              name="q"
              defaultValue={props.searchValue}
              placeholder={props.searchPlaceholder ?? "Cliente, CPF ou loja"}
              aria-label="Buscar cobrança"
            />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </div>
        {props.rows.length === 0 ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="checkCircle" size={26} />
            </div>
            <h3>{emptyTitle}</h3>
            <p>{emptyDescription}</p>
          </div>
        ) : (
          <form>
            <div className="table-wrap">
              <table className="tbl">
                <caption className="screen-reader-only">Fila de cobrança</caption>
                <thead>
                  <tr>
                    <th>
                      <span className="screen-reader-only">Selecionar</span>
                    </th>
                    <th>Cliente</th>
                    <th>Parcela</th>
                    <th className="r">Valor</th>
                    <th>Situação</th>
                    <th className="r">Ação</th>
                  </tr>
                </thead>
                <tbody>
                  {props.rows.map((row) => {
                    const items = props.bySale.get(row.sale_id) ?? [];
                    const first = firstOpen(row, props);
                    const late =
                      first && first.due_on < props.today
                        ? Math.round((Date.parse(`${props.today}T12:00:00Z`) - Date.parse(`${first.due_on}T12:00:00Z`)) / 86_400_000)
                        : Number(row.max_days_late);
                    return (
                      <tr key={row.sale_id}>
                        <td>
                          <input type="checkbox" name="ids" value={row.sale_id} aria-label={`Selecionar ${row.customer_name}`} />
                        </td>
                        <td>
                          <div className="cell-main">{row.customer_name}</div>
                          <div className="cell-sub">
                            {row.store_name} · {row.phone || "sem telefone"}
                          </div>
                        </td>
                        <td>
                          {first ? `Parcela ${first.installment_number}` : `${row.overdue_count} parcela(s)`}
                          {Number(row.overdue_count) > 1 && first ? ` e mais ${Number(row.overdue_count) - 1}` : ""}
                          <div className="cell-sub">
                            {row.promised_on
                              ? `promessa para ${formatDay(row.promised_on)}`
                              : first && first.due_on > props.today
                                ? `vence ${formatDay(first.due_on)}`
                                : first?.due_on === props.today
                                  ? "vence hoje"
                                  : `venceu há ${late} ${late === 1 ? "dia" : "dias"}`}
                          </div>
                        </td>
                        <td className="r">
                          <span className="strong">{formatCents(Number(row.overdue_cents))}</span>
                          <div className="cell-sub">total aberto {formatCents(Number(row.overdue_cents))}</div>
                        </td>
                        <td>
                          <Sla days={late} due={first?.due_on} today={props.today} />
                          {row.broken_promise && <div className="cell-sub">Promessa não cumprida</div>}
                        </td>
                        <td className="r">
                          <Actions row={row} props={props} items={items} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="table-foot">
              <span>
                Selecione para enviar cobrança em lote, com prévia. Parcela paga, em acordo ou em perda é pulada no envio.{" "}
                <span className="kbd">J</span>/<span className="kbd">K</span> navega.
              </span>
            </div>
          </form>
        )}
      </div>
      {opened && <Drawer row={opened} props={props} />}
    </>
  );
}
