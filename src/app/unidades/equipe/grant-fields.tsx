"use client";

import { useEffect, useRef, useState } from "react";
import { PendingSubmit } from "@/components/pending-submit";
import { ProfileCards } from "@/app/loja/equipe/staff-access-fields";
import { profileDefault, STAFF_PROFILES, STORE_ACTION_CAPABILITIES, storeCan, type StaffPermissions, type StaffProfile } from "@/lib/store/permissions";
import { describeGrantChanges, proposalGrantHint, validProposalGrant } from "./grant-rules";

export type TeamUnitOption = {
  id: string;
  label: string;
  grant?: { profile: StaffProfile | null; permissions: StaffPermissions; staff_sees_own_only: boolean };
};

const areas = [
  ["Solicitações e vendas", /^(propostas|vendas)_/],
  ["Clientes e documentos", /^(clientes|documentos)_/],
  ["Caixa e financeiro", /^(caixa|repasses|mensalidade|financeiro)_/],
  ["Produtos e estoque", /^(produtos|estoque|etiquetas)_/],
  ["Agenda, pós-venda e suporte", /^(agenda|pos_venda|suporte)_/],
  ["Consultas de crédito", /^consultas_/],
] as const;

function preset(profile: StaffProfile): StaffPermissions {
  return Object.fromEntries(STORE_ACTION_CAPABILITIES.map(({ key }) => [key,
    profile === "caixa" ? key === "caixa_ler" || key === "caixa_lancar"
      : key !== "propostas_unidade" && profileDefault(profile, key),
  ]));
}

type UnitSelection = { profile: StaffProfile; permissions: StaffPermissions };

function initialSelection(unit: TeamUnitOption): UnitSelection {
  const profile = unit.grant?.profile ?? (unit.grant ? "gerente" : "vendedor");
  if (!unit.grant) return { profile, permissions: preset(profile) };
  const membership = {
    role: "store_staff",
    staff_profile: profile,
    staff_permissions: unit.grant.permissions,
    staff_sees_own_only: unit.grant.staff_sees_own_only,
  };
  return { profile, permissions: Object.fromEntries(STORE_ACTION_CAPABILITIES.map(({ key }) => [key, storeCan(membership, key)])) };
}

function UnitPermissions({ unit, selection: { profile, permissions }, onChange }: {
  unit: TeamUnitOption; selection: UnitSelection; onChange: (selection: UnitSelection) => void;
}) {
  return <div className="ml-1 grid gap-3 border-l border-[var(--line)] pl-3">
    <ProfileCards name={`${unit.id}:profile`} legend={`Função em ${unit.label}`} value={profile}
      onChange={(next) => onChange({ profile: next, permissions: preset(next) })} />
    <p className="text-sm text-muted">{permissions.propostas_ler
      ? permissions.propostas_unidade ? "Fichas de toda a unidade" : "Fichas próprias ou atribuídas"
      : "Sem acesso à leitura de fichas"}</p>
    {!validProposalGrant(permissions) && <p className="panel-error !m-0" role="alert">{proposalGrantHint}</p>}
    <details className="tm-custom"><summary>Personalizar permissões · {STORE_ACTION_CAPABILITIES.filter(({ key }) => permissions[key]).length} de {STORE_ACTION_CAPABILITIES.length}</summary>
    <div className="grid gap-2">{areas.map(([area, pattern]) => {
      const options = STORE_ACTION_CAPABILITIES.filter(({ key }) => pattern.test(key));
      const enabled = options.filter(({ key }) => permissions[key]).length;
      return <details key={area} className="rounded-xl border border-[var(--line)] px-3 py-2">
        <summary className="cursor-pointer py-1 text-sm font-semibold">{area} · {enabled} de {options.length}</summary>
        <div className="grid gap-2 py-2">
          {options.map(({ key, label, hint }) => <label key={key} className="tm-choice">
            <input type="checkbox" name={`${unit.id}:permission`} value={key}
              checked={permissions[key] === true}
              onChange={(event) => onChange({ profile, permissions: { ...permissions, [key]: event.target.checked } })} />
            <span><strong>{label}</strong><small>{hint}</small></span>
          </label>)}
        </div>
      </details>;
    })}</div></details>
  </div>;
}

export function GrantFields({ units, submitLabel, openUnit }: { units: TeamUnitOption[]; submitLabel: string; openUnit?: string }) {
  // The unit the panel is showing (or the only one) starts open, so the common case needs no extra click.
  const [selected, setSelected] = useState<Record<string, UnitSelection | undefined>>(() => {
    const first = units.find(({ id }) => id === openUnit) ?? (units.length === 1 ? units[0] : undefined);
    return first ? { [first.id]: initialSelection(first) } : {};
  });
  const [reviewing, setReviewing] = useState(false);
  const reviewHeading = useRef<HTMLHeadingElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const selectedUnits = units.flatMap(({ id }) => selected[id] ? [selected[id]] : []);
  const invalid = selectedUnits.some(({ permissions }) => !validProposalGrant(permissions));
  const select = (id: string, selection: UnitSelection | undefined) => setSelected((previous) => ({ ...previous, [id]: selection }));
  useEffect(() => {
    if (reviewing) reviewHeading.current?.focus();
  }, [reviewing]);
  return <>
    <div hidden={reviewing}>
      <fieldset className="grid gap-3">
      <legend className="mb-2 font-semibold">{units.some(({ grant }) => grant) ? "Quais unidades você quer alterar?" : "Em quais unidades a pessoa vai trabalhar?"}</legend>
      {units.some(({ grant }) => grant) && <p className="text-sm text-muted">As unidades desmarcadas ficam como estão. Para tirar o acesso, use Remover no menu Ações.</p>}
      {units.map((unit) => {
        const selection = selected[unit.id];
        return <div key={unit.id} className="grid gap-3">
          <label className="tm-choice">
            <input type="checkbox" name="store_id" value={unit.id} checked={Boolean(selection)}
              onChange={(event) => select(unit.id, event.target.checked ? initialSelection(unit) : undefined)} />
            <span><strong>{unit.label}</strong></span>
          </label>
          {selection && <UnitPermissions unit={unit} selection={selection} onChange={(next) => select(unit.id, next)} />}
        </div>;
      })}
      </fieldset>
      <button ref={reviewButton} type="button" className="button-primary mt-3" disabled={selectedUnits.length === 0 || invalid}
        onClick={(event) => { if (event.currentTarget.form?.reportValidity()) setReviewing(true); }}>Revisar acessos</button>
    </div>
    {reviewing && <section className="grid gap-3" aria-label="Revisão dos acessos">
      <h3 ref={reviewHeading} tabIndex={-1} className="m-0 font-semibold">Confira as permissões por unidade</h3>
      {units.map((unit) => {
        const state = selected[unit.id];
        if (!state) return null;
        const changes = describeGrantChanges(STORE_ACTION_CAPABILITIES, unit.grant ? initialSelection(unit).permissions : {}, state.permissions);
        return <div key={unit.id} className="grid gap-2 rounded-xl border border-[var(--line)] p-3">
          <strong>{unit.label}</strong>
          <span className="text-sm text-muted">{STAFF_PROFILES[state.profile]} · {changes.allowed.length} permissões após salvar</span>
          {changes.granted.length > 0 && <p className="m-0 text-sm"><strong>Conceder</strong> · {changes.granted.join(", ")}</p>}
          {changes.revoked.length > 0 && <p className="m-0 text-sm"><strong>Remover</strong> · {changes.revoked.join(", ")}</p>}
          {changes.granted.length === 0 && changes.revoked.length === 0 && <p className="m-0 text-sm">As permissões individuais permanecem iguais.</p>}
          {changes.allowed.length > 0 && <details className="text-sm">
            <summary className="cursor-pointer font-semibold">Ver todas as permissões após salvar</summary>
            <ul>{changes.allowed.map((label) => <li key={label}>{label}</li>)}</ul>
          </details>}
        </div>;
      })}
      <div className="inline-actions">
        <button type="button" className="button-secondary" onClick={() => { setReviewing(false); requestAnimationFrame(() => reviewButton.current?.focus()); }}>Voltar para editar</button>
        <PendingSubmit className="button-primary" disabled={selectedUnits.length === 0 || invalid} pendingLabel="Salvando…">
          {submitLabel}
        </PendingSubmit>
      </div>
    </section>}
  </>;
}
