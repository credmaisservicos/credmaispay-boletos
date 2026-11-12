import { commercialParams } from "@/lib/commercial-reporting";
import { requireOperatorPermission } from "@/lib/operator/context";
import { commercialPeriod, type CommercialFunnel } from "@/components/commercial-reporting-funnel";
import { OperatorFunnelView } from "./funil-view";
export default async function FunnelPage({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const {client}=await requireOperatorPermission("finance");
 const params=commercialParams(await searchParams),period=commercialPeriod(params);
 const [result,stores,members]=await Promise.all([client.rpc("commercial_funnel",{p_from:period.from,p_until:period.until,p_store:period.store,p_seller:period.seller}),client.from("stores").select("id,name").order("name"),client.from("user_memberships").select("user_id,display_name,store_id").in("role",["store_admin","store_staff"])]);
 const sellers=(members.data??[]).filter(member=>!period.store||member.store_id===period.store).map(member=>({id:member.user_id,name:member.display_name??`Pessoa ${member.user_id.slice(0,8)}`}));
 return <OperatorFunnelView params={params} data={result.data as CommercialFunnel|null} failed={Boolean(result.error||stores.error||members.error)} stores={stores.data??[]} sellers={sellers}/>;
}
