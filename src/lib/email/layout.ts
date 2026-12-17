/**
 * Branded HTML e-mail (table layout, inline styles: works in Gmail, Outlook and phone clients).
 * Every customer and operator e-mail goes through here so they all look the same.
 */
export type EmailContent = {
  title: string;
  /** Short text shown by the inbox next to the subject. */
  preheader?: string;
  paragraphs?: string[];
  /** Paragraphs shown after the button. */
  after?: string[];
  /** One-time code shown in a large box. */
  code?: string;
  /** Label/value lines (amount, due date, protocol…). */
  rows?: [string, string][];
  button?: { label: string; url: string };
  /** Bulleted items (operator alerts). */
  items?: string[];
  note?: string;
  tone?: "brand" | "good" | "warn";
};

const BRAND = "#0867f2", INK = "#15171b", MUTED = "#6b7280", LINE = "#e5e8ed";
const TONES = { brand: BRAND, good: "#168653", warn: "#b45309" } as const;

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" })[char]!);

/** Escapes the text, keeps line breaks and turns https links into clickable links. */
function richText(text: string) {
  return escapeHtml(text).replace(/https:\/\/[^\s<]+?(?=[.,;:!?)]*(?:\s|<|$))/g, (url) => `<a href="${url}" style="color:${BRAND};text-decoration:underline;word-break:break-all">${url}</a>`).replace(/\n/g, "<br>");
}

function publicBase() {
  const host = process.env.STORE_HOST;
  return host ? `https://${host}` : "https://crediario.sejacredmais.com";
}

export function emailLayout(content: EmailContent) {
  const accent = TONES[content.tone ?? "brand"];
  const paragraph = (text: string) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:${INK}">${richText(text)}</p>`;
  const parts: string[] = [];
  for (const text of content.paragraphs ?? []) parts.push(paragraph(text));
  if (content.code) parts.push(`<div style="margin:6px 0 18px;padding:18px;border-radius:14px;background:#eef4ff;border:1px solid #cfe0ff;text-align:center"><div style="font-size:12px;color:${MUTED};text-transform:uppercase;letter-spacing:.08em;margin-bottom:6px">Seu código</div><div style="font-family:'Courier New',monospace;font-size:34px;font-weight:bold;letter-spacing:10px;color:${INK}">${escapeHtml(content.code)}</div></div>`);
  if (content.rows?.length) parts.push(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:4px 0 18px;border:1px solid ${LINE};border-radius:12px;border-collapse:separate;overflow:hidden">${content.rows.map(([label, value], index) => `<tr><td style="padding:11px 14px;font-size:13px;color:${MUTED};${index ? `border-top:1px solid ${LINE};` : ""}">${escapeHtml(label)}</td><td style="padding:11px 14px;font-size:14px;font-weight:bold;color:${INK};text-align:right;${index ? `border-top:1px solid ${LINE};` : ""}">${escapeHtml(value)}</td></tr>`).join("")}</table>`);
  if (content.items?.length) parts.push(`<ul style="margin:0 0 16px;padding-left:20px;font-size:14px;line-height:1.6;color:${INK}">${content.items.join("")}</ul>`);
  if (content.button) parts.push(`<table role="presentation" cellpadding="0" cellspacing="0" style="margin:8px 0 18px"><tr><td style="border-radius:12px;background:${accent}"><a href="${escapeHtml(content.button.url)}" style="display:inline-block;padding:14px 24px;font-size:15px;font-weight:bold;color:#ffffff;text-decoration:none;border-radius:12px">${escapeHtml(content.button.label)}</a></td></tr></table>`);
  for (const text of content.after ?? []) parts.push(paragraph(text));
  if (content.note) parts.push(`<p style="margin:4px 0 0;font-size:12px;line-height:1.6;color:${MUTED}">${richText(content.note)}</p>`);

  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(content.title)}</title></head>
<body style="margin:0;padding:0;background:#eef2f7;font-family:Arial,Helvetica,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(content.preheader ?? content.title)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#eef2f7"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px">
<tr><td style="padding:0 4px 16px"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="vertical-align:middle;padding-right:9px"><img src="${publicBase()}/brand/credcompras-192.png" width="32" height="32" alt="" style="display:block;width:32px;height:32px;border:0;border-radius:8px"></td><td style="vertical-align:middle;font-family:Arial,Helvetica,sans-serif;font-size:19px;font-weight:700;color:#0a1d4d">CredCompras</td></tr></table></td></tr>
<tr><td style="background:#ffffff;border-radius:18px;border:1px solid ${LINE};overflow:hidden">
<div style="height:5px;background:${accent};border-radius:18px 18px 0 0"></div>
<div style="padding:28px 28px 22px">
<h1 style="margin:0 0 16px;font-size:22px;line-height:1.3;color:${INK}">${escapeHtml(content.title)}</h1>
${parts.join("\n")}
</div></td></tr>
<tr><td style="padding:18px 8px;text-align:center;font-size:12px;line-height:1.6;color:${MUTED}">CredCompras · Crediário<br>Mensagem automática, não responda este e-mail.<br>Pague somente por boletos e links enviados pela CredCompras.</td></tr>
</table></td></tr></table></body></html>`;
}

/**
 * Turns a plain message (editable templates, WhatsApp-style text) into the layout: a block that is
 * only a link becomes the button, the given code goes in the code box, other links stay inline.
 */
export function emailFromText(text: string, { title, buttonLabel = "Abrir", tone, note, code }: { title: string; buttonLabel?: string; tone?: EmailContent["tone"]; note?: string; code?: string }) {
  const blocks = text.replace(/\r\n/g, "\n").split(/\n{2,}/).map((block) => block.trim()).filter(Boolean);
  let button: EmailContent["button"];
  const paragraphs: string[] = [], after: string[] = [];
  for (const block of blocks) {
    if (!button && /^https:\/\/\S+$/.test(block)) { button = { label: buttonLabel, url: block }; continue; }
    (button ? after : paragraphs).push(block);
  }
  return emailLayout({ title, preheader: paragraphs[0]?.slice(0, 120), paragraphs, after, button, code, tone, note });
}
