"use client";

import { useState } from "react";
import { saveFeatureFlag } from "@/app/actions/feature-flags";
import { SettingsSubmitButton } from "@/components/operator/settings-form";

type RolloutState = "off" | "pilot" | "on";

const normalize = (text: string) => text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

export function RolloutForm({ name, state, revision, stores, selected }: {
  name: string; state: RolloutState; revision: number; stores: { id: string; name: string }[]; selected: string[];
}) {
  const [mode, setMode] = useState(state);
  const [search, setSearch] = useState("");
  const [chosen, setChosen] = useState(() => new Set(selected));
  const query = normalize(search);
  const visible = stores.filter(store => chosen.has(store.id) || normalize(store.name).includes(query));

  return <form action={saveFeatureFlag} className="detail-card grid gap-4">
    <input type="hidden" name="key" value={name} />
    <input type="hidden" name="revision" value={revision} />
    <div className="form-field">
      <label htmlFor="rollout-state">Disponibilidade</label>
      <select id="rollout-state" name="state" value={mode} onChange={event => setMode(event.target.value as RolloutState)}>
        <option value="off">Desligada</option>
        <option value="pilot">Apenas unidades escolhidas</option>
        <option value="on">Todas as unidades</option>
      </select>
    </div>
    {mode === "pilot" && <fieldset className="grid min-w-0 gap-2">
      <legend className="font-semibold">Unidades do piloto</legend>
      <div className="form-field">
        <label htmlFor="rollout-store-search">Buscar unidade pelo nome</label>
        <input id="rollout-store-search" type="search" value={search} onChange={event => setSearch(event.target.value)} />
      </div>
      <p className="status-explainer" aria-live="polite">{chosen.size} {chosen.size === 1 ? "unidade selecionada" : "unidades selecionadas"}</p>
      <div className="max-h-72 overflow-y-auto">
        {visible.length === 0 && <p className="status-explainer">Nenhuma unidade encontrada.</p>}
        {visible.map(store => <label key={store.id} className="flex min-h-11 items-center gap-2">
          <input type="checkbox" name="store" value={store.id} checked={chosen.has(store.id)} onChange={event => {
            const checked = event.target.checked;
            setChosen(previous => {
              const next = new Set(previous);
              if (checked) next.add(store.id);
              else next.delete(store.id);
              return next;
            });
          }} />
          <span>{store.name}</span>
        </label>)}
      </div>
    </fieldset>}
    <div><SettingsSubmitButton className="button-primary" disabled={mode === "pilot" && chosen.size === 0}>Salvar disponibilidade</SettingsSubmitButton></div>
  </form>;
}
