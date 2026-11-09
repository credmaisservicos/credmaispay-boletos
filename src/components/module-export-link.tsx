import { moduleExportHref, type ExportArea } from "@/lib/module-exports";

export function ModuleExportLink({ area, module, params, label = "Exportar CSV" }: { area: ExportArea; module: string; params: Record<string, unknown>; label?: string }) {
  return <div className="mb-3 flex flex-wrap items-center gap-3"><a className="button-secondary" href={moduleExportHref(area,module,params)}>{label}</a><span className="form-microcopy">Filtros atuais · até 5.000 linhas por arquivo.</span></div>;
}
