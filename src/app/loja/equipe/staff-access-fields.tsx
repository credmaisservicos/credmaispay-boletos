"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { STAFF_ABILITIES, STAFF_PROFILE_CARDS, STORE_CAPABILITIES, profileDefault, sameStaffAccess, storeCan, type StaffPermissions, type StaffProfile } from "@/lib/store/permissions";

type Chosen = Record<(typeof STORE_CAPABILITIES)[number]["key"], boolean>;
const choices = (allowed: (key: keyof Chosen) => boolean) => Object.fromEntries(STORE_CAPABILITIES.map(({ key }) => [key, allowed(key)])) as Chosen;

/** Why a ticked permission does less than its name says while another one is off. */
function dependencyNote(key: keyof Chosen, chosen: Chosen) {
  if (!chosen[key] || chosen.vender) return null;
  if (key === "clientes") return "Só funciona junto com “Atender e vender”.";
  if (key === "vendas_sensiveis") return "Sem “Atender e vender”, a pessoa só pede o cancelamento.";
  if (key === "produtos") return "Sem “Atender e vender”, a pessoa só gera etiquetas.";
  if (key === "consultas") return chosen.financeiro ? "Sem “Atender e vender”, a pessoa só compra saldo." : "Só funciona junto com “Atender e vender” ou “Ver o financeiro”.";
  return null;
}

export function ProfileCards({ value, defaultValue, onChange, legend }: { value?: StaffProfile; defaultValue?: StaffProfile; onChange?: (profile: StaffProfile) => void; legend: string }) {
  return <fieldset className="tm-profiles"><legend>{legend}</legend>
    {STAFF_PROFILE_CARDS.map(({ key, label, hint }) => <label key={key} className="tm-choice">
      <input type="radio" name="profile" value={key} required {...(onChange ? { checked: value === key, onChange: () => onChange(key) } : { defaultChecked: defaultValue === key })} />
      <span><strong>{label}</strong><small>{hint}</small></span>
    </label>)}
  </fieldset>;
}

/** Profile, single permissions and the resulting "can / cannot" list, saved together by one form. */
export function StaffAccessFields({ profile: initialProfile = "vendedor", permissions = {} }: { profile?: StaffProfile; permissions?: StaffPermissions }) {
  const member = { role: "store_staff", staff_profile: initialProfile, staff_permissions: permissions };
  const [profile, setProfile] = useState(initialProfile);
  const [chosen, setChosen] = useState(() => choices((key) => storeCan(member, key)));
  const custom = STORE_CAPABILITIES.some(({ key }) => chosen[key] !== profileDefault(profile, key));
  // Permissions set one by one in the network screen stay only while nothing changes here.
  const detailed = Object.keys(permissions).some((key) => !(key in chosen));
  const unchanged = sameStaffAccess(member, profile, chosen);
  const result = unchanged ? member : { role: "store_staff", staff_profile: profile, staff_permissions: chosen };
  const pick = (next: StaffProfile) => { setProfile(next); setChosen(choices((key) => profileDefault(next, key))); };

  return <>
    <ProfileCards legend="Qual é a função desta pessoa?" value={profile} onChange={pick} />
    <details className="tm-custom">
      <summary>Personalizar permissões{custom && <span className="priority-tag">Personalizado</span>}</summary>
      <fieldset><legend className="screen-reader-only">Permissões</legend>
        {STORE_CAPABILITIES.map(({ key, label, hint }) => {
          const note = dependencyNote(key, chosen);
          return <label key={key} className="tm-choice">
            <input type="checkbox" name="capability" value={key} checked={chosen[key]} onChange={(event) => setChosen({ ...chosen, [key]: event.target.checked })} />
            <span><strong>{label}</strong><small>{hint}</small>{note && <small className="tm-note">{note}</small>}</span>
          </label>;
        })}
      </fieldset>
      {custom && <button type="button" className="button-secondary" onClick={() => pick(profile)}>Voltar ao padrão da função</button>}
    </details>
    {detailed && !unchanged && <p className="form-error" role="status">Esta pessoa tem permissões detalhadas, definidas em outra tela de equipe. Ao salvar esta mudança, elas são apagadas e vale só o que está aqui.</p>}
    <section className="tm-result" aria-label="Como vai ficar"><h3>Como vai ficar</h3>
      <ul>{STAFF_ABILITIES.map(({ key, label }) => {
        const can = storeCan(result, key);
        return <li key={key} className={can ? undefined : "is-off"}>{can ? <Check size={16} aria-hidden /> : <X size={16} aria-hidden />}<span><span className="screen-reader-only">{can ? "Pode: " : "Não pode: "}</span>{label}</span></li>;
      })}</ul>
    </section>
  </>;
}
