import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { historyReturnHref } from "./navigation.mjs";

/** App subpages outside the bottom nav link back to "Mais". */
export function BackToAccount({ history }: { history?: string | string[] }) {
  const historyHref = historyReturnHref(history);
  return <div><Link href={historyHref ?? "/cliente/mais"} className="capp-back"><ArrowLeft size={16} aria-hidden /> {historyHref ? "Voltar ao histórico" : "Voltar para Mais"}</Link></div>;
}
