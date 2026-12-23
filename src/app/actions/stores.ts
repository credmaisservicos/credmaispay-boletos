"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { operatorCan } from "@/lib/operator/permissions";
import { getAccessContext } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { findOrInviteUser } from "@/lib/auth/invite";
import { deleteStoreSignupDocument } from "@/lib/store/signup-document";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const percentToBps = (value: string) => {
  const match = /^(\d{1,3})(?:[.,](\d{1,2}))?$/.exec(value.trim());
  if (!match) return Number.NaN;
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0"));
  return whole < 100 || (whole === 100 && fraction === 0) ? whole * 100 + fraction : Number.NaN;
};

function value(formData: FormData, key: string) {
  const item = formData.get(key);
  return typeof item === "string" ? item : "";
}

export type StoreContactState = { message?: string; fieldErrors?: Record<string, string>; values?: Record<string, string> };

const PROFILE_FIELD_MESSAGES: Record<string, string> = {
  phone: "Até 30 caracteres.",
  email: "Informe um e-mail válido.",
};

export async function saveStoreContacts(_previous: StoreContactState, formData: FormData): Promise<StoreContactState> {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "store_admin" || !context.membership.store_id) redirect("/acesso-negado");
  const values = { phone: value(formData, "phone"), email: value(formData, "email").trim().toLowerCase() };
  const contact = z
    .object({
      phone: z.string().trim().max(30),
      email: z.union([z.email().max(254), z.literal("")]),
    })
    .safeParse(values);
  if (!contact.success) {
    const fieldErrors = Object.fromEntries(
      contact.error.issues.map((issue) => [String(issue.path[0]), PROFILE_FIELD_MESSAGES[String(issue.path[0])] ?? "Confira este campo."]),
    );
    return { message: "Confira os campos destacados.", fieldErrors, values };
  }

  const { error } = await context.client.rpc("update_store_contacts", {
    p_phone: contact.data.phone,
    p_email: contact.data.email,
  });
  if (error) return { message: "Não foi possível salvar os contatos. Tente novamente.", values };

  revalidatePath("/loja/perfil");
  revalidatePath("/crediario/carnes/[saleId]", "page");
  redirect("/loja/perfil?salvo=1");
}

export async function saveDefaultAddonRate(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  if (!operatorCan(context.membership!.operator_role, "admin")) redirect("/acesso-negado");
  const rateSchema = z
    .string()
    .transform(percentToBps)
    .refine((input) => Number.isInteger(input) && input >= 0 && input <= 10000);
  const monthly = rateSchema.safeParse(value(formData, "monthly_percent"));
  const weekly = rateSchema.safeParse(value(formData, "weekly_percent"));
  const fortnightly = rateSchema.safeParse(value(formData, "fortnightly_percent"));
  if (!monthly.success || !weekly.success || !fortnightly.success) redirect("/operador/configuracoes/taxas?erro=taxa");
  await requireFreshMfa(context.client, "/operador/configuracoes/taxas");
  const { data, error } = await context.client.rpc("set_default_payment_rates", {
    p_monthly_rate_bps: monthly.data,
    p_weekly_rate_bps: weekly.data,
    p_fortnightly_rate_bps: fortnightly.data,
  });
  if (error) redirect("/operador/configuracoes/taxas?erro=taxa");
  if (data === "awaiting_second") redirect("/operador/financeiro/aprovacoes?resultado=solicitada");
  revalidatePath("/operador/configuracoes", "layout");
  revalidatePath("/operador/fila");
  redirect("/operador/configuracoes/taxas?salvo=1");
}

export async function createStore(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const name = z.string().trim().min(2).max(120).safeParse(value(formData, "name"));
  const rawSlug = value(formData, "slug").trim();
  const slug =
    rawSlug ||
    (name.success
      ? name.data
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-|-$/g, "")
      : "");
  if (!name.success || !/^[a-z0-9-]{2,120}$/.test(slug)) redirect("/operador/lojas?erro=cadastro");
  const { data, error } = await context.client.rpc("create_store", { p_name: name.data, p_slug: slug });
  if (error || !data) redirect("/operador/lojas?erro=cadastro");
  revalidatePath("/operador/lojas");
  redirect(`/operador/lojas/${data}?criada=1`);
}

export async function inviteStoreMember(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  // Checked before the admin key creates or invites anyone.
  if (!operatorCan(context.membership.operator_role, "admin")) redirect("/acesso-negado");
  const storeId = z.uuid().safeParse(value(formData, "store_id"));
  const email = z.email().safeParse(value(formData, "email").trim().toLowerCase());
  const role = z.enum(["store_admin", "store_staff"]).safeParse(value(formData, "role"));
  if (!storeId.success || !email.success || !role.success) redirect("/operador/lojas?erro=convite");
  const { data: mfaRequired, error: mfaError } = await context.client.rpc("operator_mfa_required");
  if (mfaError || mfaRequired === true) redirect("/operador/conta?erro=mfa");
  const admin = createSupabaseAdminClient();
  if (!admin) redirect(`/operador/lojas/${storeId.data}?erro=configuracao`);

  const invited = await findOrInviteUser(admin, email.data);
  if (!invited.ok) redirect(`/operador/lojas/${storeId.data}?erro=${invited.reason === "email" ? "email" : "convite"}`);
  const invitedUserId = invited.userId;
  if (invited.existing) {
    const { data: membership } = await context.client
      .from("user_memberships")
      .select("store_id, role")
      .eq("user_id", invitedUserId)
      .maybeSingle();
    if (membership && (membership.role === "operator" || membership.store_id !== storeId.data)) {
      redirect(`/operador/lojas/${storeId.data}?erro=outra-loja`);
    }
  }

  const { error } = await context.client.rpc("assign_store_membership", {
    p_user_id: invitedUserId,
    p_store_id: storeId.data,
    p_role: role.data,
  });
  if (error) redirect(`/operador/lojas/${storeId.data}?erro=${error.code === "23505" ? "outra-loja" : "convite"}`);
  revalidatePath(`/operador/lojas/${storeId.data}`);
  revalidatePath("/operador/lojas");
  redirect(`/operador/lojas/${storeId.data}?convite=1`);
}

export async function setStoreMemberActive(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator") redirect("/acesso-negado");
  const storeId = z.uuid().safeParse(value(formData, "store_id"));
  const userId = z.uuid().safeParse(value(formData, "user_id"));
  const active = value(formData, "active") === "true";
  if (!storeId.success || !userId.success) redirect("/operador/lojas?erro=usuario");
  const { error } = await context.client.rpc("set_store_membership_active", { p_user_id: userId.data, p_active: active });
  if (error) redirect(`/operador/lojas/${storeId.data}?erro=usuario`);
  revalidatePath(`/operador/lojas/${storeId.data}`);
  revalidatePath("/loja");
  redirect(`/operador/lojas/${storeId.data}?usuario=atualizado`);
}

export async function setStoreActive(formData: FormData) {
  const context = await getAccessContext();
  if (!context?.membership?.active || context.membership.role !== "operator" || !operatorCan(context.membership.operator_role, "admin"))
    redirect("/acesso-negado");
  const storeId = z.uuid().safeParse(value(formData, "store_id"));
  const active = value(formData, "active") === "true";
  if (!storeId.success) redirect("/operador/lojas?erro=loja");
  // Suspending needs a reason (5 to 300 characters) that goes to the store history; reactivating may carry one.
  const reason = value(formData, "reason").trim();
  if (reason.length > 300 || (!active && reason.length < 5)) redirect(`/operador/lojas/${storeId.data}?erro=motivo-status`);
  let { error } = reason
    ? await context.client.rpc("set_store_active_reason", { p_store_id: storeId.data, p_active: active, p_reason: reason })
    : { error: null };
  // Before the migration that adds set_store_active_reason, the status still changes (without the reason in the history).
  if (!reason || error?.code === "PGRST202" || error?.code === "42883")
    ({ error } = await context.client.rpc("set_store_active", { p_store_id: storeId.data, p_active: active }));
  if (error) redirect(`/operador/lojas/${storeId.data}?erro=loja`);
  let documentCleanupFailed = false;
  if (!active) {
    const { data: signup, error: signupError } = await context.client
      .from("store_signup_requests")
      .select("id, data")
      .eq("store_id", storeId.data)
      .eq("status", "approved")
      .order("reviewed_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (signupError) documentCleanupFailed = true;
    const objectPath = (signup?.data as { cnpj_card_object_path?: unknown } | null)?.cnpj_card_object_path;
    if (signup && typeof objectPath === "string") {
      if (!(await deleteStoreSignupDocument(objectPath))) documentCleanupFailed = true;
      else {
        const { error: clearError } = await context.client.rpc("clear_store_signup_cnpj_card", {
          p_request_id: signup.id,
          p_object_path: objectPath,
        });
        if (clearError) documentCleanupFailed = true;
      }
    }
  }
  revalidatePath(`/operador/lojas/${storeId.data}`);
  revalidatePath("/operador/lojas");
  redirect(`/operador/lojas/${storeId.data}?loja=atualizada${documentCleanupFailed ? "&erro=documento" : ""}`);
}
