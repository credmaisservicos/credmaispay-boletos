import { formatDateTime } from "@/lib/ui/labels";
import "./store-extras.css";

/** Mini timeline of one anticipation (generated, approved, in the store account) from the payout's own timestamps. */
export function PayoutSteps({ status, createdAt, approvedAt, completedAt }: { status: string; createdAt: string; approvedAt: string | null; completedAt: string | null }) {
  const approved = Boolean(approvedAt) || ["pending", "processing", "completed", "failed"].includes(status);
  const steps = [
    { label: "Gerada", at: createdAt, done: true },
    { label: "Aprovada", at: approvedAt, done: approved },
    status === "failed" ? { label: "Em revisão", at: null, done: false, bad: true }
      : status === "cancelled" ? { label: "Cancelada", at: null, done: false, bad: true }
      : { label: "Na conta", at: completedAt, done: status === "completed" },
  ];
  const current = steps.findIndex((step) => !step.done);
  return <ol className="ps-steps" aria-label="Andamento da antecipação">{steps.map((step, index) => <li key={step.label} className={step.done ? "is-done" : "bad" in step && step.bad ? "is-bad" : index === current ? "is-now" : undefined}>
    <i aria-hidden /><span>{step.label}</span><small>{step.at ? formatDateTime(step.at) : step.done ? "feito" : index === current && !("bad" in step) ? "aguardando" : ""}</small>
  </li>)}</ol>;
}
