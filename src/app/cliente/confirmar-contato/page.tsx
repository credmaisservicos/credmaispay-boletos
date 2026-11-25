import type { Metadata } from "next";
import { RecoveryContactConfirmation } from "./recovery-confirmation";
import "../login.css";
import { AuthCard } from "../../entrar/auth-card";

export const metadata: Metadata = { title: "Confirmar contato · CredMaisPay", robots: { index: false, follow: false }, referrer: "no-referrer" };

/** The recovery bearer stays in the fragment, outside server logs and link previews. */
export default function ConfirmCustomerContactPage() {
  return <AuthCard title="Confirmar meu novo contato" customer>
    <RecoveryContactConfirmation />
  </AuthCard>;
}
