import Image from "next/image";
import { VerifyForm } from "./verify-form";

export default function VerifyPage() {
  return <main className="auth-page">
    <section className="auth-brand-panel">
      <Image src="/brand/credmaispay.png" alt="CredMaisPay" width={2170} height={725} priority />
      <div>
        <h1>Verificação<br /><span>em duas etapas.</span></h1>
        <p>Sua conta está protegida por um código do aplicativo autenticador.</p>
      </div>
      <p className="!m-0 !text-xs !text-[#93a3b9]">Acesso restrito a lojas e operadores autorizados.</p>
    </section>
    <section className="auth-main">
      <div className="auth-card">
        <p className="eyebrow">CredMaisPay Boletos</p>
        <h2>Digite o código</h2>
        <p>Abra o aplicativo autenticador e informe o código de 6 dígitos.</p>
        <VerifyForm />
      </div>
    </section>
  </main>;
}
