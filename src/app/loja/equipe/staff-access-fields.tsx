"use client";

import { useState } from "react";
import { Check, X } from "lucide-react";
import { STAFF_ABILITIES, STAFF_PROFILE_CARDS, STORE_CAPABILITIES, profileDefault, sameStaffAccess, staffAble, storeCan, type StaffPermissions, type StaffProfile } from "@/lib/store/permissions";

type Chosen = Record<(typeof STORE_CAPABILITIES)[number]["key"], boolean>;
const choices = (allowed: (key: keyof Chosen) => boolean) => Object.fromEntries(STORE_CAPABILITIES.map(({ key }) => [key, allowed(key)])) as Chosen;

/** Why a ticked permission does less than its name says while another one is off. */
function dependencyNote(key: keyof Chosen, chosen: Chosen) {
  if (!chosen[key] || chosen.vender) return null;
  if (key === "clientes" || key === "vendas_sensiveis") return "Só funciona junto com “Atender e vender”.";
  if (key === "produtos") return "Sem “Atender e vender”, a pessoa só gera etiquetas.";
  if (key === "consultas") return chosen.financeiro ? "Sem “Atender e vender”, a pessoa só compra saldo." : "Só funciona junto com “Atender e vender” ou “Ver o financeiro”.";
  return null;
}

export function ProfileCards({ name = "profile", value, defaultValue, onChange, legend }: { name?: string; value?: StaffProfile; defaultValue?: StaffProfile; onChange?: (profile: StaffProfile) => void; legend: string }) {
  return <fieldset className="tm-profiles"><legend>{legend}</legend>
    {STAFF_PROFILE_CARDS.map(({ key, label, hint }) => <label key={key} className="tm-choice">
      <input type="radio" name={name} value={key} required {...(onChange ? { checked: value === key, onChange: () => onChange(key) } : { defaultChecked: defaultValue === key })} />
      <span><strong>{label}</strong><small>{hint}</small></span>
    </label>)}
  </fieldset>;
}

/** Profile, single permissions and the resulting "can / cannot" list, saved together by one form. */
export function StaffAccessFields({ profile: initialProfile = "vendedor", permissions = {} }: { profile?: StaffProfile; permissions?: StaffPermissions }) {
  const member = { role: "store_staff", staff_profile: initialProfile, staff_permissions: permissions };
  const [profile, setProfile] = useState(initialProfile);
  const [chosen, setChosen] = useState(() => choices((key) => storeCan(member, key)));
  const [reset, setReset] = useState(false);
  const custom = STORE_CAPABILITIES.some(({ key }) => chosen[key] !== profileDefault(profile, key));
  // Permissions set one by one in the network screen stay only while nothing changes here.
  const detailed = Object.keys(permissions).some((key) => !(key in chosen));
  const unchanged = !reset && sameStaffAccess(member, profile, chosen);
  const result = unchanged ? member : { role: "store_staff", staff_profile: profile, staff_permissions: chosen };
  const pick = (next: StaffProfile) => { setProfile(next); setChosen(choices((key) => profileDefault(next, key))); };

  return <>
    <ProfileCards legend="Qual é a função desta pessoa?" value={profile} onChange={pick} />
    <details className="tm-custom">
      <summary>Personalizar permissões{(custom || (detailed && !reset)) && <span className="priority-tag">Personalizado</span>}</summary>
      <fieldset><legend className="screen-reader-only">Permissões</legend>
        {STORE_CAPABILITIES.map(({ key, label, hint }) => {
          const note = dependencyNote(key, chosen);
          return <label key={key} className="tm-choice">
            <input type="checkbox" name="capability" value={key} checked={chosen[key]} onChange={(event) => setChosen({ ...chosen, [key]: event.target.checked })} />
            <span><strong>{label}</strong><small>{hint}</small>{note && <small className="tm-note">{note}</small>}</span>
          </label>;
        })}
      </fieldset>
      {(custom || (Object.keys(permissions).length > 0 && !reset)) && <button type="button" className="button-secondary" onClick={() => { pick(profile); setReset(true); }}>Voltar ao padrão da função</button>}
    </details>
    {reset && <input type="hidden" name="reset" value="1" />}
    {detailed && !unchanged && <p className="form-error" role="status">Esta pessoa tem permissões detalhadas, definidas em outra tela de equipe. Ao salvar esta mudança, elas são apagadas e vale só o que está aqui.</p>}
    <section className="tm-result" aria-label="Como vai ficar"><h3>Como vai ficar</h3>
      <ul>{STAFF_ABILITIES.map((ability) => {
        const can = staffAble(result, ability);
        return <li key={ability.key} className={can ? undefined : "is-off"}>{can ? <Check size={16} aria-hidden /> : <X size={16} aria-hidden />}<span><span className="screen-reader-only">{can ? "Pode: " : "Não pode: "}</span>{ability.label}</span></li>;
      })}</ul>
    </section>
  </>;
}
