import { AlertTriangle, CheckCircle2 } from "lucide-react";

/**
 * Readable view of the provider results. The provider shape varies per item, so this walks the data: score and
 * band, Receita situation, lists of restrictions/protests (creditor, amount, date) and the remaining plain fields.
 */
type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Row = { [key: string]: Json };
const isRow = (value: Json | undefined): value is Row => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const LIST_KEY = /pendenc|restric|debito|protesto|negativ|ocorrenc|cheque|ccf|processo|registro|divida|spc|serasa|scpc|cadin|titulo/i;
const human = (key: string) => key.replace(/[_-]+/g, " ").replace(/^./, (char) => char.toUpperCase());
const money = (value: Json) => {
  const number = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3})/g, "").replace(",", ".")) : Number.NaN;
  return Number.isFinite(number) ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(number) : String(value ?? "—");
};
const text = (value: Json | undefined) => value === null || value === undefined ? "—" : typeof value === "boolean" ? (value ? "Sim" : "Não") : typeof value === "object" ? "" : String(value);
const findKey = (row: Row, pattern: RegExp) => Object.keys(row).find((key) => pattern.test(key) && !isRow(row[key]) && !Array.isArray(row[key]));

/** First scalar whose key matches, searching nested objects (not lists). */
function deepFind(data: Json, pattern: RegExp, depth = 0): Json | undefined {
  if (!isRow(data) || depth > 4) return undefined;
  const key = findKey(data, pattern);
  if (key && data[key] !== null && data[key] !== "") return data[key];
  for (const value of Object.values(data)) { const found = deepFind(value, pattern, depth + 1); if (found !== undefined) return found; }
  return undefined;
}

/** Lists of records under keys that look like restrictions, protests, debts... */
function collectLists(data: Json, path = "", out: { label: string; rows: Row[] }[] = [], depth = 0) {
  if (!isRow(data) || depth > 4) return out;
  for (const [key, value] of Object.entries(data)) {
    if (Array.isArray(value) && LIST_KEY.test(key)) out.push({ label: human(path ? `${path} ${key}` : key), rows: value.filter(isRow) });
    else if (isRow(value)) collectLists(value, LIST_KEY.test(key) ? key : path, out, depth + 1);
  }
  return out;
}

function ListTable({ label, rows }: { label: string; rows: Row[] }) {
  if (!rows.length) return <p className="sale-complete-note !my-1"><CheckCircle2 size={14} /> {label}: nenhuma ocorrência.</p>;
  const sample = rows[0];
  const creditor = findKey(sample, /credor|empresa|informante|cartorio|origem|razao|nome|banco|tribunal|orgao/i);
  const amount = findKey(sample, /valor|montante|saldo|quantia/i);
  const date = findKey(sample, /data|vencimento|inclusao|ocorrencia|distribuicao/i);
  const other = Object.keys(sample).filter((key) => ![creditor, amount, date].includes(key) && !isRow(sample[key]) && !Array.isArray(sample[key])).slice(0, 2);
  return <div className="mb-2">
    <p className="font-bold text-[13px]"><AlertTriangle size={13} className="mr-1 inline text-[var(--bad)]" />{label}: {rows.length}</p>
    <div className="overflow-x-auto"><table className="data-table min-w-[480px]">
      <thead><tr>{creditor && <th>Credor / origem</th>}{amount && <th>Valor</th>}{date && <th>Data</th>}{other.map((key) => <th key={key}>{human(key)}</th>)}</tr></thead>
      <tbody>{rows.slice(0, 100).map((row, index) => <tr key={index}>
        {creditor && <td>{text(row[creditor])}</td>}{amount && <td className="font-bold">{money(row[amount])}</td>}{date && <td>{text(row[date])}</td>}
        {other.map((key) => <td key={key}>{text(row[key])}</td>)}
      </tr>)}</tbody>
    </table></div>
  </div>;
}

export type BureauResult = { item: string; erro: Json; dados: Json };

export function BureauResultView({ results, names }: { results: unknown; names: Record<string, string> }) {
  const list = (Array.isArray(results) ? results : []) as BureauResult[];
  if (!list.length) return <p className="empty-state">Sem dados retornados.</p>;
  return <div className="grid gap-3">{list.map((result, index) => {
    const data = result.dados;
    const score = deepFind(data, /^(score|pontuacao|score_valor|valor_score)$/i) ?? deepFind(data, /score/i);
    const band = deepFind(data, /faixa|classificacao|risco|rating|nivel/i);
    const situation = deepFind(data, /situacao|status_cpf|status_cadastral/i);
    const lists = collectLists(data);
    const plain = isRow(data) ? Object.entries(data).filter(([, value]) => !isRow(value) && !Array.isArray(value)).slice(0, 24) : [];
    return <section key={`${result.item}-${index}`} className="detail-card">
      <div className="flex flex-wrap items-start justify-between gap-2"><h3>{names[result.item] ?? human(result.item || "Resultado")}</h3>
        {result.erro ? <span className="status-pill status-declined">Não retornou</span> : null}</div>
      {result.erro ? <p className="text-muted text-[12px]">{typeof result.erro === "string" ? result.erro : "O provedor não conseguiu consultar este item."}</p> : <>
        {(score !== undefined || band !== undefined || situation !== undefined) && <dl className="cpf-result-grid">
          {score !== undefined && <div><dt>Score</dt><dd>{text(score)}</dd></div>}
          {band !== undefined && <div><dt>Faixa</dt><dd>{text(band)}</dd></div>}
          {situation !== undefined && <div><dt>Situação</dt><dd>{text(situation)}</dd></div>}
        </dl>}
        {lists.map((entry) => <ListTable key={entry.label} label={entry.label} rows={entry.rows} />)}
        {plain.length > 0 && <dl className="cpf-result-grid">{plain.map(([key, value]) => <div key={key}><dt>{human(key)}</dt><dd>{text(value)}</dd></div>)}</dl>}
        {typeof data === "string" && <p>{data}</p>}
        <details className="mt-2"><summary className="text-[12px] text-muted disclosure-button">Ver dados completos</summary><pre className="overflow-x-auto whitespace-pre-wrap text-[11px]">{JSON.stringify(data, null, 2)}</pre></details>
      </>}
    </section>;
  })}</div>;
}
