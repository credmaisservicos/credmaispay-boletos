/** Keeps currency in free-form text covered by the same preference as structured amounts. */
export function SensitiveText({ children }: { children: string }) {
  return children.split(/(R\$\s*-?[\d.]+(?:,\d+)?)/g).map((part, index) => part.startsWith("R$")
    ? <span className="sensitive-value" key={index}>{part}</span>
    : part);
}
