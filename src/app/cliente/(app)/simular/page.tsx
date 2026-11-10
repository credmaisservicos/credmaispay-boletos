import Link from "next/link";
import { SimulatorWidget, type SimulationRates } from "@/components/simulator-widget";
import { customerRpc } from "@/lib/customer/session";
import { BackToAccount } from "../back-to-account";

/** Customer simulates a new purchase with the current rates. */
export default async function CustomerSimulatorPage() {
  const rates = await customerRpc<SimulationRates>("public_simulation_rates", {});
  return <>
    <BackToAccount /><h1 className="capp-title">Simular nova compra</h1>
    {rates ? <SimulatorWidget rates={rates} variant="app" /> : <p className="capp-muted">Simulação indisponível agora.</p>}
    <Link className="capp-button" href="/cliente/oportunidades">Salvar intenção de próxima compra</Link>
    <Link className="capp-button is-secondary" href="/cliente/lojas">Ver lojas parceiras</Link>
  </>;
}
