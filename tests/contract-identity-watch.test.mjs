import assert from "node:assert/strict";
import test from "node:test";
import * as jsx from "react/jsx-runtime";
import { renderToStaticMarkup } from "react-dom/server";
import { loadTs } from "./_ts-module.mjs";

const saleId = "a0000000-0000-4000-8000-000000000001";
const loadWatcher = (fetch) => {
  const jobs = [];
  const { watchContractIdentity } = loadTs("src/app/cliente/(app)/contract-identity-watch.ts", {
    "@/lib/ui/visible-task.mjs": {
      createVisibleTask(run, options) {
        const job = { run, ...options, stopped: false, stop() { job.stopped = true; } };
        jobs.push(job);
        return job;
      },
    },
    fetch,
  });
  return { watchContractIdentity, jobs };
};

test("a captura reinicia a consulta e o aceite só aparece depois da confirmação na mesma sessão", async () => {
  const sequence = ["collect", "pending_review", "ready"];
  const watch = loadWatcher(async (url, options) => {
    assert.match(url, /aceite\/identidade\?sale_id=/);
    assert.equal(options.cache, "no-store");
    return Response.json({ state: sequence.shift() });
  });
  const states = [];
  let index, previous, cleanup, notify;
  const react = {
    useState(initial) {
      const i = index++;
      if (i >= states.length) states.push(initial);
      return [states[i], value => { states[i] = typeof value === "function" ? value(states[i]) : value; }];
    },
    useEffect(run, deps) {
      if (!previous || deps.some((v, i) => previous[i] !== v)) {
        cleanup?.();
        cleanup = run();
        previous = deps;
      }
    },
  };
  const { AppContractAccept } = loadTs("src/app/cliente/(app)/contract-accept.tsx", {
    react, "react/jsx-runtime": jsx, "next/navigation": { useRouter: () => ({}) },
    "next/link": { default: "a" }, "lucide-react": { FileSignature: () => null },
    "@/app/identidade/[token]/capture-form": { CaptureForm(props) { notify = props.onSessionStatus; return null; } },
    "./contract-identity-watch": watch,
    "@/components/contracts/hold-to-accept": { HoldToAccept: ({ label }) => label },
  });
  const render = () => {
    index = 0;
    return renderToStaticMarkup(AppContractAccept({ saleId, sha256: "f".repeat(64) }));
  };
  assert.doesNotMatch(render(), /Aceitar contrato/);
  await watch.jobs[0].run();
  assert.equal(watch.jobs[0].stopped, true);
  assert.match(render(), /Confirme sua identidade/);
  notify("pending_review");
  assert.doesNotMatch(render(), /Aceitar contrato/);
  assert.equal(watch.jobs.length, 2);
  assert.equal(watch.jobs[1].immediate, true);
  await watch.jobs[1].run();
  assert.match(render(), /Atualizar situação/);
  assert.equal(watch.jobs[1].stopped, false);
  await watch.jobs[1].run();
  assert.match(render(), /Identidade confirmada.*Aceitar contrato/);
  assert.equal(watch.jobs[1].stopped, true);
  cleanup();
});

test("a pausa da consulta não aprova contrato e uma nova leitura pode recuperar a situação", async () => {
  const updates = [];
  const states = ["pending_review", "expired", "no_document", "not_required", "unexpected"];
  const watch = loadWatcher(async () => Response.json({ state: states.shift() }));
  while (states.length) {
    watch.watchContractIdentity(saleId, state => updates.push(state));
    const job = watch.jobs.at(-1);
    await job.run();
    if (!job.stopped) job.onExpire();
  }
  assert.deepEqual(updates, ["pending_review", "paused", "expired", "no_document", "not_required", "unavailable"]);
});

test("uma leitura atrasada da compra anterior não libera assinatura", async () => {
  let resolve, signal;
  const updates = [];
  const watch = loadWatcher((url, options) => new Promise(done => { resolve = done; signal = options.signal; }));
  const stop = watch.watchContractIdentity(saleId, state => updates.push(state));
  const running = watch.jobs[0].run();
  stop();
  assert.equal(signal.aborted, true);
  resolve(Response.json({ state: "ready" }));
  await running;
  assert.deepEqual(updates, []);
});
