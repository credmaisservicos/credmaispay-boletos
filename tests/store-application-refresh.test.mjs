import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

test("an update to the extra unit refreshes only that tab and the subscription recovers after disconnecting", async () => {
  const primary = "aaaaaaaa-aaaa-4000-8000-aaaaaaaaaaaa";
  const branch = "bbbbbbbb-bbbb-4000-8000-bbbbbbbbbbbb";
  const sockets = [], cleanup = [], refreshes = [];
  const emptyInbox = { then(resolve) { resolve({ data: [], count: 0 }); } };
  for (const name of ["select", "is", "order", "limit"]) emptyInbox[name] = () => emptyInbox;
  const client = {
    auth: { getUser: async () => ({ data: { user: { id: "qa-user" } } }) },
    from: () => emptyInbox,
    channel(topic) {
      const socket = { topic, listeners: [], closed: false,
        on(_type, filter, callback) { this.listeners.push({ filter, callback }); return this; },
        subscribe(callback) { this.status = callback; this.status("SUBSCRIBED"); return this; },
      };
      sockets.push(socket);
      return socket;
    },
    async removeChannel(socket) { socket.closed = true; },
  };
  let tab = "";
  const { RealtimeRefresh } = loadTs("src/components/realtime-refresh.tsx", {
    "react/jsx-runtime": { jsx() {}, jsxs() {} },
    react: { useEffect: effect => cleanup.push(effect()), useState: initial => [initial, () => {}] },
    "@/lib/supabase/client": { createSupabaseBrowserClient: () => client },
    "@/lib/ui/visible-task.mjs": { createVisibleTask: task => ({ request: task, stop() {} }) },
    "@/components/use-route-refresh": { useRouteRefresh: () => {
      const active = tab;
      return { router: {}, refresh: () => refreshes.push(active) };
    } },
  });
  for (const storeId of [primary, branch]) {
    tab = storeId;
    RealtimeRefresh({ area: "store", storeId });
  }
  await setImmediate();
  assert.deepEqual(sockets.map(socket => socket.topic), [`user-events-qa-user-${primary}`, `user-events-qa-user-${branch}`]);
  assert.equal(sockets.some(socket => socket.listeners.some(({ filter }) => filter.table === "applications")), false);
  const send = (event, storeId) => {
    for (const socket of sockets.filter(item => !item.closed)) {
      for (const { filter, callback } of socket.listeners) {
        if (filter.table === "store_application_refresh" && filter.event === event && filter.filter === `store_id=eq.${storeId}`) callback({});
      }
    }
  };
  send("UPDATE", branch);
  send("INSERT", primary);
  send("DELETE", primary);
  assert.deepEqual(refreshes, [branch, primary]);
  sockets[1].status("CHANNEL_ERROR");
  sockets[1].status("SUBSCRIBED");
  assert.deepEqual(refreshes, [branch, primary, branch]);
  cleanup[1]();
  send("UPDATE", branch);
  assert.deepEqual(refreshes, [branch, primary, branch]);
  cleanup[0]();
});

test("the shell passes the server-validated unit and still offers manual refresh", () => {
  const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
  assert.match(read("src/app/loja/layout.tsx"), /requireStore\(true\)[\s\S]*?<AppShell[^\n]*storeId=\{storeId\}/);
  assert.match(read("src/components/app-shell.tsx"), /realtimeStoreId=\{isStore && !blocked && storeCan\(member, "propostas_ler"\) \? storeId : undefined\}/);
  assert.match(read("src/components/shell/app-shell-client.tsx"), /<RealtimeRefresh area=\{area\} storeId=\{realtimeStoreId\}/);
  assert.match(read("src/components/realtime-refresh.tsx"), /void refresh\(\); \}\}>Atualizar painel<\/button>/);
});
