"use client";

import { useState } from "react";
import { Download } from "lucide-react";
import { CopyButton } from "@/components/copy-button";

/** Builds a story (1080×1920) or post (1080×1080) image with the store's QR, and links with origin. */
export function StoryMaker({ storeName, link, qrLink }: { storeName: string; link: string; qrLink: string }) {
  const [headline, setHeadline] = useState("Compre agora e pague no carnê!");
  const [ref, setRef] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const cleanRef = ref.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9_-]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  const tracked = cleanRef ? `${link}?ref=${cleanRef}` : link;
  const embed = `<a href="${tracked}" target="_blank" rel="noopener" style="display:inline-block;padding:14px 22px;border-radius:12px;background:#0867f2;color:#fff;font:700 16px Arial,sans-serif;text-decoration:none">Comprar no crediário</a>`;

  async function render(format: "story" | "post") {
    if (busy || !headline.trim()) return;
    setBusy(true);
    setError("");
    try {
    const { default: QRCode } = await import("qrcode");
    const width = 1080, height = format === "story" ? 1920 : 1080;
    const canvas = document.createElement("canvas"); canvas.width = width; canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas indisponível");
    const gradient = ctx.createLinearGradient(0, 0, width, height); gradient.addColorStop(0, "#0b74ff"); gradient.addColorStop(1, "#0a3fa8");
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
    const wrap = (text: string, y: number, size: number, max = width - 140) => {
      ctx.font = `800 ${size}px Arial`; const words = text.split(" "); let line = ""; let cursor = y;
      for (const word of words) { const test = line ? `${line} ${word}` : word; if (ctx.measureText(test).width > max && line) { ctx.fillText(line, width / 2, cursor); line = word; cursor += size * 1.15; } else line = test; }
      ctx.fillText(line, width / 2, cursor); return cursor + size * 1.15;
    };
    const top = format === "story" ? 260 : 150;
    ctx.font = "700 44px Arial"; ctx.globalAlpha = 0.85; ctx.fillText(storeName.toUpperCase(), width / 2, top - 90); ctx.globalAlpha = 1;
    const afterTitle = wrap(headline, top, format === "story" ? 96 : 76);
    const qr = await QRCode.toDataURL(cleanRef ? tracked : qrLink, { margin: 1, width: format === "story" ? 620 : 420 });
    const image = new Image(); image.src = qr; await image.decode();
    const size = format === "story" ? 620 : 420; const qrY = afterTitle + (format === "story" ? 60 : 20);
    ctx.fillStyle = "#ffffff"; ctx.beginPath(); ctx.roundRect((width - size - 60) / 2, qrY - 30, size + 60, size + 60, 40); ctx.fill();
    ctx.drawImage(image, (width - size) / 2, qrY, size, size);
    ctx.fillStyle = "#ffffff"; ctx.font = `700 ${format === "story" ? 52 : 40}px Arial`;
    ctx.fillText("Aponte a câmera e faça sua ficha", width / 2, qrY + size + (format === "story" ? 130 : 90));
    ctx.font = `400 ${format === "story" ? 36 : 28}px Arial`; ctx.globalAlpha = 0.8;
    ctx.fillText("Crediário CredMaisPay · sujeito a análise", width / 2, height - (format === "story" ? 120 : 60)); ctx.globalAlpha = 1;
    const anchor = document.createElement("a"); anchor.download = `${format}-${cleanRef || "loja"}.png`; anchor.href = canvas.toDataURL("image/png"); anchor.click();
    } catch { setError("Não foi possível gerar a imagem. Confira a conexão e tente novamente."); }
    finally { setBusy(false); }
  }

  return <section className="detail-card no-print decision-form">
    <h2>Story, post e links com origem</h2>
    <p>Gere uma imagem com o QR da sua ficha para postar no Instagram ou no Status do WhatsApp. Use uma origem (ex.: nome do vendedor ou “vitrine”) para saber de onde vieram as fichas.</p>
    <div className="form-grid">
      <div className="form-field"><label htmlFor="story-headline">Frase de destaque</label><input id="story-headline" value={headline} maxLength={70} disabled={busy} onChange={(event) => setHeadline(event.target.value)} /></div>
      <div className="form-field"><label htmlFor="story-origin">Origem (opcional)</label><input id="story-origin" value={ref} maxLength={40} disabled={busy} onChange={(event) => setRef(event.target.value)} placeholder="Ex.: joao, vitrine, instagram…" /></div>
    </div>
    <div className="pix-box"><label htmlFor="story-tracked-link">Link com origem</label><textarea id="story-tracked-link" readOnly rows={2} value={tracked} /></div>
    {error && <p className="form-error" role="alert">{error}</p>}
    {busy && <p role="status">Gerando imagem…</p>}
    <div className="inline-actions">
      <CopyButton value={tracked} label="Copiar link" />
      <button className="button-primary" type="button" disabled={busy || !headline.trim()} aria-busy={busy} onClick={() => void render("story")}><Download size={14} aria-hidden /> Baixar story (1080×1920)</button>
      <button className="button-secondary" type="button" disabled={busy || !headline.trim()} aria-busy={busy} onClick={() => void render("post")}><Download size={14} aria-hidden /> Baixar post (1080×1080)</button>
      <CopyButton value={embed} label="Copiar botão para o site da loja" />
    </div>
  </section>;
}
