import { OpportunityFields } from "../field-forms";
import { FIELD_STAGES, type FieldModulePanel, type FieldOpportunity } from "@/lib/customer-field-modules-data";
export function FieldModuleFeedback({error,saved}:{error?:string;saved?:string}){return <>{error&&<p className="capp-toast is-bad" role="alert">Não foi possível salvar. Confira os dados e seu acesso à equipe. Tente novamente.</p>}{saved&&<p className="capp-toast is-good" role="status">Registro salvo.</p>}</>;}
export function OpportunityForm({panel,stores,item,returnTo}:{panel:FieldModulePanel;stores:{slug:string;name:string}[];item?:FieldOpportunity;returnTo:string}) {
 return <OpportunityFields me={panel.me} members={panel.members} stores={stores} stages={FIELD_STAGES} item={item} returnTo={returnTo} />;
}
