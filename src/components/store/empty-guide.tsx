import Link from "next/link";
import { ArrowRight, BookOpen } from "lucide-react";
import type { ReactNode } from "react";
import { findGuide } from "@/lib/store/tutorial";

export type EmptyStep = { label: string; hint?: string; href?: string };

/**
 * Store empty state: one sentence about what will show up here, the next steps (links when there is a
 * screen for them) and the tutorial guide. Uses only the operator kit classes plus Tailwind utilities.
 */
export function EmptyGuide({ title, text, steps = [], guide, children }: { title: string; text: string; steps?: EmptyStep[]; guide?: string; children?: ReactNode }) {
  const tutorial = guide ? findGuide(guide) : undefined;
  return <div className="om-rise grid gap-3">
    <div className="grid gap-1"><h3 className="m-0 text-[15px] font-bold">{title}</h3><p className="ob-quiet">{text}</p></div>
    {steps.length > 0 && <ol className="ob-list om-stagger [&_.ob-txt>*]:whitespace-normal" aria-label="Próximos passos">{steps.map((step, index) => {
      const body = <><span className="ob-ico" aria-hidden>{index + 1}</span><span className="ob-txt"><strong>{step.label}</strong>{step.hint && <small>{step.hint}</small>}</span>{step.href && <ArrowRight size={15} aria-hidden />}</>;
      return <li key={step.label}>{step.href ? <Link href={step.href}>{body}</Link> : <div>{body}</div>}</li>;
    })}</ol>}
    {(children || tutorial) && <div className="ob-acts">{children}{tutorial && <Link className="ob-chip max-w-full" href={`/loja/tutorial/${tutorial.slug}`}><BookOpen size={14} aria-hidden className="flex-none" /><span className="truncate">Guia: {tutorial.title}</span></Link>}</div>}
  </div>;
}
