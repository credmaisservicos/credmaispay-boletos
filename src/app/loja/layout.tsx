import { Suspense, type ReactNode } from "react";
import "@/styles/loja-wave.css";
import "@/styles/loja-mobile.css";
import "@/styles/store-lists.css";
import "@/styles/operator-bento.css";
import "@/styles/operator-motion.css";
import "./vendas.css";
import { AppShell } from "@/components/app-shell";
import { PreviewStrip } from "@/components/preview-strip";
import { ConnectionNotice } from "@/components/store/connection-notice";
import { FeeBlockBanner } from "@/components/store/fee-block-banner";
import { requireStore } from "@/lib/store/context";
import { loadPlatformNotice } from "@/lib/notice";
import { loadStoreCounts } from "@/lib/nav-counts";

export default async function StoreLayout({ children }: { children: ReactNode }) {
  const { storeName, storeId, membership, blocked, client, user } = await requireStore(true);
  const userFirstName = String(user.user_metadata?.full_name ?? "").trim().split(/\s+/)[0];
  const counts = blocked ? Promise.resolve({}) : loadStoreCounts(client, storeId).catch(() => ({}));
  const notice = await loadPlatformNotice(client);
  return <AppShell area="store" storeName={storeName} userFirstName={userFirstName} role={membership.role} staffProfile={"staff_profile" in membership ? membership.staff_profile ?? null : null} staffPermissions={"staff_permissions" in membership ? membership.staff_permissions ?? null : null} blocked={blocked} notice={notice} counts={counts}>
    <PreviewStrip area="store" />
    <ConnectionNotice />
    <div className="loja-wave"><Suspense fallback={null}><FeeBlockBanner client={client} storeId={storeId} blocked={blocked} /></Suspense>{children}</div>
  </AppShell>;
}
