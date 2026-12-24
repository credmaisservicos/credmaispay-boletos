"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Search, X } from "lucide-react";
import { findSettings, SETTINGS_GROUPS, SETTINGS_SECTIONS, settingsHref, type SettingsSection } from "./sections";
import { AdminEmpty, AdminPanel } from "@/components/operator/admin-ui";

export function SettingsDirectory({ summaries }: { summaries: Partial<Record<SettingsSection, string>> }) {
  const [query, setQuery] = useState("");
  const visible = findSettings(query);

  return (
    <div className="a2-settings-directory">
      <label className="a2-settings-search search-box" aria-label="Filtrar nesta lista">
        <Search size={17} aria-hidden="true" />
        <span className="screen-reader-only">Buscar configurações</span>
        <input
          className="input"
          type="search"
          maxLength={120}
          autoComplete="off"
          placeholder="Buscar por nome ou assunto"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {query && (
          <button type="button" onClick={() => setQuery("")} aria-label="Limpar busca">
            <X size={16} />
          </button>
        )}
      </label>
      <p className="a2-settings-count" aria-live="polite">
        {query ? `${visible.length} de ${SETTINGS_SECTIONS.length} seções` : `${SETTINGS_SECTIONS.length} seções em 5 áreas`}
      </p>
      {visible.length === 0 ? (
        <AdminEmpty title="Nenhuma configuração encontrada" description={`Não há resultados para "${query}".`} />
      ) : (
        SETTINGS_GROUPS.map((group) => {
          const sections = visible.filter((section) => section.group === group.label);
          if (!sections.length) return null;
          return (
            <AdminPanel key={group.label} title={group.label} description={group.description} className="a2-settings-group">
              <div className="a2-settings-grid">
                {sections.map((section) => (
                  <Link key={section.slug} href={settingsHref(section.slug)} className="a2-settings-link">
                    <span>
                      <strong>{section.label}</strong>
                      <small>{summaries[section.slug] ?? section.description}</small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </Link>
                ))}
              </div>
            </AdminPanel>
          );
        })
      )}
    </div>
  );
}
