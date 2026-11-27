"use client";

import { TableScroll } from "@/components/ui/data-table";
import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { assignApplication } from "@/app/actions/improvements";
import { assignApplications } from "@/app/actions/credit-lists";
import { CsvButton } from "@/components/operator/csv-button";

export type TableRow = {
  id: string; protocol: string; customer: string; cpf: string; store: string; storeId: string; amount: string; terms: string;
  status: string; statusLabel: string; statusClass: string; sentAt: string; sentLabel: string; assigned: "me" | "other" | null; analyst: string; open: boolean;
};
const COLUMNS = [["store", "Loja"], ["amount", "Valor"], ["assigned", "Analista"], ["status", "Situação"], ["sent", "Quando"]] as const;

/** Dense table with a fixed header, row selection for bulk assignment, column choice and a side preview. Data comes loaded from the page. */
export function ApplicationsTable({ rows, canCredit, userId, returnTo }: { rows: TableRow[]; canCredit: boolean; userId: string; returnTo: string }) {
  const [hidden, setHidden] = useState<string[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [previewId, setPreviewId] = useState<string | null>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement | null>(null);
  const previewTitle = useId();
  const selected = rows.filter((row) => row.open && picked.includes(row.id));
  const preview = rows.find((row) => row.id === previewId) ?? null;
  const returnContext = new URLSearchParams({ queue_return: returnTo });
  const show = (key: string) => !hidden.includes(key);
  const close = () => dialog.current?.close();
  useEffect(() => {
    const panel = dialog.current;
    if (!preview) panel?.close();
    else if (panel && !panel.open) {
      panel.showModal();
      closeRef.current?.focus();
    }
  }, [preview]);
  return <>
    <div className="sl-bar" role="toolbar" aria-label="Ações da lista">
      {canCredit && selected.length > 0 && <form action={assignApplications} id="sl-assign" className="sl-assign">
        <input type="hidden" name="return_to" value={returnTo} />
        {selected.map(({ id }) => <input key={id} type="hidden" name="application_id" value={id} />)}
        <button className="ob-btn is-dark" type="submit">Assumir selecionadas ({selected.length})</button>
      </form>}
      <details className="sl-cols"><summary className="ob-btn">Colunas</summary>
        <div className="sl-cols-menu" role="group" aria-label="Colunas visíveis">{COLUMNS.map(([key, label]) => <label key={key}><input type="checkbox" checked={show(key)} onChange={() => setHidden((current) => current.includes(key) ? current.filter((item) => item !== key) : [...current, key])} /> {label}</label>)}</div></details>
      <CsvButton filename="solicitacoes.csv" label="Exportar esta página (CSV)" rows={[["Protocolo", "Cliente", "Loja", "Valor", "Condição", "Situação", "Analista", "Enviada em"], ...rows.map((row) => [row.protocol, row.customer, row.store, row.amount, row.terms, row.statusLabel, row.analyst, row.sentAt])]} />
    </div>
    <TableScroll label="Solicitações encontradas" className="sl-scroll"><table className="sl-table">
      <thead><tr>
        {canCredit && <th className="sl-check"><span className="screen-reader-only">Selecionar</span><input type="checkbox" aria-label="Selecionar todas desta página" checked={selected.length > 0 && selected.length === rows.filter((row) => row.open).length} onChange={(event) => setPicked(event.target.checked ? rows.filter((row) => row.open).map((row) => row.id) : [])} /></th>}
        <th>Cliente</th>{show("store") && <th>Loja</th>}{show("amount") && <th>Valor</th>}{show("assigned") && <th>Analista</th>}{show("status") && <th>Situação</th>}{show("sent") && <th>Quando</th>}
      </tr></thead>
      <tbody>{rows.map((row) => <tr key={row.id} className={previewId === row.id ? "is-active" : undefined} onClick={(event) => { if ((event.target as HTMLElement).closest("a,input,label,button")) return; opener.current = event.currentTarget.querySelector<HTMLButtonElement>(".sl-name"); setPreviewId(row.id); }}>
        {canCredit && <td className="sl-check">{row.open ? <input type="checkbox" aria-label={`Selecionar ${row.customer}`} checked={picked.includes(row.id)} onChange={(event) => setPicked((current) => event.target.checked ? [...current, row.id] : current.filter((id) => id !== row.id))} /> : null}</td>}
        <td><button type="button" className="sl-name" aria-haspopup="dialog" onClick={(event) => { opener.current = event.currentTarget; setPreviewId(row.id); }}><b>{row.customer}</b><small>{row.protocol}</small></button></td>
        {show("store") && <td>{row.store}</td>}{show("amount") && <td><b>{row.amount}</b><small>{row.terms}</small></td>}
        {show("assigned") && <td>{row.assigned === "me" ? "Você" : row.analyst || "—"}</td>}
        {show("status") && <td><span className={`status-pill ${row.statusClass}`}>{row.statusLabel}</span></td>}
        {show("sent") && <td className="sl-when"><time dateTime={row.sentAt}>{row.sentLabel}</time></td>}
      </tr>)}</tbody>
    </table></TableScroll>
    <dialog ref={dialog} className="sl-drawer" aria-labelledby={previewTitle} onClose={() => { setPreviewId(null); opener.current?.focus(); }}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}>
      {preview && <div className="sl-drawer-body">
        <div className="sl-drawer-head"><h2 id={previewTitle}>{preview.customer}</h2><button ref={closeRef} type="button" className="ob-chip" onClick={close}>Fechar</button></div>
        <p className="ob-label">{preview.protocol} · CPF {preview.cpf} · {preview.store}</p>
        <strong className="ob-big">{preview.amount}</strong>
        <p className="ob-label">{preview.terms}</p>
        <ul className="sl-events"><li><span className={`status-pill ${preview.statusClass}`}>{preview.statusLabel}</span></li><li>Enviada {preview.sentLabel}</li><li>{preview.assigned === "me" ? "Assumida por você" : preview.assigned === "other" ? `Assumida por ${preview.analyst || "outra pessoa da equipe"}` : "Sem analista"}</li></ul>
        <div className="sl-drawer-acts">
          {canCredit && preview.open && <Link className="ob-btn is-dark" href={`/operador/analise?id=${preview.id}&${returnContext}`}>Analisar</Link>}
          {canCredit && preview.open && preview.assigned !== "me" && <form action={assignApplication}><input type="hidden" name="application_id" value={preview.id} /><input type="hidden" name="user_id" value={userId} /><button className="ob-btn" type="submit">Assumir</button></form>}
          {canCredit && preview.open && <Link className="ob-btn" href={`/operador/solicitacoes/${preview.id}?${returnContext}&pedir=documentos#analise`}>Pedir documento</Link>}
          <Link className="ob-btn" href={`/operador/solicitacoes/${preview.id}?${returnContext}`}>Abrir completa</Link>
          <Link className="ob-btn" href={`/operador/lojas/${preview.storeId}`}>Ver a loja</Link>
        </div>
      </div>}
    </dialog>
  </>;
}
