"use client";

import { useState } from "react";
import { MessageCircle } from "lucide-react";
import { CopyButton } from "@/components/copy-button";

/** Link with an origin (?ref=) per seller, material or social network. */
export function OriginLink({ link, storeName }: { link: string; storeName: string }) {
  const [origin, setOrigin] = useState("");
  // Same shape the public page accepts: lower case letters, digits, - and _ (max 40).
  const ref = origin.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim().replace(/\s+/g, "-").replace(/[^a-z0-9_-]/g, "").slice(0, 40);
  const full = ref ? `${link}?ref=${ref}` : link;
  return <section className="chronicle-widget no-print">
    <h2>Link com origem</h2>
    <p>Crie um link para cada vendedor, rede social ou material. Em Fichas online, cada envio mantém a origem escolhida. As visitas são agrupadas por canal.</p>
    <div className="form-grid">
      <div className="form-field"><label htmlFor="origin-name">Origem (ex.: maria, instagram, panfleto)</label><input id="origin-name" value={origin} onChange={(event) => setOrigin(event.target.value)} maxLength={40} placeholder="instagram" /></div>
    </div>
    {ref && <div className="pix-box mt-2"><label htmlFor="origin-link">Link com origem “{ref}”</label><textarea id="origin-link" readOnly value={full} rows={2} /></div>}
    {ref && <div className="inline-actions mt-2">
      <CopyButton value={full} label="Copiar link" />
      <a className="chronicle-button" href={`https://wa.me/?text=${encodeURIComponent(`Compre no crediário da ${storeName}! Preencha sua ficha pelo celular: ${full}`)}`} target="_blank" rel="noreferrer"><MessageCircle size={14} /> Compartilhar no WhatsApp</a>
    </div>}
  </section>;
}
