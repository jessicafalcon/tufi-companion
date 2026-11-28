import { describe, expect, it } from "vitest";
import { createPollGate } from "./pollGate";

describe("which poll answers are applied (D-205)", () => {
  it("drops the answer of a poll that was in flight when a tap refreshed", () => {
    const gate = createPollGate();
    const poll = gate.begin(false); // sent before the tap
    const afterTap = gate.begin(true); // the refresh right after the tap
    expect(gate.accept(afterTap)).toBe(true);
    expect(gate.accept(poll)).toBe(false); // the old answer arrives last and is ignored
    expect(gate.applied()).toBe(afterTap);
  });

  it("drops the old answer also when it arrives first", () => {
    const gate = createPollGate();
    const poll = gate.begin(false);
    const afterTap = gate.begin(true);
    expect(gate.accept(poll)).toBe(false);
    expect(gate.accept(afterTap)).toBe(true);
  });

  it("applies later polls as usual", () => {
    const gate = createPollGate();
    gate.accept(gate.begin(true));
    expect(gate.accept(gate.begin(false))).toBe(true);
  });

  it("asks for the reconnecting line after three failures in a row, and a good answer starts the count again", () => {
    const gate = createPollGate();
    expect(gate.fail(gate.begin(false))).toBe(false);
    expect(gate.fail(gate.begin(false))).toBe(false);
    expect(gate.fail(gate.begin(false))).toBe(true);
    expect(gate.accept(gate.begin(false))).toBe(true);
    expect(gate.fail(gate.begin(false))).toBe(false);
  });
});
