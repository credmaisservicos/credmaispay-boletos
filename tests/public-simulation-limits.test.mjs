import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test from "node:test";
import { loadTs } from "./_ts-module.mjs";

const require = createRequire(import.meta.url);
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes);
  if (!tree?.props) return [];
  return [tree, ...nodes(tree.props.children)];
}

test("the simulator shows the configured limit for small and large store segments", () => {
  const { SimulatorWidget } = loadTs("src/components/simulator-widget.tsx", {
    "react/jsx-runtime": require("react/jsx-runtime"),
    react: { useState: initial => [initial, () => {}] },
    "next/link": { default: "Link" },
    "@/lib/billing/payment-terms": loadTs("src/lib/billing/payment-terms.ts"),
  });
  for (const maxInstallments of [1, 5, 19]) {
    const tree = SimulatorWidget({ rates: { monthly_bps: 500, weekly_bps: 600, fortnightly_bps: 400 }, maxInstallments, variant: "app" });
    const links = nodes(tree).filter(node => node.type === "Link");
    const counts = links.map(node => Number(new URL(node.props.href, "https://example.invalid").searchParams.get("parcelas")));
    assert.ok(counts.includes(maxInstallments));
    assert.ok(counts.every(count => count > 0 && count <= maxInstallments));
    assert.match(JSON.stringify(tree), /5,00%/);
  }
});
