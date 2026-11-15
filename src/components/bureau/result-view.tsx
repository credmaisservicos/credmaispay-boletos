import { AlertTriangle, CheckCircle2 } from "lucide-react";

type Json = null | boolean | number | string | Json[] | { [key: string]: Json };
type Row = { [key: string]: Json };
type BureauResult = { item: string; erro: Json; dados: Json };

function isRow(value: unknown): value is Row {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

const LIST_KEY = /pendenc|restric|debito|protesto|negativ|ocorrenc|cheque|ccf|processo|registro|divida|spc|serasa|scpc|cadin|titulo/i;
const MONEY_KEY = /valor|montante|saldo|quantia|limite|renda|parcela|debito|divida/i;
const DATE_KEY = /data|vencimento|inclusao|ocorrencia|distribuicao|consulta|atualizacao/i;
const LABELS: Record<string, string> = {
  cpf: "CPF", cnpj: "CNPJ", rg: "RG", uf: "UF", cep: "CEP", score: "Score de crédito",
  pontuacao: "Pontuação", faixa: "Faixa de risco", classificacao: "Classificação",
  situacao: "Situação", status_cpf: "Situação do CPF", status_cadastral: "Situação cadastral",
  nome: "Nome", nome_completo: "Nome completo", data_nascimento: "Data de nascimento",
  data_consulta: "Data da consulta", telefone: "Telefone", celular: "Celular", email: "E-mail",
  logradouro: "Endereço", numero: "Número", bairro: "Bairro", cidade: "Cidade",
  credor: "Credor", origem: "Origem", valor: "Valor", valor_total: "Valor total",
  vencimento: "Vencimento", quantidade: "Quantidade", descricao: "Descrição", mensagem: "Mensagem",
};

function normalizedKey(key: string) {
  return key.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "");
}

function human(key: string) {
  const normalized = normalizedKey(key);
  return LABELS[normalized] ?? key.replace(/([a-z0-9])([A-Z])/g, "$1 $2").replace(/[_-]+/g, " ").replace(/^./, (char) => char.toUpperCase());
}

function money(value: Json) {
  const number = typeof value === "number" ? value : typeof value === "string"
    ? Number(value.replace(/[^\d,.-]/g, "").replace(/\.(?=\d{3})/g, "").replace(",", "."))
    : Number.NaN;
  return Number.isFinite(number) ? new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(number) : String(value ?? "—");
}

function formatDate(value: string) {
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  const date = dateOnly ? new Date(Date.UTC(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))) : new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return new Intl.DateTimeFormat("pt-BR", {
    dateStyle: "medium", ...(dateOnly ? { timeZone: "UTC" } : { timeZone: "America/Sao_Paulo" }),
  }).format(date);
}

function valueText(key: string, value: Json) {
  if (value === null || value === "") return "Não informado";
  if (typeof value === "boolean") return value ? "Sim" : "Não";
  if (typeof value === "object") return "";
  if (MONEY_KEY.test(normalizedKey(key))) return money(value);
  if (DATE_KEY.test(normalizedKey(key)) && typeof value === "string" && /^\d{4}-\d{2}-\d{2}/.test(value)) return formatDate(value);
  return String(value);
}

function findKey(row: Row, pattern: RegExp) {
  return Object.keys(row).find((key) => pattern.test(normalizedKey(key)) && !isRow(row[key]) && !Array.isArray(row[key]));
}

function deepFind(data: Json, pattern: RegExp, depth = 0): Json | undefined {
  if (!isRow(data) || depth > 4) return undefined;
  const key = findKey(data, pattern);
  if (key && data[key] !== null && data[key] !== "") return data[key];
  for (const value of Object.values(data)) {
    const found = deepFind(value, pattern, depth + 1);
    if (found !== undefined) return found;
  }
  return undefined;
}

function Field({ label, value }: { label: string; value: Json }) {
  return <div className="min-w-0 rounded-xl bg-[var(--surface-soft)] p-3">
    <span className="block text-xs text-muted">{label}</span>
    <span className="mt-1 block break-words text-sm font-semibold">{valueText(label, value)}</span>
  </div>;
}

function ListTable({ label, rows }: { label: string; rows: Row[] }) {
  if (!rows.length) return <p className="my-1 flex items-center gap-2 text-sm text-muted"><CheckCircle2 size={15} aria-hidden="true" />Nenhuma ocorrência de {label.toLocaleLowerCase("pt-BR")}.</p>;
  const sample = rows[0];
  const creditor = findKey(sample, /credor|empresa|informante|cartorio|origem|razao|nome|banco|tribunal|orgao/);
  const amount = findKey(sample, /valor|montante|saldo|quantia/);
  const date = findKey(sample, /data|vencimento|inclusao|ocorrencia|distribuicao/);
  const other = Object.keys(sample).filter((key) => ![creditor, amount, date].includes(key) && !isRow(sample[key]) && !Array.isArray(sample[key])).slice(0, 2);
  if (!creditor && !amount && !date && !other.length) return <section className="min-w-0 rounded-xl border border-[var(--line)] p-3 sm:col-span-2 xl:col-span-3"><h4 className="mb-2 text-sm font-bold">{label} <span className="text-muted">{rows.length}</span></h4><StructuredData data={rows} depth={1} /></section>;
  return <section className="min-w-0 rounded-xl border border-[var(--line)] p-3 sm:col-span-2 xl:col-span-3" aria-label={label}>
    <h4 className="mb-2 flex items-center gap-2 text-sm font-bold"><AlertTriangle size={15} className="text-[var(--bad)]" aria-hidden="true" />{label} <span className="text-muted">{rows.length}</span></h4>
    <div className="overflow-x-auto"><table className="data-table min-w-[480px]">
      <thead><tr>{creditor && <th>Credor / origem</th>}{amount && <th>Valor</th>}{date && <th>Data</th>}{other.map((key) => <th key={key}>{human(key)}</th>)}</tr></thead>
      <tbody>{rows.slice(0, 100).map((row, index) => <tr key={index}>
        {creditor && <td>{valueText(creditor, row[creditor])}</td>}
        {amount && <td className="font-bold">{money(row[amount])}</td>}
        {date && <td>{valueText(date, row[date])}</td>}
        {other.map((key) => <td key={key}>{valueText(key, row[key])}</td>)}
      </tr>)}</tbody>
    </table></div>
    {rows.length > 100 && <p className="mt-2 text-xs text-muted">Exibindo 100 de {rows.length} ocorrências.</p>}
  </section>;
}

function StructuredData({ data, depth = 0, exclude = new Set<string>() }: { data: Json; depth?: number; exclude?: Set<string> }) {
  if (depth > 3) return <details className="min-w-0"><summary className="disclosure-button">Ver grupo detalhado</summary><pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(data, null, 2)}</pre></details>;
  if (Array.isArray(data)) {
    const rows = data.filter(isRow);
    if (rows.length && rows.length === data.length) return <div className="grid gap-2 sm:grid-cols-2">{rows.slice(0, 100).map((row, index) => <div key={index} className="rounded-xl border border-[var(--line)] p-3"><StructuredData data={row} depth={depth + 1} /></div>)}</div>;
    return data.length ? <ul className="grid gap-2 sm:grid-cols-2">{data.slice(0, 100).map((value, index) => <li key={index} className="min-w-0 rounded-xl bg-[var(--surface-soft)] p-3 text-sm break-words">{isRow(value) || Array.isArray(value) ? <StructuredData data={value} depth={depth + 1} /> : valueText("", value)}</li>)}</ul> : <p className="text-sm text-muted">Nenhum dado retornado.</p>;
  }
  if (!isRow(data)) return <p className="text-sm break-words">{valueText("", data)}</p>;
  const entries = Object.entries(data).filter(([key, value]) => !exclude.has(key) && value !== null && value !== "");
  if (!entries.length) return <p className="text-sm text-muted">Nenhum detalhe adicional.</p>;
  return <div className="grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-3">
    {entries.map(([key, value]) => {
      const label = human(key);
      if (Array.isArray(value)) {
        const rows = value.filter(isRow);
        if (LIST_KEY.test(normalizedKey(key))) return <div key={key} className="sm:col-span-2 xl:col-span-3"><ListTable label={label} rows={rows} /></div>;
        if (rows.length && rows.length === value.length) return <div key={key} className="min-w-0 rounded-xl border border-[var(--line)] p-3 sm:col-span-2 xl:col-span-3"><h4 className="mb-2 text-sm font-bold">{label} <span className="text-muted">{rows.length}</span></h4><StructuredData data={value} depth={depth + 1} /></div>;
        return <div key={key} className="min-w-0 rounded-xl border border-[var(--line)] p-3 sm:col-span-2 xl:col-span-3"><h4 className="mb-2 text-sm font-bold">{label}</h4><StructuredData data={value} depth={depth + 1} /></div>;
      }
      if (isRow(value)) return <div key={key} className="min-w-0 rounded-xl border border-[var(--line)] p-3 sm:col-span-2 xl:col-span-3"><h4 className="mb-2 text-sm font-bold">{label}</h4><StructuredData data={value} depth={depth + 1} /></div>;
      return <Field key={key} label={label} value={value} />;
    })}
  </div>;
}

export function BureauResultView({ results, names }: { results: unknown; names: Record<string, string> }) {
  const list = (Array.isArray(results) ? results.filter(isRow) : []) as BureauResult[];
  if (!list.length) return <p className="empty-state">Sem dados retornados.</p>;
  return <div className="grid grid-cols-1 items-start gap-3 md:grid-cols-2 2xl:grid-cols-3">{list.map((result, index) => {
    const data = result.dados;
    const score = deepFind(data, /^(score|pontuacao|score_valor|valor_score)$/);
    const band = deepFind(data, /faixa|classificacao|risco|rating|nivel/);
    const situation = deepFind(data, /situacao|status_cpf|status_cadastral/);
    const summary = [score !== undefined && ["Score", score], band !== undefined && ["Faixa", band], situation !== undefined && ["Situação", situation]].filter(Boolean) as [string, Json][];
    const rootSummaryKeys = new Set(isRow(data) ? Object.keys(data).filter((key) => /^(score|pontuacao|score_valor|valor_score|faixa|classificacao|risco|rating|nivel|situacao|status_cpf|status_cadastral)$/i.test(normalizedKey(key))) : []);
    const name = names[result.item] ?? human(result.item || "Resultado");
    return <section key={`${result.item}-${index}`} className="detail-card min-w-0" aria-labelledby={`bureau-result-${index}`}>
      <header className="flex min-w-0 flex-wrap items-start justify-between gap-2">
        <h3 id={`bureau-result-${index}`} className="min-w-0 break-words">{name}</h3>
        {result.erro ? <span className="status-pill status-declined">Sem retorno</span> : <span className="status-pill status-approved">Resultado</span>}
      </header>
      {result.erro ? <p className="text-sm text-muted">{typeof result.erro === "string" ? result.erro : "O provedor não conseguiu consultar este item."}</p> : <>
        <section aria-label="Informações rápidas"><h4 className="mb-2 text-sm font-bold">Informações rápidas</h4>{summary.length > 0 ? <div className="cpf-result-grid">{summary.map(([label, value]) => <Field key={label} label={label} value={value} />)}</div> : <p className="text-sm text-muted">Este item não trouxe score, classificação ou situação resumida.</p>}</section>
        <section aria-label="Detalhes do resultado"><h4 className="mb-2 text-sm font-bold">Detalhes do resultado</h4><StructuredData data={data} exclude={rootSummaryKeys} /></section>
        {data !== null && <details className="min-w-0 border-t border-[var(--line)] pt-2">
          <summary className="disclosure-button text-xs text-muted">Dados técnicos do provedor</summary>
          <pre className="mt-2 max-h-80 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(data, null, 2)}</pre>
        </details>}
      </>}
    </section>;
  })}</div>;
}
