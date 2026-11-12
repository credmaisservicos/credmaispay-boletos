import type { ReactNode } from "react";
import { Ban, CalendarX, CircleAlert, CircleCheck, CircleX, Clock3, Hourglass, Loader2, PencilLine, type LucideIcon } from "lucide-react";
import { BUREAU_STATUS } from "@/lib/bureau/items";
import { STORE_APPLICATION_STATUS_LABELS } from "@/lib/ui/labels";

/** Tone of a status on the store screens; the class reuses the global status-pill colors. */
export type StoreTone = "good" | "warn" | "info" | "bad" | "neutral";
const TONE_CLASS: Record<StoreTone, string> = { good: "status-approved", warn: "status-pending", info: "status-info", bad: "status-declined", neutral: "status-review" };

/** Same tone and icon for an application status on every store screen (list, file, customers). */
const APPLICATION: Record<string, [StoreTone, LucideIcon]> = {
  draft: ["neutral", PencilLine],
  submitted: ["warn", Hourglass],
  in_review: ["neutral", Clock3],
  needs_information: ["info", CircleAlert],
  approved: ["good", CircleCheck],
  sale_completed: ["good", CircleCheck],
  rejected: ["bad", CircleX],
  cancelled: ["bad", Ban],
  expired: ["neutral", CalendarX],
};

export function applicationTone(status: string): StoreTone {
  return APPLICATION[status]?.[0] ?? "neutral";
}

export function StoreStatusPill({ tone, icon: Icon, spin = false, children }: { tone: StoreTone; icon?: LucideIcon; spin?: boolean; children: ReactNode }) {
  return <span className={`status-pill store-status ${TONE_CLASS[tone]}`}>{Icon && <Icon size={12} aria-hidden className={spin ? "animate-spin" : undefined} />}{children}</span>;
}

/** Application status for the store; `expired` is an approval past its validity. */
export function StoreApplicationStatus({ status }: { status: string }) {
  const [tone, icon] = APPLICATION[status] ?? ["neutral", undefined];
  return <StoreStatusPill tone={tone} icon={icon}>{status === "expired" ? "Aprovação expirada" : STORE_APPLICATION_STATUS_LABELS[status] ?? status}</StoreStatusPill>;
}

const BUREAU: Record<string, [StoreTone, LucideIcon]> = { processando: ["warn", Loader2], concluido: ["good", CircleCheck], erro: ["bad", CircleX] };

/** Credit-bureau consultation status with the same look as the application status. */
export function StoreBureauStatus({ status }: { status: string }) {
  const [tone, icon] = BUREAU[status] ?? ["neutral", undefined];
  return <StoreStatusPill tone={tone} icon={icon} spin={status === "processando"}>{BUREAU_STATUS[status]?.[0] ?? status}</StoreStatusPill>;
}
