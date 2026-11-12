import Link from "next/link";
import { SimulatorWidget, type SimulationRates } from "@/components/simulator-widget";
import { customerRpc } from "@/lib/customer/session";
import { BackToAccount } from "../back-to-account";

/** Customer simulates a new purchase with the current rates. */
export default async function CustomerSimulatorPage() {
  const rates = await customerRpc<SimulationRates>("public_simulation_rates", {});
  return <>
    <BackToAccount /><div className="capp-page-heading"><h1 className="capp-title">Simular nova compra</h1><p>Veja o valor das parcelas com as taxas de hoje. É só uma simulação: não cria cobrança nem aprova crédito.</p></div>
    {rates ? <SimulatorWidget rates={rates} variant="app" /> : <div className="capp-empty" role="status"><strong>Simulação indisponível agora</strong><small>Não foi possível carregar as taxas. Tente de novo em instantes ou veja as lojas parceiras.</small></div>}
    <Link className="capp-button" href="/cliente/oportunidades">Salvar intenção de próxima compra</Link>
    <Link className="capp-button is-secondary" href="/cliente/lojas">Ver lojas parceiras</Link>
  </>;
}
