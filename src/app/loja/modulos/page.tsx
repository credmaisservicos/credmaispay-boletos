import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { PageHeader } from "@/components/chronicle/page-header";
import { loadStoreNetworkAdmin, requireStore } from "@/lib/store/context";
import { storeHelpNavigation, storeNavigation } from "@/lib/store/navigation";
import "./modules.css";

export default async function StoreModulesPage() {
  const [{ membership, unit }, networkAdmin] = await Promise.all([requireStore(), loadStoreNetworkAdmin()]);
  const areas = [...storeNavigation(membership, { multiUnit: unit.multi, networkAdmin }), storeHelpNavigation(membership)]
    .map((area) => ({ ...area, id: area.label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/ /g, "-") }));

  return <div className="chronicle-page chronicle-queue store-module-directory">
    <PageHeader title="Seus módulos" description="Acesse as tarefas da unidade por área." />
    <nav className="store-module-index" aria-label="Áreas da loja">
      {areas.map((area) => <a key={area.id} href={`#${area.id}`} className="store-module-index-link">{area.label}</a>)}
    </nav>
    {areas.map((area) => <section id={area.id} key={area.id} className="chronicle-widget store-module-section" aria-labelledby={`area-title-${area.id}`}>
      <header className="chronicle-widget-header">
        <h2 id={`area-title-${area.id}`}>{area.label}</h2>
      </header>
      <ul className="store-module-links">
        {area.items.flatMap(({ icon: Icon, tabs }) => tabs.filter(({ href }) => href !== "/loja").map(({ href, label, description }) => <li key={href}>
          <Link href={href} className="store-module-card">
            <span className="store-module-icon"><Icon size={19} aria-hidden /></span>
            <span className="store-module-copy"><strong>{label}</strong><small>{description}</small></span>
            <span className="store-module-arrow" aria-hidden="true"><ArrowRight size={16} /></span>
          </Link>
        </li>))}
      </ul>
    </section>)}
  </div>;
}
