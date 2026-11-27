import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";

const cents = z.string().regex(/^\d+$/);
const count = z.number().int().nonnegative();
export const networkComparisonSchema = z.array(z.object({
  store_id: z.uuid(), store_name: z.string(), neighborhood: z.string().nullable(), is_head_office: z.boolean(),
  sale_count: count, sale_cents: cents, retail_count: count, retail_cents: cents,
  decided_count: count, approved_count: count, advance_count: count, advance_cents: cents, late_sales: count,
}).refine(unit => unit.approved_count <= unit.decided_count));

export const networkCreditSchema = z.array(z.object({
  id: z.uuid(), store_id: z.uuid(), store_name: z.string(),
  source: z.enum(["advance", "entry", "installment", "agreement"]),
  completed_at: z.iso.datetime({ offset: true }).refine(value => Number.isFinite(Date.parse(value))),
  amount_cents: cents,
})).max(5000);

export function networkApprovalRate(approved: number, decided: number) {
  return decided > 0 ? new Intl.NumberFormat("pt-BR", { style: "percent", maximumFractionDigits: 1 }).format(approved / decided) : null;
}

export function exactNetworkMoney(value: string | bigint, decimal = ".") {
  const amount = BigInt(value);
  const centsPerReal = BigInt(100);
  return `${amount / centsPerReal}${decimal}${String(amount % centsPerReal).padStart(2, "0")}`;
}

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:T]/g, "").slice(0, 14);
const memoLabels = { entry: "Entrada", installment: "Parcela", agreement: "Acordo", advance: "Antecipação" } as const;

type OfxScope = { account_id: string; network: boolean; starts_at: string; ends_at: string };

export function networkCreditsOfx(scope: OfxScope, rows: z.infer<typeof networkCreditSchema>, now: string) {
  const accountId = `${scope.network ? "R" : "U"}${createHash("sha256").update(scope.account_id).digest("hex").slice(0, 21)}`;
  const transactions = rows.map(row => {
    const memo = `${memoLabels[row.source]} - ${row.store_name}`.replace(/[<>&\u0000-\u001f\u007f]/g, " ").slice(0, 100);
    return `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>${stamp(row.completed_at)}<TRNAMT>${exactNetworkMoney(row.amount_cents)}<FITID>${row.id}<MEMO>${memo}</STMTTRN>`;
  }).join("\n");
  const credits = rows.reduce((sum, row) => sum + BigInt(row.amount_cents), BigInt(0));
  // The OFX account identifies this report. Its balance is the sum of the exported credits.
  return `OFXHEADER:100
DATA:OFXSGML
VERSION:102
SECURITY:NONE
ENCODING:UTF-8
CHARSET:NONE
COMPRESSION:NONE
OLDFILEUID:NONE
NEWFILEUID:NONE

<OFX><SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>${stamp(now)}<LANGUAGE>POR</SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS><STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>CREDMAISPAY<ACCTID>${accountId}<ACCTTYPE>CHECKING</BANKACCTFROM>
<BANKTRANLIST><DTSTART>${scope.starts_at}<DTEND>${scope.ends_at}
${transactions}
</BANKTRANLIST><LEDGERBAL><BALAMT>${exactNetworkMoney(credits)}<DTASOF>${scope.ends_at}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>
`;
}
