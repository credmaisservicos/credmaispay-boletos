import assert from "node:assert/strict";
import test from "node:test";
import { parseMoneyCents } from "../src/lib/ui/money.ts";
import { loadTs } from "./_ts-module.mjs";

const jsx = (type, props) => ({ type, props });
const { MoneyInput } = loadTs("src/components/ui/money-input.tsx", {
  "react/jsx-runtime": { jsx },
  "@/lib/ui/money": { parseMoneyCents },
});

test("money fields use a decimal keyboard and preserve native form props", () => {
  const input = MoneyInput({
    id: "p-price", name: "price", required: true, readOnly: true, value: "1.500,00",
  });
  assert.equal(input.type, "input");
  assert.equal(input.props.type, "text");
  assert.equal(input.props.inputMode, "decimal");
  assert.equal(input.props.autoComplete, "off");
  for (const [key, value] of Object.entries({
    id: "p-price", name: "price", required: true, readOnly: true, value: "1.500,00",
  })) assert.equal(input.props[key], value);
});

test("money validation shares server syntax, preserves raw text, and distinguishes empty from zero", () => {
  const received = [];
  const input = MoneyInput({
    name: "cost", defaultValue: "", onChange: event => received.push(event.currentTarget.value),
  });
  assert.equal(input.props.defaultValue, "");
  const zero = MoneyInput({ name: "cost", defaultValue: "0,00" });
  assert.equal(zero.props.defaultValue, "0,00");
  const cases = ["", "0,00", "1.500,05", "1500.05", " R$ 1.500,05 ", "-1,50", "1e4", "1,234", "1,00"];
  const validity = [];
  for (const value of cases) {
    const currentTarget = { value, setCustomValidity: message => validity.push(message) };
    input.props.onChange({ currentTarget });
    assert.equal(currentTarget.value, value);
  }
  assert.deepEqual(received, cases);
  assert.deepEqual(validity.map(Boolean), [false, false, false, false, false, true, true, true, false]);
});

test("a new controlled value refreshes browser validity without a change event", () => {
  const validity = [];
  const input = { value: "1e4", setCustomValidity: message => validity.push(message) };
  MoneyInput({ value: input.value }).props.ref(input);
  input.value = "1.500,00";
  MoneyInput({ value: input.value }).props.ref(input);
  assert.deepEqual(validity.map(Boolean), [true, false]);
});
