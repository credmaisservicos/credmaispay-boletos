import { getAccessContext } from "@/lib/auth/access";
import { selectAllPages } from "@/lib/queries/batch";

const cell = (value: string) => { const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value; return /[;"\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe; };

/** CSV of the stores (registration and contact data) for the operator. */
export async function GET() {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") return new Response("Acesso negado.", { status: 403 });
  const { data, error } = await selectAllPages<{ name: string; legal_name: string | null; cnpj: string | null; segment: string | null; phone: string | null; email: string | null; whatsapp: string | null; city: string | null; state: string | null; active: boolean; created_at: string }>((start, end) =>
    context.client.from("stores").select("name, legal_name, cnpj, segment, phone, email, whatsapp, city, state, active, created_at").not("slug", "like", "loja-teste-qa-%").order("name").order("id").range(start, end));
  if (error) return new Response("Não foi possível gerar o arquivo.", { status: 500 });
  const header = ["Loja", "Razão social", "CNPJ", "Segmento", "Telefone", "E-mail", "WhatsApp", "Cidade", "UF", "Ativa", "Cadastrada em"];
  const lines = (data ?? []).map((row) => [row.name, row.legal_name ?? "", row.cnpj ?? "", row.segment ?? "", row.phone ?? "", row.email ?? "", row.whatsapp ?? "", row.city ?? "", row.state ?? "", row.active ? "sim" : "não", row.created_at.slice(0, 10)].map((value) => cell(String(value))).join(";"));
  return new Response(`﻿${[header.join(";"), ...lines].join("\r\n")}\r\n`, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": "attachment; filename=\"lojas.csv\"", "Cache-Control": "no-store" } });
}
