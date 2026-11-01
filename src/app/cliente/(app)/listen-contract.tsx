"use client";

import { useState } from "react";
import { Square, Volume2 } from "lucide-react";

/** Reads the contract aloud with the phone's voice (accessibility). */
export function ListenContract({ text }: { text: string }) {
  const [speaking, setSpeaking] = useState(false);
  const toggle = () => {
    if (!("speechSynthesis" in window)) return;
    if (speaking) { window.speechSynthesis.cancel(); setSpeaking(false); return; }
    const utterance = new SpeechSynthesisUtterance(text.slice(0, 30000));
    utterance.lang = "pt-BR"; utterance.rate = 1;
    utterance.onend = () => setSpeaking(false);
    window.speechSynthesis.speak(utterance);
    setSpeaking(true);
  };
  return <button type="button" className="capp-button is-secondary" onClick={toggle}>{speaking ? <><Square size={16} /> Parar leitura</> : <><Volume2 size={16} /> Ouvir o contrato</>}</button>;
}
