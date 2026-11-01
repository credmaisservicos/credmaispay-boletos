import { CalendarOff } from "lucide-react";
import { addHoliday, removeHoliday } from "@/app/actions/wave2";
import { requireOperator } from "@/lib/operator/context";
import { formatDay, todayInBrazil } from "@/lib/ui/labels";

/** Holidays: the store is warned when the first due date falls on one (or on a weekend). */
export default async function HolidaysPage() {
  const { client } = await requireOperator();
  const { data } = await client.from("holidays").select("day, name").gte("day", todayInBrazil(-30)).order("day").limit(200);
  return <div className="page-content">
    <div className="page-heading"><div><p className="eyebrow">Sistema</p><h1>Feriados</h1><p>Usados para avisar a loja quando o 1º vencimento cai em feriado ou fim de semana. Inclua os feriados municipais das cidades das lojas.</p></div></div>
    <form action={addHoliday} className="detail-card target-form mb-3"><CalendarOff size={16} /><input name="day" type="date" required /><input name="name" required maxLength={80} placeholder="Nome do feriado" /><button className="button-primary" type="submit">Adicionar</button></form>
    <ul className="action-list">{(data ?? []).map((row) => <li key={row.day} className="action-item"><div className="min-w-0"><strong>{formatDay(row.day)}</strong><small>{row.name}</small></div><form action={removeHoliday}><input type="hidden" name="day" value={row.day} /><button className="table-link" type="submit">Remover</button></form></li>)}</ul>
  </div>;
}
