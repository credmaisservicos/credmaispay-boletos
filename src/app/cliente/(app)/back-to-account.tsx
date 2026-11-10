import Link from "next/link";
import { ArrowLeft } from "lucide-react";

/** Account subpages sit outside the bottom nav, so they link back to "Conta". */
export function BackToAccount() {
  return <div><Link href="/cliente/mais" className="capp-back"><ArrowLeft size={16} aria-hidden /> Voltar para Conta</Link></div>;
}
