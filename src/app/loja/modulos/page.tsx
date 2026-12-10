import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { loadStoreNetworkAdmin, requireStore } from "@/lib/store/context";
import { storeHelpNavigation, storeNavigation } from "@/lib/store/navigation";
import "./modules.css";

export default async function StoreModulesPage() {
  const [{ membership, unit }, networkAdmin] = await Promise.all([requireStore(), loadStoreNetworkAdmin()]);
  const areas = [...storeNavigation(membership, { multiUnit: unit.multi, networkAdmin }), storeHelpNavigation(membership)]
    .map((area) => ({ ...area, id: area.label.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replace(/ /g, "-") }));

  return <div className="page-content ob-page store-module-directory">
    <header className="store-modules-heading">
      <div>
        <span className="store-modules-eyebrow">Painel da loja</span>
        <h1>Seus módulos</h1>
        <p>Acesse as tarefas da unidade por área de trabalho.</p>
      </div>
    </header>
    <nav className="store-module-index" aria-label="Áreas da loja">
      {areas.map((area) => <a key={area.id} href={`#${area.id}`} className="store-module-index-link">{area.label}</a>)}
    </nav>
    {areas.map((area) => <section id={area.id} key={area.id} className="store-module-section" aria-labelledby={`area-title-${area.id}`}>
      <header className="store-module-section-heading">
        <h2 id={`area-title-${area.id}`}>{area.label}</h2>
        <span>{area.items.flatMap(({ tabs }) => tabs.filter(({ href }) => href !== "/loja")).length} módulos</span>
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
