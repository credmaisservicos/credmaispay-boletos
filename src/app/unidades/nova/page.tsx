import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/chronicle/page-header";
import { redirect } from "next/navigation";
import { StoreRegistrationForm } from "@/components/store-registration-form";
import { RetryButton } from "@/components/retry-button";
import { requireRole } from "@/lib/auth/access";
import { readMatrixBranchPayout } from "@/lib/store/matrix-branch-signup";
import { UnitFees } from "@/components/store/unit-fees";

export const metadata: Metadata = { title: "Adicionar unidade · CredCompras" };

/** Only the administrator of the unit this request works on files the request; the database checks the same rule. */
export default async function NewUnitPage({ searchParams }: { searchParams: Promise<{ tipo?: string | string[] }> }) {
  const [{ client, user, membership, unit }, params] = await Promise.all([requireRole(["store_admin", "store_staff"]), searchParams]);
  const branch = params.tipo === "filial";
  // Same rule as the button on /unidades: without a chosen unit, or as staff of this one, explain instead of bouncing silently.
  if (unit.needsChoice) redirect("/unidades?erro=escolher");
  if (membership.role !== "store_admin") redirect("/unidades?erro=responsavel");
  const [{ data: settings, error: settingsError }, { data: owner, error: ownerError }, source] = await Promise.all([
    client.from("platform_settings").select("monthly_fee_cents, setup_fee_cents, trial_days").maybeSingle(),
    // Name and CPF of the responsible person of the unit this administrator already runs: a suggestion to check, never the unit's address, CNPJ, phone, payout account or terms.
    client.from("stores").select("name, responsible_name, responsible_cpf").eq("id", membership.store_id!).maybeSingle(),
    branch ? client.rpc("matrix_branch_payout_preview") : null,
  ]);
  const fees = settingsError ? null : settings;
  const unitName = ownerError ? null : owner?.name;
  const matrix = readMatrixBranchPayout(source?.data);
  const showForm = fees && (!branch || matrix?.pixLabel);
  const prefill = ownerError || !owner ? {} : { responsible_name: owner.responsible_name ?? "", responsible_cpf: owner.responsible_cpf ?? "" };
  return <div className="chronicle-page units-main">
    <PageHeader title={branch ? "Solicitar filial" : "Adicionar unidade"}
      description="Preencha o novo endereço e confira os dados do responsável. A CredCompras avisa quando a unidade for aprovada."
      actions={<Link className="chronicle-button" href="/unidades">Minhas unidades</Link>} />
    {unitName && <p className="unit-scope">Unidade ativa nesta aba · <strong>{unitName}</strong></p>}
    <UnitFees banner settings={fees} failed={Boolean(settingsError)} />
    {branch && source?.error && <p className="panel-error" role="alert">Não foi possível conferir o Pix da Matriz. <RetryButton /></p>}
    {branch && !source?.error && !matrix && <p className="panel-error" role="alert">Entre na Matriz com a conta autorizada a administrar a rede para solicitar uma filial.</p>}
    {branch && matrix && !matrix.pixLabel && <p className="panel-error" role="alert">A Matriz precisa ser uma ótica ativa com Pix de recebimento cadastrado. <Link href="/loja/repasses/conta">Conferir conta de recebimento</Link></p>}
    {showForm && <section className="chronicle-widget unit-registration" aria-label="Dados da nova unidade"><StoreRegistrationForm mode="unit" ownerEmail={user.email ?? ""} prefill={prefill} prefillFailed={Boolean(ownerError) || !owner}
      matrixBranch={branch && matrix?.pixLabel ? { name: matrix.name, pix: matrix.pixLabel } : undefined} /></section>}
  </div>;
}
