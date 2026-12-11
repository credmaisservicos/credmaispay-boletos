"use client";

import { useActionState } from "react";
import { unstable_rethrow } from "next/navigation";
import { saveGoal } from "@/app/actions/store-tools";
import { storeFormValues, type StoreFormState } from "@/lib/store/form-state";

type Props = { draftKey: string; userId: string | null; month: string; monthLabel: string; target: string; returnFields: Record<string, string> };
export function StoreGoalForm(props: Props) { return <GoalFields key={props.draftKey} {...props} />; }
function GoalFields({ userId, month, monthLabel, target, returnFields }: Props) {
  const [state, action, pending] = useActionState<StoreFormState, FormData>(async (previous, data) => {
    try { return await saveGoal(previous, data); }
    catch (error) {
      unstable_rethrow(error);
      return { message: "A conexão falhou. Confira a meta antes de tentar novamente. O valor digitado foi mantido.", values: storeFormValues(data, ["target", "month", "user_id", "periodo", "q", "ordem", "pagina"]) };
    }
  }, {});
  return <form action={action} className="goal-form" key={JSON.stringify(state.values ?? {})}>
    {Object.entries(returnFields).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
    {userId && <input type="hidden" name="user_id" value={userId} />}<input type="hidden" name="month" value={month} />
    {state.message && <p className="form-error" role="alert">{state.message}</p>}
    <label className="store-filter-field" htmlFor={`goal-${userId ?? "loja"}`}>Meta de {monthLabel} em reais<input id={`goal-${userId ?? "loja"}`} name="target" inputMode="decimal" autoComplete="off" maxLength={20} required placeholder="Ex.: 10.000,00" defaultValue={state.values?.target ?? target} /></label>
    <button className="chronicle-button" data-primary type="submit" disabled={pending}>{pending ? "Salvando…" : "Salvar meta"}</button>
  </form>;
}
