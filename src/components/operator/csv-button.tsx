"use client";

// A leading = + - @ would run as a spreadsheet formula, so it gets a quote in front.
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`;

/** Downloads rows already loaded on the page as a CSV file (semicolon, UTF-8 with BOM for Excel). Nothing is requested from the server. */
export function CsvButton({ filename, rows, label, className = "ob-btn", disabled = false }: { filename: string; rows: string[][]; label: string; className?: string; disabled?: boolean }) {
  const download = () => {
    const url = URL.createObjectURL(new Blob([`﻿${rows.map((line) => line.map(cell).join(";")).join("\r\n")}`], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    link.click();
    URL.revokeObjectURL(url);
  };
  return <button type="button" className={className} onClick={download} disabled={disabled || rows.length < 2}>{label}</button>;
}
