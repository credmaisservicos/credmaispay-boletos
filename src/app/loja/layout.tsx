import { Suspense, type ReactNode } from "react";
import Link from "next/link";
import "@/styles/loja-wave.css";
import "@/styles/loja-mobile.css";
import "@/styles/store-lists.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";
import "./vendas.css";
import "@/styles/units.css";
import "@/styles/shadcn.css";
import "@/styles/chronicle-store.css";
import "@/components/chronicle/theme.css";
import "@/components/chronicle/settings.css";
import "@/components/chronicle/queue.css";
import "@/components/chronicle/finance.css";
import "@/styles/erp.css";
import "@/components/orbyn/orbyn.css";
import { AppShell } from "@/components/app-shell";
import { RegisterServiceWorker } from "@/components/register-service-worker";
import { PreviewStrip } from "@/components/preview-strip";
import { ConnectionNotice } from "@/components/store/connection-notice";
import { StoreAssistant } from "@/components/store/store-assistant";
import { storeAssistantConfigured } from "@/lib/ai/store-assistant";
import { UnitGuard } from "@/components/store/unit-guard";
import { UnitSwitcher } from "@/components/store/unit-switcher";
import { StoreTourMount, StoreTourProvider } from "@/components/store/store-tour-launcher";
import { switcherUnits } from "@/lib/store/units.mjs";
import { storeCan } from "@/lib/store/permissions";
import { FeeBlockBanner } from "@/components/store/fee-block-banner";
import { loadStoreNetworkAdmin, requireStore } from "@/lib/store/context";
import { loadPlatformNotice } from "@/lib/notice";
import { loadStoreCounts } from "@/lib/nav-counts";
import { formatDay } from "@/lib/ui/labels";
import { isPreviewMode } from "@/lib/preview/client";
import { z } from "zod";

const contractNotice = z.object({ version: z.string(), effective_on: z.iso.date() });

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const { storeName, storeId, membership, blocked, billingCheckError, client, unit, user } = await requireStore(true);
  // Only accounts with several units get the guard and the switcher; a single-unit account keeps the plain flow.
  const counts = blocked ? Promise.resolve({}) : loadStoreCounts(client, storeId, membership.role === "store_admin").catch(() => ({}));
  const [notice, units, networkAdmin, terms, nextTerms, preview] = await Promise.all([
    loadPlatformNotice(client, membership),
    unit.multi ? client.rpc("my_units").then(({ data }) => data ?? []) : [],
    loadStoreNetworkAdmin(),
    client.rpc("store_terms_required"),
    membership.role === "store_admin" ? client.rpc("store_terms_notice_banner") : { data: null },
    isPreviewMode(),
  ]);
  const upcoming = contractNotice.safeParse(nextTerms.data);
  const storeTourEnabled = !preview && !blocked && !unit.needsChoice && !billingCheckError && !terms.error && terms.data === false;
  const navigationScope = `${user.id}:${storeId}`;
  return <StoreTourProvider unitKey={navigationScope} enabled={!blocked}><AppShell area="store" navigationScope={navigationScope} storeId={storeId} storeName={storeName} role={membership.role}
    staffProfile={"staff_profile" in membership ? membership.staff_profile : null}
    staffPermissions={"staff_permissions" in membership ? membership.staff_permissions : null}
    blocked={blocked} notice={notice} counts={counts} networkAdmin={networkAdmin}
    unitSwitcher={unit.multi ? <UnitSwitcher units={switcherUnits(units)} currentId={storeId} networkAdmin={networkAdmin} /> : null}
    storeTour={!blocked && <StoreTourMount key={navigationScope} canSell={storeCan(membership, "propostas_criar")} scope={storeTourEnabled ? navigationScope : undefined} />}>
    <RegisterServiceWorker area="panel" />
    {unit.multi && <UnitGuard unitId={storeId} />}
    <PreviewStrip area="store" />
    <ConnectionNotice />
    {/* Every member, including a blocked unit: it only explains the panel from the guides and sees no customer data. */}
    {!preview && storeAssistantConfigured() && <StoreAssistant />}
    {upcoming.success && <div className="info-banner" role="status">
      Há uma atualização do contrato da unidade prevista para {formatDay(upcoming.data.effective_on)}.
      <Link href="/loja/contratos#alteracao-contratual" className="button-secondary ml-2">Ver mudanças</Link>
    </div>}
    {terms.data === true && <div className="info-banner" role="status">Para enviar novas solicitações, o responsável desta unidade precisa aceitar o contrato vigente.
      {membership.role === "store_admin" && <Link href="/loja/contratos" className="button-secondary ml-2">Conferir contrato</Link>}
    </div>}
    <div className="loja-wave"><Suspense fallback={null}><FeeBlockBanner client={client} storeId={storeId} blocked={blocked} /></Suspense>{children}</div>
  </AppShell></StoreTourProvider>;
}
