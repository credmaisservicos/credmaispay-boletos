"use client";

import { assignApplication } from "@/app/actions/improvements";
import { assignApplications } from "@/app/actions/credit-lists";
import { AdminBadge, AdminTable } from "@/components/operator/admin-ui";
import { AdminCsvButton } from "@/components/operator/admin-csv-button";
import Link from "next/link";
import { useState } from "react";
import { hideCpf } from "@/lib/ui/masks";

export type ApplicationRow = {
  id: string;
  protocol: string;
  customer: string;
  cpf: string;
  store: string;
  storeId: string;
  amount: string;
  terms: string;
  status: string;
  statusLabel: string;
  sentAt: string;
  sentLabel: string;
  assigned: "me" | "other" | null;
  analyst: string;
  open: boolean;
};

const FIELDS = [
  ["store", "Loja"],
  ["amount", "Proposta"],
  ["analyst", "Analista"],
  ["status", "Situação"],
  ["sent", "Recebida"],
] as const;

function statusTone(status: string): "neutral" | "info" | "success" | "warning" | "danger" {
  if (["approved", "sale_completed"].includes(status)) return "success";
  if (["submitted", "in_review", "needs_information"].includes(status)) return "warning";
  if (["rejected", "cancelled"].includes(status)) return "danger";
  return "neutral";
}

export function OperatorApplicationTable({
  rows,
  canCredit,
  userId,
  returnTo,
}: {
  rows: ApplicationRow[];
  canCredit: boolean;
  userId: string;
  returnTo: string;
}) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [selected, setSelected] = useState<string[]>([]);
  const available = rows.filter((row) => row.open);
  const picked = available.filter((row) => selected.includes(row.id));
  const visible = (key: string) => !hidden.includes(key);
  const toggleColumn = (key: string) =>
    setHidden((current) => (current.includes(key) ? current.filter((field) => field !== key) : [...current, key]));
  const csvRows = [
    ["Protocolo", "Cliente", "Loja", "Valor", "Condição", "Situação", "Analista", "Recebida em"],
    ...rows.map((row) => [row.protocol, row.customer, row.store, row.amount, row.terms, row.statusLabel, row.analyst, row.sentAt]),
  ];

  return (
    <div className="oat-table-area a2-panel is-flush">
      <div className="oat-table-tools">
        {canCredit && (
          <details className="oat-columns">
            <summary className="a2-button is-secondary">Colunas</summary>
            <fieldset>
              <legend className="screen-reader-only">Colunas visíveis</legend>
              {FIELDS.map(([key, label]) => (
                <label key={key}>
                  <input type="checkbox" checked={visible(key)} onChange={() => toggleColumn(key)} />
                  {label}
                </label>
              ))}
            </fieldset>
          </details>
        )}
        <AdminCsvButton filename="solicitacoes.csv" label="Exportar página" rows={csvRows} />
        {canCredit && picked.length > 0 && (
          <form action={assignApplications} className="oat-bulk-form">
            <input type="hidden" name="return_to" value={returnTo} />
            {picked.map((row) => (
              <input key={row.id} type="hidden" name="application_id" value={row.id} />
            ))}
            <button className="a2-button is-primary" type="submit">
              Assumir selecionadas ({picked.length})
            </button>
          </form>
        )}
      </div>
      <AdminTable label="Solicitações encontradas" scroll>
        <thead>
          <tr>
            {canCredit && (
              <th className="oat-check">
                <input
                  type="checkbox"
                  aria-label="Selecionar todas as fichas abertas desta página"
                  checked={available.length > 0 && picked.length === available.length}
                  onChange={(event) => setSelected(event.target.checked ? available.map((row) => row.id) : [])}
                />
              </th>
            )}
            <th>Cliente</th>
            {visible("store") && <th>Loja</th>}
            {visible("amount") && <th>Proposta</th>}
            {visible("analyst") && <th>Analista</th>}
            {visible("status") && <th>Situação</th>}
            {visible("sent") && <th>Recebida</th>}
            <th>
              <span className="screen-reader-only">Ações</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              {canCredit && (
                <td className="oat-check">
                  {row.open && (
                    <input
                      type="checkbox"
                      aria-label={`Selecionar ${row.customer}`}
                      checked={selected.includes(row.id)}
                      onChange={(event) =>
                        setSelected((current) => (event.target.checked ? [...current, row.id] : current.filter((id) => id !== row.id)))
                      }
                    />
                  )}
                </td>
              )}
              <td>
                <Link className="oat-customer" href={`/operador/solicitacoes/${row.id}?queue_return=${encodeURIComponent(returnTo)}`}>
                  <strong>{row.customer}</strong>
                  <small>
                    {row.protocol} · CPF {hideCpf(row.cpf)}
                  </small>
                </Link>
              </td>
              {visible("store") && (
                <td>
                  <Link href={`/operador/lojas/${row.storeId}`}>{row.store}</Link>
                </td>
              )}
              {visible("amount") && (
                <td>
                  <strong className="block">{row.amount}</strong>
                  <small className="block">{row.terms}</small>
                </td>
              )}
              {visible("analyst") && <td>{row.assigned === "me" ? "Você" : row.analyst || "Sem responsável"}</td>}
              {visible("status") && (
                <td>
                  <AdminBadge tone={statusTone(row.status)}>{row.statusLabel}</AdminBadge>
                </td>
              )}
              {visible("sent") && (
                <td>
                  <time dateTime={row.sentAt}>{row.sentLabel}</time>
                </td>
              )}
              <td className="oat-actions">
                <Link
                  className="btn btn-sm btn-primary"
                  href={`/operador/solicitacoes/${row.id}?queue_return=${encodeURIComponent(returnTo)}`}
                >
                  Abrir ficha
                </Link>
                {canCredit && row.open && row.assigned !== "me" && (
                  <form action={assignApplication}>
                    <input type="hidden" name="application_id" value={row.id} />
                    <input type="hidden" name="user_id" value={userId} />
                    <button type="submit" className="oat-assign">
                      Assumir
                    </button>
                  </form>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </AdminTable>
    </div>
  );
}
