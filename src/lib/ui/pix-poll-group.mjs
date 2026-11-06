import { createVisibleTask } from "./visible-task.mjs";

const groups = new WeakMap();
const WINDOW_MS = 15 * 60_000;

/** All Pix codes on the same router share one bounded payment read. No payment data is cached. */
export function subscribePixPoll(owner, { read, onStatus, automatic = true }) {
  let group = groups.get(owner);
  if (!group) {
    const members = new Set();
    group = { members, pending: false, manual: false, polling: null, notify: null };
    const current = group;
    const notify = () => {
      for (const member of members) member.onStatus({
        status: !navigator.onLine ? "offline" : member.automatic && Date.now() < member.until ? "active" : "paused",
        pending: current.pending,
      });
    };
    current.notify = notify;
    current.polling = createVisibleTask(async () => {
      const active = [...members].find((member) => member.automatic && Date.now() < member.until);
      const reader = current.manual ? members.values().next().value : active;
      current.manual = false;
      if (!reader) { notify(); return; }
      current.pending = true;
      notify();
      try { await reader.read(); }
      finally { current.pending = false; notify(); }
    }, {
      everyMs: 12_000,
      onResume: () => {
        for (const member of members) if (member.automatic) member.until = Date.now() + WINDOW_MS;
        notify();
      },
    });
    window.addEventListener("offline", notify);
    groups.set(owner, current);
  }
  const current = group;
  const member = { read, onStatus, automatic, until: Date.now() + WINDOW_MS };
  current.members.add(member);
  current.notify();
  return {
    verify() {
      member.until = Date.now() + WINDOW_MS;
      current.manual = true;
      current.notify();
      current.polling.request();
    },
    stop() {
      current.members.delete(member);
      if (!current.members.size) {
        current.polling.stop();
        window.removeEventListener("offline", current.notify);
        groups.delete(owner);
      }
    },
  };
}
