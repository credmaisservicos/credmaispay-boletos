"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { validProposalGrant } from "@/app/unidades/equipe/grant-rules";
import { requireRole } from "@/lib/auth/access";
import { requireFreshMfa } from "@/lib/auth/step-up";
import { sendPasswordLink, sendUserInvite } from "@/lib/auth/invite";
import { STORE_ACTION_CAPABILITIES } from "@/lib/store/permissions";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";

const page = "/unidades/equipe";
const profile = z.enum(["gerente", "vendedor", "caixa"]);
const person = z.object({ name: z.string().trim().min(2).max(80), email: z.email().max(254) });
const uuid = z.uuid();

/** List of the unit the form was opened from; the page ignores a unit outside the network. */
function returnPath(formData: FormData) {
  const from = uuid.safeParse(formData.get("unidade"));
  return from.success ? `${page}?unidade=${from.data}&aba=funcionarios` : page;
}

async function networkTeamClient(formData: FormData) {
  const { client } = await requireRole(["store_admin", "store_staff"]);
  await requireFreshMfa(client, returnPath(formData));
  return client;
}

function finish(key: "erro" | "salvo", value: string, formData: FormData): never {
  const path = returnPath(formData);
  revalidatePath(page);
  redirect(`${path}${path === page ? "?" : "&"}${key}=${value}`);
}

function readPerson(formData: FormData) {
  const userId = uuid.safeParse(formData.get("user_id"));
  if (!userId.success) finish("erro", "acesso", formData);
  return userId.data;
}

function readGrants(formData: FormData) {
  const storeIds = z.array(uuid).nonempty().safeParse(formData.getAll("store_id"));
  if (!storeIds.success || new Set(storeIds.data).size !== storeIds.data.length) finish("erro", "unidades", formData);
  return storeIds.data.map((storeId) => {
    const selectedProfile = profile.safeParse(formData.get(`${storeId}:profile`));
    if (!selectedProfile.success) finish("erro", "permissoes", formData);
    const chosen = new Set(formData.getAll(`${storeId}:permission`));
    const permissions = Object.fromEntries(STORE_ACTION_CAPABILITIES.map(({ key }) => [key, chosen.has(key)]));
    if (!validProposalGrant(permissions)) finish("erro", "leituras", formData);
    return { store_id: storeId, profile: selectedProfile.data, permissions };
  });
}

export async function inviteNetworkStaff(formData: FormData) {
  const client = await networkTeamClient(formData);
  const input = person.safeParse({
    name: formData.get("name"),
    email: String(formData.get("email") ?? "").trim().toLowerCase(),
  });
  if (!input.success) finish("erro", "cadastro", formData);
  const expectedMember = uuid.nullable().safeParse(formData.get("user_id"));
  if (!expectedMember.success) finish("erro", "acesso", formData);
  const grants = readGrants(formData);
  const args = { p_email: input.data.email, p_name: input.data.name, p_grants: grants };
  const [{ data: knownUserId, error: preflightError }, { data: units, error: unitsError }] = await Promise.all([
    client.rpc("prepare_network_staff", args),
    client.rpc("my_store_network"),
  ]);
  const root = (units as { store_id: string; is_head_office: boolean }[] | null)?.find(({ is_head_office }) => is_head_office);
  if (preflightError || unitsError || !root) finish("erro", "acesso", formData);
  if (expectedMember.data && knownUserId !== expectedMember.data) finish("erro", "acesso", formData);

  let userId = knownUserId as string | null;
  if (!userId) {
    const admin = createSupabaseAdminClient();
    if (!admin) finish("erro", "configuracao", formData);
    // Separate account creation and mail delivery so failed SMTP leaves an authorized invitation to resend.
    const { data, error } = await admin.auth.admin.createUser({
      email: args.p_email,
      email_confirm: false,
      app_metadata: { store_network_invite: root.store_id },
    });
    if (error) {
      // A concurrent registration can win in Auth. Reuse it only if the session may see it now.
      const { data: retry } = await client.rpc("prepare_network_staff", args);
      if (typeof retry !== "string") finish("erro", "cadastro-indisponivel", formData);
      userId = retry;
    } else {
      userId = data.user?.id ?? null;
    }
  }
  if (!userId) finish("erro", "cadastro-indisponivel", formData);

  const { error } = await client.rpc("save_network_staff", { p_user_id: userId, p_grants: grants, p_name: args.p_name });
  if (error) finish("erro", "acesso", formData);
  const { data: email, error: inviteError } = await client.rpc("claim_network_staff_invite", { p_user_id: userId, p_resend: false });
  if (inviteError) finish("erro", "envio", formData);
  if (typeof email !== "string") finish("salvo", "acessos", formData);

  const admin = createSupabaseAdminClient();
  if (!admin || !(await sendUserInvite(admin, email, "store")).ok) finish("erro", "envio", formData);
  finish("salvo", "convite", formData);
}

export async function updateNetworkStaff(formData: FormData) {
  const client = await networkTeamClient(formData);
  const userId = uuid.safeParse(formData.get("user_id"));
  if (!userId.success) finish("erro", "acesso", formData);
  const { error } = await client.rpc("save_network_staff", {
    p_user_id: userId.data,
    p_grants: readGrants(formData),
    p_name: null,
  });
  if (error) finish("erro", "acesso", formData);
  finish("salvo", "acessos", formData);
}

export async function resendNetworkStaffInvite(formData: FormData) {
  const client = await networkTeamClient(formData);
  const userId = uuid.safeParse(formData.get("user_id"));
  if (!userId.success) finish("erro", "acesso", formData);
  const { data: email, error } = await client.rpc("claim_network_staff_invite", { p_user_id: userId.data, p_resend: true });
  if (error || typeof email !== "string") finish("erro", "reenvio", formData);

  const admin = createSupabaseAdminClient();
  if (!admin || !(await sendUserInvite(admin, email, "store")).ok) finish("erro", "envio", formData);
  finish("salvo", "convite", formData);
}

export async function removeNetworkStaff(formData: FormData) {
  const client = await networkTeamClient(formData);
  const userId = uuid.safeParse(formData.get("user_id"));
  const storeId = uuid.nullable().safeParse(formData.get("store_id"));
  if (!userId.success || !storeId.success) finish("erro", "acesso", formData);
  const { error } = await client.rpc("remove_network_staff", { p_user_id: userId.data, p_store_id: storeId.data });
  if (error) finish("erro", "acesso", formData);
  finish("salvo", "removido", formData);
}

/** Blocks or unblocks the whole account. The grants of every unit stay as they are. */
export async function setNetworkStaffActive(formData: FormData) {
  const client = await networkTeamClient(formData);
  const userId = readPerson(formData), active = formData.get("active") === "true";
  const { data, error } = await client.rpc("set_network_staff_active", { p_user_id: userId, p_active: active });
  if (error) finish("erro", "acesso", formData);
  if (data === "outside") finish("erro", "outra-rede", formData);
  if (data !== "ok") finish("erro", "situacao", formData);
  finish("salvo", active ? "reativado" : "inativado", formData);
}

/** The link goes only to the person's own e-mail: the administrator never sees or chooses a password. */
export async function sendNetworkPasswordLink(formData: FormData) {
  const client = await networkTeamClient(formData);
  const { data: email, error } = await client.rpc("claim_network_password_reset", { p_user_id: readPerson(formData) });
  if (error) finish("erro", "acesso", formData);
  if (typeof email !== "string") finish("erro", "senha", formData);
  const admin = createSupabaseAdminClient();
  if (!admin || !(await sendPasswordLink(admin, email)).ok) finish("erro", "senha-envio", formData);
  finish("salvo", "senha", formData);
}

export async function endNetworkSessions(formData: FormData) {
  const client = await networkTeamClient(formData);
  const { data, error } = await client.rpc("end_network_staff_sessions", { p_user_id: readPerson(formData) });
  if (error) finish("erro", "acesso", formData);
  finish(data === "ok" ? "salvo" : "erro", data === "ok" ? "sessoes" : "outra-rede", formData);
}
