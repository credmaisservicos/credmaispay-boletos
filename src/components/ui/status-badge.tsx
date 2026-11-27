export function StatusBadge({ label, tone }: {
  label: string;
  tone: "approved" | "cancelled" | "declined" | "info" | "pending" | "review";
}) {
  return <span className={`status-pill status-${tone}`}>{label}</span>;
}
