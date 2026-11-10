import { commercialParams } from "@/lib/commercial-reporting";
import { requireStoreCan } from "@/lib/store/context";
import { CommercialFunnelView,commercialPeriod,type CommercialFunnel } from "@/components/commercial-reporting-funnel";
export default async function FunnelPage({searchParams}:{searchParams:Promise<Record<string,string|undefined>>}){
 const {client,storeId}=await requireStoreCan("vender");
 const params=commercialParams(await searchParams),period=commercialPeriod(params);
 const [result,stores,members]=await Promise.all([client.rpc("commercial_funnel",{p_from:period.from,p_until:period.until,p_store:period.store,p_seller:period.seller}),Promise.resolve({data:[],error:null}),client.from("user_memberships").select("user_id,display_name,store_id").eq("store_id",storeId).eq("active",true)]);
 const sellers=(members.data??[]).filter(member=>!period.store||member.store_id===period.store).map(member=>({id:member.user_id,name:member.display_name??`Pessoa ${member.user_id.slice(0,8)}`}));
 return <CommercialFunnelView params={params} data={result.data as CommercialFunnel|null} failed={Boolean(result.error||stores.error||members.error)} operator={false} stores={stores.data??[]} sellers={sellers}/>;
}
