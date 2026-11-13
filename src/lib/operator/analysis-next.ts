const ID = /^[0-9a-f-]{36}$/i;
// shortcut: the visited list travels in the URL (ids only), capped at 50; past that a long queue may revisit old files.
const SEEN_LIMIT = 50;

/** Ids already visited in this sequence, read from the `seen` query value. */
export function parseSeen(value: unknown) {
  return typeof value === "string" ? value.split(",").filter((id) => ID.test(id)).slice(-SEEN_LIMIT) : [];
}

/** Next file: the first in queue order not yet visited (opening a file can reorder the queue, so position alone can loop A-B-A). */
export function nextAnalysis(ordered: { id: string }[], currentId: string | null, feito: string | undefined, seen: string[]) {
  const visited = new Set([...seen, ...(currentId ? [currentId] : []), ...(feito ? [feito] : [])]);
  const id = ordered.find((row) => !visited.has(row.id))?.id ?? null;
  return { id, seen: currentId ? [...seen.filter((item) => item !== currentId), currentId].slice(-SEEN_LIMIT) : seen };
}
