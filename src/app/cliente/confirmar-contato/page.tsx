import type { Metadata } from "next";
import Image from "next/image";
import { RecoveryContactConfirmation } from "./recovery-confirmation";
import "@/styles/operator-motion.css";
import "../login.css";

export const metadata: Metadata = { title: "Confirmar contato · CredMaisPay", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** The recovery bearer stays in the fragment, outside server logs and link previews. */
export default function ConfirmCustomerContactPage() {
  return <main className="capp-login"><section className="capp-login-card">
    <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={180} height={60} className="capp-logo" priority />
    <h1>Confirmar meu novo contato</h1><RecoveryContactConfirmation />
  </section></main>;
}
