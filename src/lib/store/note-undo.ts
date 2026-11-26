const UNDO_WINDOW_MS = 30_000;

export function noteUndoRemaining(version: string | undefined, now = Date.now()) {
  const age = now - Date.parse(version ?? "");
  return age >= 0 && age < UNDO_WINDOW_MS ? UNDO_WINDOW_MS - age : 0;
}
