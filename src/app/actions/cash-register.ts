"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { cashMovementKind } from "@/lib/store/cash-register";
import { requireStoreCan } from "@/lib/store/context";
import { parseMoneyCents } from "@/lib/ui/money";

export type CashRegisterActionState = { error?: string };
const uuid = z.uuid();
const text = (form: FormData, key: string) => {
  const value = form.get(key);
  return typeof value === "string" ? value.trim() : "";
};

export async function recordCashMovement(_state: CashRegisterActionState, form: FormData): Promise<CashRegisterActionState> {
  const { client, storeId } = await requireStoreCan(["caixa_ler", "caixa_lancar"]);
  if (text(form, "store_id") !== storeId) return { error: "A unidade mudou. Abra o caixa da unidade atual e confira os dados." };
  const kind = cashMovementKind.safeParse(text(form, "kind"));
  const key = uuid.safeParse(text(form, "request_key"));
  const session = text(form, "session_id");
  const reason = text(form, "reason");
  const amount = parseMoneyCents(text(form, "amount"));
  const revision = text(form, "revision");
  if (!kind.success || !key.success || !Number.isSafeInteger(amount) || amount < 0 || (reason && (reason.length < 3 || reason.length > 400))
    || (kind.data === "open" ? Boolean(session) : !uuid.safeParse(session).success)
    || (kind.data === "close" ? !/^\d+$/.test(revision) || !Number.isSafeInteger(Number(revision)) : Boolean(revision))
    || (kind.data !== "open" && kind.data !== "close" && (amount === 0 || !reason))) {
    return { error: "Confira o valor e o motivo do lançamento." };
  }
  try {
    const { data, error } = await client.rpc("store_cash_register_record", { p_store: storeId, p_session: session || null,
      p_request_key: key.data, p_kind: kind.data, p_amount_cents: amount, p_reason: reason || null, p_revision: revision ? Number(revision) : null });
    if (error || !uuid.safeParse(data).success) {
      switch (error?.code) {
        case "P4091": return { error: "O caixa mudou durante a contagem. Atualize a tela e confira o saldo novamente." };
        case "55000": return { error: "A situação do caixa mudou. Atualize a tela antes de continuar." };
        case "23514": return { error: "O valor informado é maior que o dinheiro disponível no caixa." };
        case "22023": return { error: kind.data === "close" ? "Informe o motivo se houver diferença entre o saldo esperado e o valor contado." : "Confira o valor e o motivo do lançamento." };
        case "P2001": return { error: "O envio anterior foi registrado com outros dados. Atualize a tela e confira o histórico do caixa." };
        default: return { error: "Não foi possível confirmar o lançamento. Confira o histórico ou tente novamente com os mesmos dados." };
      }
    }
  } catch { return { error: "A conexão falhou. Tente novamente com os mesmos dados para confirmar o lançamento." }; }
  revalidatePath("/loja/caixa/operacao");
  redirect("/loja/caixa/operacao?registrado=1#caixa-atual");
}
