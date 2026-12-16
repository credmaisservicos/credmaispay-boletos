"use client";

import { Download } from "lucide-react";

const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

export function AdminCsvButton({ filename, rows, label }: { filename: string; rows: string[][]; label: string }) {
  const download = () => {
    const csv = `\uFEFF${rows.map((line) => line.map(cell).join(";")).join("\r\n")}`;
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return <button type="button" className="a2-button is-secondary" onClick={download} disabled={rows.length < 2}><Download size={14} aria-hidden="true" />{label}</button>;
}
