"use client";

import { useState } from "react";

/** Due date field that warns when the date is a weekend or a registered holiday. */
export function DueDateInput({ id, name, defaultValue, min, max, holidays }: { id: string; name: string; defaultValue: string; min: string; max: string; holidays: { day: string; name: string }[] }) {
  const [value, setValue] = useState(defaultValue);
  const weekday = value ? new Date(`${value}T12:00:00Z`).getUTCDay() : -1;
  const holiday = holidays.find((item) => item.day === value);
  const warning = holiday ? `É feriado (${holiday.name}).` : weekday === 0 ? "Cai num domingo." : weekday === 6 ? "Cai num sábado." : "";
  return <>
    <input id={id} name={name} type="date" value={value} min={min} max={max} required onChange={(event) => setValue(event.target.value)} />
    {warning && <small className="field-warning">{warning} O boleto pode ser pago no próximo dia útil; se preferir, escolha outra data.</small>}
  </>;
}
