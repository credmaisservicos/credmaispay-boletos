"use client";

import { useMemo, useState } from "react";
import { saveFeatureFlag } from "@/app/actions/feature-flags";
import { AdminSettingsForm } from "@/components/operator/admin-settings";
import { AdminSubmit } from "@/components/operator/admin-form-controls";

type RolloutState = "off" | "pilot" | "on";
const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function AdminFeatureRolloutForm({ name, state, revision, stores, selected }: { name: string; state: RolloutState; revision: number; stores: { id: string; name: string }[]; selected: string[] }) {
  const [mode, setMode] = useState(state);
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState(() => new Set(selected));
  const query = normalize(search);
  const visible = useMemo(() => stores.filter((store) => chosen.has(store.id) || normalize(store.name).includes(query)), [stores, chosen, query]);
  return <AdminSettingsForm action={saveFeatureFlag} formKey={`feature-flag-${name}`} className="a2-form a2-rollout-form">
    <input type="hidden" name="key" value={name} /><input type="hidden" name="revision" value={revision} />
    <label className="a2-field">Disponibilidade<select name="state" value={mode} onChange={(event) => setMode(event.target.value as RolloutState)}><option value="off">Desligada</option><option value="pilot">Somente unidades escolhidas</option><option value="on">Todas as unidades</option></select></label>
    {mode === "pilot" && <fieldset className="a2-rollout-stores"><legend>Unidades do piloto</legend><label className="a2-field">Buscar unidade<input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Nome da unidade" /></label><p>{chosen.size} unidade(s) selecionada(s)</p><div>{visible.map((store) => <label key={store.id}><input type="checkbox" name="store" value={store.id} checked={chosen.has(store.id)} onChange={(event) => setChosen((previous) => { const next = new Set(previous); if (event.target.checked) next.add(store.id); else next.delete(store.id); return next; })} /><span>{store.name}</span></label>)}{visible.length === 0 && <p>Nenhuma unidade encontrada.</p>}</div></fieldset>}
    <AdminSubmit disabled={mode === "pilot" && chosen.size === 0}>Salvar disponibilidade</AdminSubmit>
  </AdminSettingsForm>;
}
