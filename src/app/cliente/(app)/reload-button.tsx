"use client";

import { RotateCcw } from "lucide-react";

/** Reloads the page (used when the database could not be reached; the session is kept). */
export function ReloadButton() {
  return <button type="button" className="capp-button" onClick={() => window.location.reload()}><RotateCcw size={16} aria-hidden /> Tentar de novo</button>;
}
