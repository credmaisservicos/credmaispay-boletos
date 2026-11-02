import { getAccessContext } from "@/lib/auth/access";
import { storeCan } from "@/lib/store/permissions";

const stamp = (iso: string) => new Date(iso).toISOString().replace(/[-:T]/g, "").slice(0, 14);
const escape = (text: string) => text.replace(/[<>&]/g, " ");

/** Completed payouts of the store as an OFX statement (imports into banks and accounting software). */
export async function GET() {
  const context = await getAccessContext();
  if (!context?.membership?.active || !["store_admin", "store_staff"].includes(context.membership.role) || !context.membership.store_id || !storeCan(context.membership, "financeiro")) return new Response("Acesso negado.", { status: 403 });
  const { data, error } = await context.client.from("store_payouts").select("id, amount_cents, source, completed_at, created_at").eq("status", "completed").order("completed_at", { ascending: true }).limit(5000);
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const rows = data ?? [];
  const first = rows[0]?.completed_at ?? new Date().toISOString(), last = rows.at(-1)?.completed_at ?? new Date().toISOString();
  const transactions = rows.map((row) => `<STMTTRN><TRNTYPE>CREDIT<DTPOSTED>${stamp(row.completed_at ?? row.created_at)}<TRNAMT>${(Number(row.amount_cents) / 100).toFixed(2)}<FITID>${row.id}<MEMO>${escape(`Repasse CredMaisPay - ${row.source === "entry" ? "entrada" : row.source === "agreement" ? "acordo" : "parcela"}`)}</STMTTRN>`).join("\n");
  const body = `OFXHEADER:100\nDATA:OFXSGML\nVERSION:102\nSECURITY:NONE\nENCODING:UTF-8\nCHARSET:NONE\nCOMPRESSION:NONE\nOLDFILEUID:NONE\nNEWFILEUID:NONE\n\n<OFX><SIGNONMSGSRSV1><SONRS><STATUS><CODE>0<SEVERITY>INFO</STATUS><DTSERVER>${stamp(new Date().toISOString())}<LANGUAGE>POR</SONRS></SIGNONMSGSRSV1>\n<BANKMSGSRSV1><STMTTRNRS><TRNUID>1<STATUS><CODE>0<SEVERITY>INFO</STATUS><STMTRS><CURDEF>BRL<BANKACCTFROM><BANKID>CREDMAISPAY<ACCTID>REPASSES<ACCTTYPE>CHECKING</BANKACCTFROM>\n<BANKTRANLIST><DTSTART>${stamp(first)}<DTEND>${stamp(last)}\n${transactions}\n</BANKTRANLIST><LEDGERBAL><BALAMT>0.00<DTASOF>${stamp(new Date().toISOString())}</LEDGERBAL></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>\n`;
  return new Response(body, { headers: { "Content-Type": "application/x-ofx; charset=utf-8", "Content-Disposition": "attachment; filename=\"repasses-credmaispay.ofx\"", "Cache-Control": "no-store" } });
}
