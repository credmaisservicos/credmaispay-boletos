/** An empty result from a successful read in a panel section. */
export function EmptyState({ children }: { children: string }) {
  return <p className="ob-ghost">{children}</p>;
}
