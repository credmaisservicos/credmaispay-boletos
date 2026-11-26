import { Suspense, type ReactNode } from "react";
import type { NetworkUnit } from "@/app/unidades/network-overview";
import "@/styles/loja-wave.css";
import "@/styles/loja-mobile.css";
import "@/styles/store-lists.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";
import "./vendas.css";
import "@/styles/units.css";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { ConnectionNotice } from "@/components/store/connection-notice";
import { UnitGuard } from "@/components/store/unit-guard";
import { UnitSwitcher } from "@/components/store/unit-switcher";
import { switcherUnits } from "@/lib/store/units.mjs";
import { FeeBlockBanner } from "@/components/store/fee-block-banner";
import { requireStore } from "@/lib/store/context";
import { loadPlatformNotice } from "@/lib/notice";
import { loadStoreCounts } from "@/lib/nav-counts";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const { storeName, storeId, membership, blocked, client, unit } = await requireStore(true);
  // Only accounts with several units get the guard and the switcher; a single-unit account keeps the plain flow.
  const counts = blocked ? Promise.resolve({}) : loadStoreCounts(client, storeId).catch(() => ({}));
  const [notice, units, network] = await Promise.all([
    loadPlatformNotice(client),
    unit.multi ? client.rpc("my_units").then(({ data }) => data ?? []) : [],
    membership.role === "store_admin" ? client.rpc("my_store_network").then(({ data }) => data ?? []) : [],
  ]);
  const networkAdmin = Array.isArray(network) && (network as NetworkUnit[]).some((item) => item.store_id === storeId && item.active);
  return <AppShell area="store" storeName={storeName} role={membership.role} staffProfile={"staff_profile" in membership ? membership.staff_profile ?? null : null} staffPermissions={"staff_permissions" in membership ? membership.staff_permissions ?? null : null} blocked={blocked} notice={notice} counts={counts} networkAdmin={networkAdmin} unitSwitcher={unit.multi ? <UnitSwitcher units={switcherUnits(units)} currentId={storeId} networkAdmin={networkAdmin} /> : null}>
    {unit.multi && <UnitGuard unitId={storeId} />}
    <PreviewStrip area="store" />
    <ConnectionNotice />
    <div className="loja-wave"><Suspense fallback={null}><FeeBlockBanner client={client} storeId={storeId} blocked={blocked} /></Suspense>{children}</div>
  </AppShell>;
}
