import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { historyReturnHref } from "./navigation.mjs";

/** Account subpages sit outside the bottom nav, so they link back to "Conta". */
export function BackToAccount({ history }: { history?: string | string[] }) {
  const historyHref = historyReturnHref(history);
  return <div><Link href={historyHref ?? "/cliente/mais"} className="capp-back"><ArrowLeft size={16} aria-hidden /> {historyHref ? "Voltar ao histórico" : "Voltar para Conta"}</Link></div>;
}
