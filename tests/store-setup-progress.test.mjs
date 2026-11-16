import test from "node:test";
import assert from "node:assert/strict";

const setup = await import("../src/lib/store/setup-progress.mjs").catch(() => ({}));

test("owner onboarding counts submitted requests and has no team step", () => {
  assert.equal(typeof setup.storeSetupProgress, "function");
  const draftOnly = setup.storeSetupProgress({ addressLine: "Rua A", phone: "11999990000", whatsapp: "", productCount: 1, submittedApplicationsCount: 0 });
  assert.deepEqual(draftOnly, { storeData: true, product: true, simulation: false, request: false });
  const requestSent = setup.storeSetupProgress({ addressLine: "Rua A", phone: "11999990000", whatsapp: "", productCount: 1, submittedApplicationsCount: 1 });
  assert.deepEqual(requestSent, { storeData: true, product: true, simulation: true, request: true });
});
