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
    <header className="ob-hello">
      <div><h1>Todos os módulos</h1><p>Encontre o que você quer fazer nesta unidade.</p></div>
    </header>
    <nav className="store-module-index" aria-label="Áreas da loja">
      {areas.map((area) => <a key={area.id} href={`#${area.id}`} className="ob-chip">{area.label}</a>)}
    </nav>
    {areas.map((area) => <section id={area.id} key={area.id} aria-labelledby={`area-title-${area.id}`}>
      <h2 id={`area-title-${area.id}`}>{area.label}</h2>
      <ul className="store-module-links">
        {area.items.flatMap(({ icon: Icon, tabs }) => tabs.filter(({ href }) => href !== "/loja").map(({ href, label, description }) => <li key={href}>
          <Link href={href}>
            <Icon size={18} aria-hidden />
            <span><strong>{label}</strong><small>{description}</small></span>
            <ArrowRight size={16} aria-hidden />
          </Link>
        </li>))}
      </ul>
    </section>)}
  </div>;
}
