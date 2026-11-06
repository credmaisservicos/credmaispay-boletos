/** @type {(error: unknown) => void} */
const ignoreError = () => {};

/** One task at a time, with queued events and no background/offline polling. */
export function createVisibleTask(task, {
  everyMs = 0, delayMs = 0, immediate = false, expiresAt = Infinity,
  onExpire = () => {}, onResume = () => {}, onError = ignoreError,
} = {}) {
  let stopped = false;
  let running = false;
  let requested = false;
  let timer;
  let expiration;
  const ready = () => document.visibilityState === "visible" && navigator.onLine;
  const schedule = (delay) => {
    window.clearTimeout(timer);
    if (!stopped && ready() && !running) timer = window.setTimeout(run, delay);
  };
  const request = () => {
    if (stopped) return;
    requested = true;
    schedule(delayMs);
  };
  const stop = () => {
    stopped = true;
    window.clearTimeout(timer);
    window.clearTimeout(expiration);
    document.removeEventListener("visibilitychange", resume);
    window.removeEventListener("online", resume);
    window.removeEventListener("offline", resume);
  };
  const expire = () => { stop(); onExpire(); };
  async function run() {
    if (stopped || !ready() || running) return;
    if (Date.now() >= expiresAt) { expire(); return; }
    requested = false;
    running = true;
    try { await task(); }
    catch (error) { if (!stopped) onError(error); }
    finally {
      running = false;
      if (requested) schedule(delayMs);
      else if (everyMs) schedule(everyMs);
    }
  }
  function resume() {
    window.clearTimeout(timer);
    if (stopped || !ready()) return;
    if (Date.now() >= expiresAt) { expire(); return; }
    onResume();
    if (requested || everyMs) request();
  }
  document.addEventListener("visibilitychange", resume);
  window.addEventListener("online", resume);
  window.addEventListener("offline", resume);
  if (Number.isFinite(expiresAt)) expiration = window.setTimeout(expire, Math.max(0, expiresAt - Date.now()));
  if (immediate) request();
  else if (everyMs) schedule(everyMs);
  return { request, stop };
}
