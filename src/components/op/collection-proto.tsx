import Link from "next/link";
import type { ReactNode } from "react";
import { Icon } from "@/components/op/icon";
import { formatCents, formatDay } from "@/lib/ui/labels";
import { firstOpen, Sla, CollectionDrawer, Actions } from "./collection-proto-row";
import { AdminBar, AdminPanel, AdminTable } from "@/components/operator/admin-ui";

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
  /** Original contractual date; due_on is the effective business-day date used by collection. */
  contractual_due_on?: string;
  amount_cents: number;
  boleto_url: string | null;
  digitable_line: string | null;
  written_off_at?: string | null;
  status?: string;
  paid_method?: string | null;
};

type Tab = { href: string; label: string; count?: number; active?: boolean };

export type Props = {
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
      <AdminPanel className="is-flush">
        <AdminBar>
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
              aria-label="Filtrar nesta lista"
            />
            <button className="btn btn-sm" type="submit">
              Buscar
            </button>
          </form>
        </AdminBar>
        {props.rows.length === 0 ? (
          <div className="empty">
            <div className="e-icon">
              <Icon name="checkCircle" size={26} />
            </div>
            <h3>{emptyTitle}</h3>
            <p>{emptyDescription}</p>
          </div>
        ) : (
          <AdminTable label="Fila de cobrança" scroll>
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
                        {first && (
                          <>
                            Vencimento contratado: {formatDay(first.contractual_due_on ?? first.due_on)} · Vencimento efetivo:{" "}
                            {formatDay(first.due_on)}
                            <br />
                          </>
                        )}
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
          </AdminTable>
        )}
      </AdminPanel>
      {opened && <CollectionDrawer row={opened} props={props} />}
    </>
  );
}
