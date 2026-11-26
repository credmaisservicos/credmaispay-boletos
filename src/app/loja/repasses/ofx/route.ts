import { getAccessContext } from "@/lib/auth/access";
import { auditDataExport } from "@/lib/csv";
import { storeCan } from "@/lib/store/permissions";
import { loadStorePayouts, readPayoutFilters } from "@/lib/queries/payouts";
import { payoutSourceLabel } from "@/lib/ui/labels";

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:T]/g, "").slice(0, 14);
const escape = (text: string) => text.replace(/[<>&]/g, " ");

/** Completed payouts of the store as an OFX statement (imports into banks and accounting software). */
export async function GET(request: Request) {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id || !storeCan(context.membership, "repasses_ler") || !storeCan(context.membership, "financeiro_exportar")) return new Response("Acesso negado.", { status: 403 });
  const result = await loadStorePayouts(context.client, readPayoutFilters({ filtro: "concluidos" }));
  if (result.error?.code === "54000" || result.rows.length > 5000) return new Response("O histórico passa de 5.000 registros. Exporte um período em CSV. Nenhum OFX parcial foi gerado.", { status: 413 });
  if (result.error?.code === "42501") return new Response("Acesso negado.", { status: 403 });
  const rows = result.rows.flatMap(row => row.completed_at && Number.isFinite(Date.parse(row.completed_at)) ? [{ ...row, creditedAt: row.completed_at }] : []);
  if (result.error || rows.length !== result.count) return new Response("Não foi possível confirmar todos os créditos. Nenhum OFX parcial foi gerado.", { status: 503 });
  rows.sort((first, second) => Date.parse(first.creditedAt) - Date.parse(second.creditedAt) || first.id.localeCompare(second.id));
  const first = rows[0]?.creditedAt ?? new Date().toISOString(), last = rows.at(-1)?.creditedAt ?? new Date().toISOString();
  const transactions = rows.map((row) => `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>${stamp(row.creditedAt)}<TRNAMT>${(Number(row.amount_cents) / 100).toFixed(2)}<FITID>${row.id}<MEMO>${escape(`Repasse CredMaisPay - ${payoutSourceLabel(row.source, row.installment_number)}`)}</STMTTRN>`).join("\n");
  const body = `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nSECURITY:NONE\nENCODING:UTF-8\nCHARSET:NONE\nCOMPRESSION:NONE\nOLDFILEUID:NONE\nNEWFILEUID:NONE\n\n<OFX><SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>${stamp(new Date().toISOString())}<LANGUAGE>POR</SONRS></SIGNONMSGSRSV1>\n<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS><STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>CREDMAISPAY<ACCTID>REPASSES<ACCTTYPE>CHECKING</BANKACCTFROM>\n<BANKTRANLIST><DTSTART>${stamp(first)}<DTEND>${stamp(last)}\n${transactions}\n</BANKTRANLIST><LEDGERBAL><BALAMT>0.00<DTASOF>${stamp(new Date().toISOString())}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>\n`;
  return (await auditDataExport(context.client, request, "loja/repasses/ofx", rows.length)) ?? new Response(body, { headers: { "Content-Type": "application/x-ofx; charset=utf-8", "Content-Disposition": "attachment; filename=\"repasses-credmaispay.ofx\"", "Cache-Control": "no-store" } });
}
