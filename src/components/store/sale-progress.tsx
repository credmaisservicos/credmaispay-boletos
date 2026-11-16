import { CheckCircle2, CircleX, Clock3, MinusCircle } from "lucide-react";

export type SaleProgressStep = {
  label: string;
  status: "done" | "pending" | "cancelled" | "unavailable";
};

const state = {
  done: { label: "Concluído", Icon: CheckCircle2 },
  pending: { label: "Pendente", Icon: Clock3 },
  cancelled: { label: "Cancelado", Icon: CircleX },
  unavailable: { label: "Indisponível", Icon: MinusCircle },
} as const;

export function SaleProgress({ steps }: { steps: SaleProgressStep[] }) {
  return <ul className="lv-stepcards" aria-label="Andamento da venda">
    {steps.map(({ label, status }) => {
      const item = state[status];
      return <li key={label} className={`is-${status}`}>
        <span aria-hidden="true"><item.Icon size={16} /></span>
        <strong>{label}</strong>
        <small>{item.label}</small>
      </li>;
    })}
  </ul>;
}
